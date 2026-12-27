package audit

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

const defaultPageSize = 50

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListAuditEntries(ctx context.Context, req api.ListAuditEntriesRequestObject) (api.ListAuditEntriesResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	page, err := h.svc.List(ctx, p, pageSize(req.Params.Limit), req.Params.Before)
	if err != nil {
		return nil, err
	}
	out, err := pageToAPI(page)
	return api.ListAuditEntries200JSONResponse(out), err
}

func (h *Handler) ListPlatformAuditEntries(ctx context.Context, req api.ListPlatformAuditEntriesRequestObject) (api.ListPlatformAuditEntriesResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	page, err := h.svc.ListPlatform(ctx, a, pageSize(req.Params.Limit), req.Params.Before)
	if err != nil {
		return nil, err
	}
	out, err := pageToAPI(page)
	return api.ListPlatformAuditEntries200JSONResponse(out), err
}

func pageSize(limit *int) int {
	if limit == nil {
		return defaultPageSize
	}
	return *limit
}

func pageToAPI(page Page) (api.AuditPage, error) {
	entries := make([]api.AuditEntry, 0, len(page.Entries))
	for _, e := range page.Entries {
		details := map[string]any{}
		if err := json.Unmarshal(e.Details, &details); err != nil {
			return api.AuditPage{}, fmt.Errorf("decode audit details %d: %w", e.ID, err)
		}
		var entityID *string
		if e.EntityID != "" {
			entityID = &e.EntityID
		}
		var subjectName *string
		if e.SubjectName != "" {
			subjectName = &e.SubjectName
		}
		entries = append(entries, api.AuditEntry{
			Id:          e.ID,
			OccurredAt:  e.OccurredAt,
			ActorId:     e.ActorID,
			ActorName:   e.ActorName,
			Action:      e.Action,
			EntityType:  e.EntityType,
			EntityId:    entityID,
			SubjectName: subjectName,
			AreaId:      e.AreaID,
			Summary:     e.Summary,
			Details:     details,
		})
	}
	return api.AuditPage{Entries: entries, NextBefore: page.NextBefore}, nil
}
