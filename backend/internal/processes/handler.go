package processes

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListProcesses(ctx context.Context, req api.ListProcessesRequestObject) (api.ListProcessesResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Startable(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListProcesses200JSONResponse, 0, len(list))
	for _, s := range list {
		out = append(out, api.Process{
			Key: s.Key, Name: s.Name, Description: s.Description, UnstaffedDepartments: access.DepartmentsToAPI(s.Unstaffed),
			Inputs: fieldsToAPI(s.Inputs), Channels: channelsToAPI(s.Channels),
		})
	}
	return out, nil
}

func (h *Handler) ListProcessRuns(ctx context.Context, req api.ListProcessRunsRequestObject) (api.ListProcessRunsResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p, req.Params.IncludeClosed != nil && *req.Params.IncludeClosed)
	if err != nil {
		return nil, err
	}
	out := make(api.ListProcessRuns200JSONResponse, 0, len(list))
	for _, r := range list {
		out = append(out, runToAPI(r))
	}
	return out, nil
}

func (h *Handler) StartProcessRun(ctx context.Context, req api.StartProcessRunRequestObject) (api.StartProcessRunResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.Start(ctx, p, StartInput{Process: req.Body.Process, Title: req.Body.Title, EventDate: req.Body.EventDate.Time, Inputs: valuesFromAPI(req.Body.Inputs)})
	if err != nil {
		return nil, err
	}
	return api.StartProcessRun201JSONResponse(detailToAPI(r)), nil
}

func (h *Handler) GetProcessRun(ctx context.Context, req api.GetProcessRunRequestObject) (api.GetProcessRunResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.Get(ctx, p, req.RunId)
	if err != nil {
		return nil, err
	}
	return api.GetProcessRun200JSONResponse(detailToAPI(r)), nil
}

func (h *Handler) UpdateProcessRun(ctx context.Context, req api.UpdateProcessRunRequestObject) (api.UpdateProcessRunResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.Update(ctx, p, req.RunId, req.Body.Version, req.Body.Title, req.Body.EventDate.Time, valuesFromAPI(req.Body.Inputs))
	if err != nil {
		return nil, err
	}
	return api.UpdateProcessRun200JSONResponse(detailToAPI(r)), nil
}

func (h *Handler) TakeOverProcessRun(ctx context.Context, req api.TakeOverProcessRunRequestObject) (api.TakeOverProcessRunResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.TakeOver(ctx, p, req.RunId, req.Body.Version)
	if err != nil {
		return nil, err
	}
	return api.TakeOverProcessRun200JSONResponse(detailToAPI(r)), nil
}

func (h *Handler) ListMyProcessSteps(ctx context.Context, _ api.ListMyProcessStepsRequestObject) (api.ListMyProcessStepsResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Mine(ctx, a)
	if err != nil {
		return nil, err
	}
	out := make(api.ListMyProcessSteps200JSONResponse, 0, len(list))
	for _, s := range list {
		out = append(out, api.MyProcessStep{
			Id: s.ID, Tenant: api.TaskTenant{Id: s.Tenant.TenantID, Name: s.Tenant.Name}, RunId: s.Run.ID, RunTitle: s.Run.Title,
			Title: s.Title, Department: departmentToAPI(s.Department), DueDate: dayToAPI(s.DueDate), Claimed: s.ClaimedBy != nil,
		})
	}
	return out, nil
}

func (h *Handler) CloseProcessRun(ctx context.Context, req api.CloseProcessRunRequestObject) (api.CloseProcessRunResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.Close(ctx, p, req.RunId, req.Body.Version, State(req.Body.State))
	if err != nil {
		return nil, err
	}
	return api.CloseProcessRun200JSONResponse(detailToAPI(r)), nil
}

func (h *Handler) ActOnProcessStep(ctx context.Context, req api.ActOnProcessStepRequestObject) (api.ActOnProcessStepResponseObject, error) {
	p, err := access.MustPrincipal(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	r, err := h.svc.Act(ctx, p, req.RunId, req.StepId, req.Body.Version, Action(req.Body.Action), valuesFromAPI(req.Body.Result))
	if err != nil {
		return nil, err
	}
	return api.ActOnProcessStep200JSONResponse(detailToAPI(r)), nil
}

func runToAPI(r Run) api.ProcessRun {
	out := api.ProcessRun{
		Id: r.ID, Version: r.Version, ProcessName: r.ProcessName, Title: r.Title, EventDate: openapi_types.Date{Time: r.EventDate},
		State: api.ProcessRunState(r.State), Responsible: *r.person(&r.ResponsibleID), StepsTotal: len(r.Steps),
	}
	for _, s := range r.Steps {
		if !s.open() {
			out.StepsClosed++
		}
	}
	if next := r.NextStep(); next != nil {
		out.NextStep = &api.ProcessNextStep{Title: next.Title, Department: departmentToAPI(next.Department), DueDate: dayToAPI(next.DueDate)}
	}
	return out
}

func detailToAPI(r Run) api.ProcessRunDetail {
	out := api.ProcessRunDetail{
		Run: runToAPI(r), CanManage: r.CanManage, CanTakeOver: r.CanTakeOver, Steps: make([]api.ProcessStep, 0, len(r.Steps)),
		InputFields: fieldsToAPI(r.InputFields), Inputs: r.Inputs, ForeseenChannels: channelsToAPI(r.Foreseen), AvailableChannels: channelsToAPI(r.Available),
	}
	for _, s := range r.Steps {
		var result *api.ProcessValues
		if s.Result != nil {
			result = (*api.ProcessValues)(&s.Result)
		}
		var module *api.ProcessModule
		if s.Module != nil {
			module = &api.ProcessModule{Key: *s.Module, Name: Module(*s.Module).Name()}
		}
		out.Steps = append(out.Steps, api.ProcessStep{
			Module: module, ResultFields: fieldsToAPI(s.ResultFields), Result: result,
			Id: s.ID, Title: s.Title, Instruction: s.Instruction, Condition: s.Condition, Department: departmentToAPI(s.Department),
			Light: api.ProcessStepLight(s.Light), DueDate: dayToAPI(s.DueDate), State: api.ProcessStepState(s.State),
			ClaimedBy: r.person(s.ClaimedBy), ClosedBy: r.person(s.ClosedBy), ClosedAt: s.ClosedAt,
			CanAct: s.CanAct, CanReopen: s.CanReopen(), WaitingFor: append([]string{}, s.WaitingFor...), ChecksOwnWork: s.ChecksOwnWork,
		})
	}
	return out
}

func fieldsToAPI(fields []Field) []api.ProcessField {
	out := make([]api.ProcessField, 0, len(fields))
	for _, f := range fields {
		field := api.ProcessField{Key: f.Key, Label: f.Label, Help: optional(f.Help), Kind: api.ProcessFieldKind(f.Kind), Required: f.Required}
		if len(f.Options) > 0 {
			options := make([]api.ProcessFieldOption, 0, len(f.Options))
			for _, o := range f.Options {
				options = append(options, api.ProcessFieldOption{Key: o.Key, Label: o.Label})
			}
			field.Options = &options
		}
		out = append(out, field)
	}
	return out
}

func channelsToAPI(keys []channels.Key) []api.Channel {
	out := make([]api.Channel, 0, len(keys))
	for _, k := range keys {
		out = append(out, api.Channel(k))
	}
	return out
}

func valuesFromAPI(v *api.ProcessValues) map[string]any {
	if v == nil {
		return nil
	}
	return *v
}

func (r Run) person(id *int64) *api.UserRef {
	if id == nil {
		return nil
	}
	return &api.UserRef{Id: *id, DisplayName: r.Names[*id]}
}

func departmentToAPI(d *string) *api.Department {
	if d == nil {
		return nil
	}
	out := api.Department(*d)
	return &out
}

func dayToAPI(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}
