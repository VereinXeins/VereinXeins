package auth

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

const maxPictureBytes = 200 << 10

// SVG is left out on purpose: it can contain scripts.
var pictureTypes = []string{"image/jpeg", "image/png", "image/webp"}

func (s *Service) ChangeDisplayName(ctx context.Context, a access.Account, version int64, displayName string) error {
	displayName = strings.TrimSpace(displayName)
	if displayName == "" {
		return apperr.Invalid("Bitte einen Namen angeben.")
	}
	return database.InTx(ctx, s.pool, func(q *store.Queries) error {
		// Admins rename accounts under the same lock.
		if err := q.LockAccounts(ctx); err != nil {
			return fmt.Errorf("lock accounts: %w", err)
		}
		user, err := q.LockUser(ctx, a.ID)
		if err != nil {
			return fmt.Errorf("lock user: %w", err)
		}
		if user.DisplayName == displayName {
			return nil
		}
		if err := apperr.CheckVersion(user.Version, version); err != nil {
			return err
		}
		if err := q.SetUserDisplayName(ctx, store.SetUserDisplayNameParams{ID: a.ID, DisplayName: displayName}); err != nil {
			return fmt.Errorf("set display name: %w", err)
		}
		// The name is part of what admins edit.
		if err := q.TouchMemberships(ctx, a.ID); err != nil {
			return fmt.Errorf("touch memberships: %w", err)
		}
		return recordOwnChange(ctx, q, a, "user.name_changed", "Eigenen Namen geändert")
	})
}

type Picture struct {
	ContentType string
	Data        []byte
}

func (s *Service) Picture(ctx context.Context, a access.Account) (Picture, error) {
	p, err := store.New(s.pool).GetUserPicture(ctx, a.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Picture{}, apperr.NotFound("Du hast noch kein Profilbild.")
	}
	if err != nil {
		return Picture{}, fmt.Errorf("get picture: %w", err)
	}
	return Picture{ContentType: p.ContentType, Data: p.Data}, nil
}

// PictureTime returns when the own picture was last changed, or nil without one.
func (s *Service) PictureTime(ctx context.Context, a access.Account) (*time.Time, error) {
	t, err := store.New(s.pool).GetUserPictureTime(ctx, a.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get picture time: %w", err)
	}
	return &t, nil
}

func (s *Service) SavePicture(ctx context.Context, a access.Account, body io.Reader) error {
	data, err := io.ReadAll(io.LimitReader(body, maxPictureBytes+1))
	if err != nil {
		return fmt.Errorf("read picture: %w", err)
	}
	if len(data) > maxPictureBytes {
		return apperr.Invalid("Das Bild ist zu groß. Bitte wähle ein kleineres.")
	}
	contentType := http.DetectContentType(data)
	if !slices.Contains(pictureTypes, contentType) {
		return apperr.Invalid("Das ist kein passendes Bild. Bitte wähle ein Foto als JPEG, PNG oder WebP.")
	}
	return database.InTx(ctx, s.pool, func(q *store.Queries) error {
		if _, err := q.LockUser(ctx, a.ID); err != nil {
			return fmt.Errorf("lock user: %w", err)
		}
		before, err := q.GetUserPicture(ctx, a.ID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("get picture: %w", err)
		}
		if bytes.Equal(before.Data, data) {
			return nil
		}
		if err := q.SaveUserPicture(ctx, store.SaveUserPictureParams{UserID: a.ID, ContentType: contentType, Data: data}); err != nil {
			return fmt.Errorf("save picture: %w", err)
		}
		return recordOwnChange(ctx, q, a, "user.picture_changed", "Eigenes Profilbild geändert")
	})
}

func (s *Service) DeletePicture(ctx context.Context, a access.Account) error {
	return database.InTx(ctx, s.pool, func(q *store.Queries) error {
		n, err := q.DeleteUserPicture(ctx, a.ID)
		if err != nil {
			return fmt.Errorf("delete picture: %w", err)
		}
		if n == 0 {
			return nil
		}
		return recordOwnChange(ctx, q, a, "user.picture_deleted", "Eigenes Profilbild entfernt")
	})
}

// recordOwnChange writes a platform event, because an account does not belong to a single tenant.
func recordOwnChange(ctx context.Context, q *store.Queries, a access.Account, action, summary string) error {
	return audit.Record(ctx, q, access.Principal{Account: a}, audit.Entry{
		Action:     action,
		EntityType: "user",
		EntityID:   audit.ID(a.ID),
		Summary:    summary,
	})
}
