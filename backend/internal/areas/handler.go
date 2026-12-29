package areas

import (
	"context"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListAreas(ctx context.Context, req api.ListAreasRequestObject) (api.ListAreasResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	areas, err := h.svc.List(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.ListAreas200JSONResponse(AreasToAPI(areas)), nil
}

func (h *Handler) ListAssignableAreas(ctx context.Context, req api.ListAssignableAreasRequestObject) (api.ListAssignableAreasResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	areas, err := h.svc.Assignable(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.ListAssignableAreas200JSONResponse(AreasToAPI(areas)), nil
}

func (h *Handler) GetOverview(ctx context.Context, _ api.GetOverviewRequestObject) (api.GetOverviewResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Overview(ctx, a)
	if err != nil {
		return nil, err
	}
	out := make(api.GetOverview200JSONResponse, 0, len(list))
	for _, o := range list {
		offices := make([]api.OwnOffice, 0, len(o.Offices))
		for _, office := range o.Offices {
			offices = append(offices, api.OwnOffice{Id: office.ID, Name: office.Name, AreaName: office.AreaName, Deputy: office.Deputy})
		}
		out = append(out, api.TenantOverview{Tenant: access.MembershipToAPI(o.Membership), Areas: AreasToAPI(o.Areas), Offices: offices})
	}
	return out, nil
}

func (h *Handler) CreateArea(ctx context.Context, req api.CreateAreaRequestObject) (api.CreateAreaResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	area, err := h.svc.Create(ctx, p, AreaInput{Name: req.Body.Name, Active: true})
	if err != nil {
		return nil, err
	}
	return api.CreateArea201JSONResponse(AreaToAPI(area)), nil
}

func (h *Handler) UpdateArea(ctx context.Context, req api.UpdateAreaRequestObject) (api.UpdateAreaResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	area, err := h.svc.Update(ctx, p, req.AreaId, AreaInput{Name: req.Body.Name, Active: req.Body.Active, Version: req.Body.Version})
	if err != nil {
		return nil, err
	}
	return api.UpdateArea200JSONResponse(AreaToAPI(area)), nil
}

func (h *Handler) ListOffices(ctx context.Context, req api.ListOfficesRequestObject) (api.ListOfficesResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	offices, err := h.svc.ListOffices(ctx, p, req.AreaId)
	if err != nil {
		return nil, err
	}
	out := make(api.ListOffices200JSONResponse, 0, len(offices))
	for _, o := range offices {
		out = append(out, officeToAPI(o))
	}
	return out, nil
}

func (h *Handler) ListOfficeHolders(ctx context.Context, req api.ListOfficeHoldersRequestObject) (api.ListOfficeHoldersResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	people, err := h.svc.Holders(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListOfficeHolders200JSONResponse, 0, len(people))
	for _, person := range people {
		out = append(out, api.UserRef{Id: person.ID, DisplayName: person.DisplayName})
	}
	return out, nil
}

func (h *Handler) CreateOffice(ctx context.Context, req api.CreateOfficeRequestObject) (api.CreateOfficeResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	office, err := h.svc.CreateOffice(ctx, p, req.AreaId, OfficeInput{Name: req.Body.Name, HolderID: req.Body.HolderId, DeputyID: req.Body.DeputyId})
	if err != nil {
		return nil, err
	}
	return api.CreateOffice201JSONResponse(officeToAPI(office)), nil
}

func (h *Handler) UpdateOffice(ctx context.Context, req api.UpdateOfficeRequestObject) (api.UpdateOfficeResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	office, err := h.svc.UpdateOffice(ctx, p, req.OfficeId, OfficeInput{
		Name: req.Body.Name, HolderID: req.Body.HolderId, DeputyID: req.Body.DeputyId, Version: req.Body.Version,
	})
	if err != nil {
		return nil, err
	}
	return api.UpdateOffice200JSONResponse(officeToAPI(office)), nil
}

func (h *Handler) DeleteOffice(ctx context.Context, req api.DeleteOfficeRequestObject) (api.DeleteOfficeResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	if err := h.svc.DeleteOffice(ctx, p, req.OfficeId); err != nil {
		return nil, err
	}
	return api.DeleteOffice204Response{}, nil
}

func AreaToAPI(a store.Area) api.Area {
	return api.Area{Id: a.ID, Version: a.Version, Name: a.Name, Active: a.Active}
}

func AreasToAPI(areas []store.Area) []api.Area {
	out := make([]api.Area, 0, len(areas))
	for _, a := range areas {
		out = append(out, AreaToAPI(a))
	}
	return out
}

func officeToAPI(o Office) api.Office {
	out := api.Office{Id: o.ID, Version: o.Version, AreaId: o.AreaID, Name: o.Name}
	if o.Holder != nil {
		out.Holder = &api.UserRef{Id: o.Holder.ID, DisplayName: o.Holder.DisplayName}
	}
	if o.Deputy != nil {
		out.Deputy = &api.UserRef{Id: o.Deputy.ID, DisplayName: o.Deputy.DisplayName}
	}
	return out
}
