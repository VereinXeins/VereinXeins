// Package channels knows through which channels a club reaches people. Only e-mail is sent by the app itself, see package mail.
package channels

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Key string

const (
	Email       Key = "email"
	WhatsApp    Key = "whatsapp"
	Signal      Key = "signal"
	Website     Key = "website"
	NoticeBoard Key = "notice_board"
	InPerson    Key = "in_person"
)

// all is the order in which channels are offered. The names only appear in the log.
var all = []struct {
	key  Key
	name string
}{
	{Email, "E-Mail"}, {WhatsApp, "WhatsApp"}, {Signal, "Signal"}, {Website, "Website"}, {NoticeBoard, "Aushang"}, {InPerson, "Persönlich"},
}

type Channel struct {
	Key     Key
	Used    bool
	Note    string
	Version int64
}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

// List is open to every member of the club, because everyone who distributes something has to know the channels.
func (s *Service) List(ctx context.Context, p access.Principal) (list []Channel, err error) {
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		list, err = read(ctx, q, p)
		return err
	})
	return list, err
}

func read(ctx context.Context, q *store.Queries, p access.Principal) ([]Channel, error) {
	rows, err := q.ListChannels(ctx, p.TenantID)
	if err != nil {
		return nil, fmt.Errorf("list channels: %w", err)
	}
	list := make([]Channel, 0, len(all))
	for _, c := range all {
		channel := Channel{Key: c.key, Version: 1}
		for _, row := range rows {
			if Key(row.Channel) == c.key {
				channel = Channel{Key: c.key, Used: row.Used, Note: row.Note, Version: row.Version}
			}
		}
		list = append(list, channel)
	}
	return list, nil
}

func (k Key) Known() bool { return indexOf(k) >= 0 }

// Sorted returns the channels in the order they are offered.
func Sorted(keys []Key) []Key {
	out := slices.Clone(keys)
	slices.SortFunc(out, func(a, b Key) int { return indexOf(a) - indexOf(b) })
	return out
}

// UsedOf keeps the channels the club uses, in the order they are offered.
func UsedOf(ctx context.Context, q *store.Queries, tenant uuid.UUID, keys []Key) ([]Key, error) {
	list, err := read(ctx, q, access.Principal{TenantID: tenant})
	if err != nil {
		return nil, err
	}
	out := []Key{}
	for _, c := range list {
		if c.Used && slices.Contains(keys, c.Key) {
			out = append(out, c.Key)
		}
	}
	return out, nil
}

// Used tells other parts of the core whether the club uses a channel.
func Used(ctx context.Context, q *store.Queries, tenant uuid.UUID, key Key) (bool, error) {
	list, err := read(ctx, q, access.Principal{TenantID: tenant})
	return err == nil && slices.ContainsFunc(list, func(c Channel) bool { return c.Key == key && c.Used }), err
}

func (s *Service) Update(ctx context.Context, p access.Principal, in Channel) (Channel, error) {
	if err := access.Require(p, PermManage); err != nil {
		return Channel{}, err
	}
	in.Note = strings.TrimSpace(in.Note)

	var out Channel
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		// A channel that was never changed has no row of its own to lock.
		if _, err := q.LockTenant(ctx, p.TenantID); err != nil {
			return fmt.Errorf("lock tenant: %w", err)
		}
		list, err := read(ctx, q, p)
		if err != nil {
			return err
		}
		i := indexOf(in.Key)
		if i < 0 {
			return apperr.NotFound("Diesen Kanal gibt es nicht.")
		}
		before := list[i]
		out = before
		if before.Used == in.Used && before.Note == in.Note {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, in.Version); err != nil {
			return err
		}
		out = Channel{Key: in.Key, Used: in.Used, Note: in.Note, Version: before.Version + 1}
		err = q.SaveChannel(ctx, store.SaveChannelParams{TenantID: p.TenantID, Channel: string(out.Key), Used: out.Used, Note: out.Note, Version: out.Version})
		if err != nil {
			return fmt.Errorf("save channel: %w", err)
		}

		summary := fmt.Sprintf("Hinweis zum Kanal %q geändert", all[i].name)
		if out.Used != before.Used {
			summary = fmt.Sprintf("Kanal %q ausgeschaltet", all[i].name)
			if out.Used {
				summary = fmt.Sprintf("Kanal %q eingeschaltet", all[i].name)
			}
		}
		// The note is free text and may name people, so the log only says that it changed.
		return audit.Record(ctx, q, p, audit.Entry{
			Action:     "channel.updated",
			EntityType: "channel",
			EntityID:   string(out.Key),
			Summary:    summary,
			Details: map[string]any{
				"before":      map[string]any{"used": before.Used},
				"after":       map[string]any{"used": out.Used},
				"noteChanged": before.Note != out.Note,
			},
		})
	})
	if err != nil {
		return Channel{}, err
	}
	return out, nil
}

func indexOf(key Key) int {
	for i, c := range all {
		if c.key == key {
			return i
		}
	}
	return -1
}
