package tasks

import (
	"context"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListMyTasks(ctx context.Context, req api.ListMyTasksRequestObject) (api.ListMyTasksResponseObject, error) {
	a, err := access.MustAccount(ctx)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Mine(ctx, a, MineOptions{
		DueFrom: dayFromAPI(req.Params.DueFrom), DueTo: dayFromAPI(req.Params.DueTo), ClosedSince: dayFromAPI(req.Params.ClosedSince),
		IncludePrivate: req.Params.IncludePrivate != nil && *req.Params.IncludePrivate,
	})
	if err != nil {
		return nil, err
	}
	out := make(api.ListMyTasks200JSONResponse, 0, len(list))
	for _, t := range list {
		done, next := t.stepsDone()
		steps := make([]api.TaskStep, 0, len(t.OwnSteps))
		for _, s := range t.OwnSteps {
			steps = append(steps, stepToAPI(s))
		}
		out = append(out, api.MyTask{
			OwnSteps: steps, NextDue: dayToAPI(t.NextDue), Private: t.Private,
			Id: t.ID, Tenant: api.TaskTenant{Id: t.Tenant.TenantID, Name: t.Tenant.Name}, Area: areaToAPI(t.Area), Title: t.Title,
			Status: api.TaskStatus(t.Status), Priority: api.TaskPriority(t.Priority), DueDate: dayToAPI(t.DueDate),
			Deputy: t.Role == RoleDeputy, Role: api.MyTaskRole(t.Role), Task: taskToAPI(t.Task), WaitingFor: t.WaitingFor, NextStep: next, StepsDone: done, StepsTotal: len(t.Steps),
		})
	}
	return out, nil
}

func (h *Handler) ListTasks(ctx context.Context, req api.ListTasksRequestObject) (api.ListTasksResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.List(ctx, p, req.Params.IncludeClosed != nil && *req.Params.IncludeClosed, dayFromAPI(req.Params.ClosedSince),
		req.Params.Order != nil && *req.Params.Order == api.Position)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTasks200JSONResponse, 0, len(list))
	for _, t := range list {
		out = append(out, taskToAPI(t))
	}
	return out, nil
}

func (h *Handler) ListTaskAssignees(ctx context.Context, req api.ListTaskAssigneesRequestObject) (api.ListTaskAssigneesResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	people, err := h.svc.Assignees(ctx, p, req.Params.AreaId)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTaskAssignees200JSONResponse, 0, len(people))
	for _, person := range people {
		out = append(out, refToAPI(person))
	}
	return out, nil
}

func (h *Handler) ListTaskOffices(ctx context.Context, req api.ListTaskOfficesRequestObject) (api.ListTaskOfficesResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	offices, err := h.svc.Offices(ctx, p, req.Params.AreaId)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTaskOffices200JSONResponse, 0, len(offices))
	for _, o := range offices {
		option := api.TaskOfficeOption{Id: o.ID, Name: o.Name}
		if o.Holder != nil {
			holder := refToAPI(*o.Holder)
			option.Holder = &holder
		}
		if o.Deputy != nil {
			deputy := refToAPI(*o.Deputy)
			option.Deputy = &deputy
		}
		out = append(out, option)
	}
	return out, nil
}

func (h *Handler) CreateTask(ctx context.Context, req api.CreateTaskRequestObject) (api.CreateTaskResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.Create(ctx, p, inputFromAPI(*req.Body))
	if err != nil {
		return nil, err
	}
	return api.CreateTask201JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) GetTask(ctx context.Context, req api.GetTaskRequestObject) (api.GetTaskResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.Get(ctx, p, req.TaskId)
	if err != nil {
		return nil, err
	}
	return api.GetTask200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) UpdateTask(ctx context.Context, req api.UpdateTaskRequestObject) (api.UpdateTaskResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	b := req.Body
	d, err := h.svc.Update(ctx, p, req.TaskId, b.Version, inputFromAPI(api.TaskInput{
		Title: b.Title, Description: b.Description, AreaId: b.AreaId, OfficeId: b.OfficeId,
		ResponsibleId: b.ResponsibleId, DeputyId: b.DeputyId, DueDate: b.DueDate, Priority: b.Priority, LabelIds: b.LabelIds,
	}))
	if err != nil {
		return nil, err
	}
	return api.UpdateTask200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) UpdateTaskStatus(ctx context.Context, req api.UpdateTaskStatusRequestObject) (api.UpdateTaskStatusResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	in := StatusInput{Status: Status(req.Body.Status)}
	if req.Body.Place != nil {
		in.Place = &Place{After: req.Body.Place.After}
	}
	if req.Body.WaitingFor != nil {
		in.WaitingFor = *req.Body.WaitingFor
	}
	if req.Body.WaitingWhat != nil {
		in.WaitingWhat = *req.Body.WaitingWhat
	}
	d, err := h.svc.SetStatus(ctx, p, req.TaskId, req.Body.Version, in)
	if err != nil {
		return nil, err
	}
	return api.UpdateTaskStatus200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) AddTaskStep(ctx context.Context, req api.AddTaskStepRequestObject) (api.AddTaskStepResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.AddStep(ctx, p, req.TaskId, req.Body.Version, StepInput{Title: req.Body.Title, Assignment: assignmentFromAPI(req.Body.Assignment)})
	if err != nil {
		return nil, err
	}
	return api.AddTaskStep201JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) UpdateTaskStep(ctx context.Context, req api.UpdateTaskStepRequestObject) (api.UpdateTaskStepResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.UpdateStep(ctx, p, req.TaskId, req.StepId, req.Body.Version,
		StepInput{Title: req.Body.Title, Done: req.Body.Done, Assignment: assignmentFromAPI(req.Body.Assignment)})
	if err != nil {
		return nil, err
	}
	return api.UpdateTaskStep200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) OrderTaskSteps(ctx context.Context, req api.OrderTaskStepsRequestObject) (api.OrderTaskStepsResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.OrderSteps(ctx, p, req.TaskId, req.Body.Version, req.Body.StepIds)
	if err != nil {
		return nil, err
	}
	return api.OrderTaskSteps200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) DeleteTaskStep(ctx context.Context, req api.DeleteTaskStepRequestObject) (api.DeleteTaskStepResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.DeleteStep(ctx, p, req.TaskId, req.StepId)
	if err != nil {
		return nil, err
	}
	return api.DeleteTaskStep200JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) AddTaskComment(ctx context.Context, req api.AddTaskCommentRequestObject) (api.AddTaskCommentResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	d, err := h.svc.AddComment(ctx, p, req.TaskId, req.Body.Text)
	if err != nil {
		return nil, err
	}
	return api.AddTaskComment201JSONResponse(detailToAPI(d)), nil
}

func (h *Handler) ListTaskLabels(ctx context.Context, req api.ListTaskLabelsRequestObject) (api.ListTaskLabelsResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Labels(ctx, p)
	if err != nil {
		return nil, err
	}
	out := make(api.ListTaskLabels200JSONResponse, 0, len(list))
	for _, l := range list {
		out = append(out, labelToAPI(p, l))
	}
	return out, nil
}

func (h *Handler) CreateTaskLabel(ctx context.Context, req api.CreateTaskLabelRequestObject) (api.CreateTaskLabelResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	l, err := h.svc.CreateLabel(ctx, p, req.Body.Name)
	if err != nil {
		return nil, err
	}
	return api.CreateTaskLabel201JSONResponse(labelToAPI(p, l)), nil
}

func (h *Handler) UpdateTaskLabel(ctx context.Context, req api.UpdateTaskLabelRequestObject) (api.UpdateTaskLabelResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	l, err := h.svc.RenameLabel(ctx, p, req.LabelId, req.Body.Version, req.Body.Name)
	if err != nil {
		return nil, err
	}
	return api.UpdateTaskLabel200JSONResponse(labelToAPI(p, l)), nil
}

func (h *Handler) MergeTaskLabel(ctx context.Context, req api.MergeTaskLabelRequestObject) (api.MergeTaskLabelResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	l, err := h.svc.MergeLabel(ctx, p, req.LabelId, req.Body.Version, req.Body.IntoId)
	if err != nil {
		return nil, err
	}
	return api.MergeTaskLabel200JSONResponse(labelToAPI(p, l)), nil
}

func (h *Handler) DeleteTaskLabel(ctx context.Context, req api.DeleteTaskLabelRequestObject) (api.DeleteTaskLabelResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	if err := h.svc.DeleteLabel(ctx, p, req.LabelId); err != nil {
		return nil, err
	}
	return api.DeleteTaskLabel204Response{}, nil
}

func (h *Handler) ListTaskColumns(ctx context.Context, req api.ListTaskColumnsRequestObject) (api.ListTaskColumnsResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	list, err := h.svc.Columns(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.ListTaskColumns200JSONResponse(columnsToAPI(list)), nil
}

func (h *Handler) OrderTaskColumns(ctx context.Context, req api.OrderTaskColumnsRequestObject) (api.OrderTaskColumnsResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	order := make([]ColumnVersion, 0, len(req.Body.Columns))
	for _, c := range req.Body.Columns {
		order = append(order, ColumnVersion{Status: Status(c.Status), Version: c.Version})
	}
	list, err := h.svc.OrderColumns(ctx, p, order)
	if err != nil {
		return nil, err
	}
	return api.OrderTaskColumns200JSONResponse(columnsToAPI(list)), nil
}

func (h *Handler) UpdateTaskColumn(ctx context.Context, req api.UpdateTaskColumnRequestObject) (api.UpdateTaskColumnResponseObject, error) {
	p, err := access.MustPrincipalWithPrivate(ctx, req.TenantId)
	if err != nil {
		return nil, err
	}
	c, err := h.svc.RenameColumn(ctx, p, Status(req.Status), req.Body.Version, req.Body.Name)
	if err != nil {
		return nil, err
	}
	return api.UpdateTaskColumn200JSONResponse(columnToAPI(c)), nil
}

func columnToAPI(c Column) api.TaskColumn {
	return api.TaskColumn{Status: api.TaskColumnStatus(c.Status), Name: c.Name, Version: c.Version}
}

func columnsToAPI(list []Column) []api.TaskColumn {
	out := make([]api.TaskColumn, 0, len(list))
	for _, c := range list {
		out = append(out, columnToAPI(c))
	}
	return out
}

func labelToAPI(p access.Principal, l Label) api.TaskLabel {
	out := api.TaskLabel{Id: l.ID, Version: l.Version, Name: l.Name}
	if p.Has(PermLabels) {
		out.Tasks = &l.Tasks
	}
	return out
}

func inputFromAPI(b api.TaskInput) Input {
	var status Status
	if b.Status != nil {
		status = Status(*b.Status)
	}
	var labels []uuid.UUID
	if b.LabelIds != nil {
		labels = *b.LabelIds
	}
	var area int64
	if b.AreaId != nil {
		area = *b.AreaId
	}
	return Input{
		LabelIDs: labels,
		Status:   status,
		Title:    b.Title, Description: b.Description, AreaID: area, OfficeID: b.OfficeId,
		ResponsibleID: b.ResponsibleId, DeputyID: b.DeputyId, DueDate: dayFromAPI(b.DueDate), Priority: Priority(b.Priority),
	}
}

func taskToAPI(t Task) api.Task {
	done, next := t.stepsDone()
	out := api.Task{
		Id: t.ID, Version: t.Version, Title: t.Title, Area: areaToAPI(t.Area), Responsible: personToAPI(t.Responsible), Deputy: personToAPI(t.Deputy),
		DueDate: dayToAPI(t.DueDate), Priority: api.TaskPriority(t.Priority), Status: api.TaskStatus(t.Status),
		WaitingFor: t.WaitingFor, WaitingWhat: t.WaitingWhat, NextStep: next, StepsDone: done, StepsTotal: len(t.Steps),
		Comments: t.CommentCount, CanEdit: t.CanEdit, OfficeInCharge: t.OfficeInCharge,
		Labels: make([]api.TaskLabelRef, 0, len(t.Labels)),
	}
	for _, l := range t.Labels {
		out.Labels = append(out.Labels, api.TaskLabelRef{Id: l.ID, Name: l.Name})
	}
	out.Office = officeToAPI(t.Office)
	return out
}

// stepToAPI leaves out who finished the step, which only the task itself names.
func stepToAPI(s Step) api.TaskStep {
	return api.TaskStep{
		Id: s.ID, Title: s.Title, Done: s.DoneAt != nil, DoneAt: s.DoneAt, Office: officeToAPI(s.Office),
		Responsible: personToAPI(s.Responsible), Deputy: personToAPI(s.Deputy), DueDate: dayToAPI(s.DueDate), CanCheck: s.CanCheck,
	}
}

func officeToAPI(o *Office) *api.TaskOffice {
	if o == nil {
		return nil
	}
	return &api.TaskOffice{Id: o.ID, Name: o.Name}
}

func assignmentFromAPI(a *api.TaskStepAssignment) *Assignment {
	if a == nil {
		return nil
	}
	return &Assignment{OfficeID: a.OfficeId, ResponsibleID: a.ResponsibleId, DueDate: dayFromAPI(a.DueDate)}
}

func detailToAPI(d Detail) api.TaskDetail {
	out := api.TaskDetail{
		Task: taskToAPI(d.Task), Description: d.Description, CreatedBy: refToAPI(d.CreatedBy), CreatedAt: d.CreatedAt, ClosedAt: d.ClosedAt,
		Steps: make([]api.TaskStep, 0, len(d.Steps)), Comments: make([]api.TaskComment, 0, len(d.Comments)),
	}
	for _, s := range d.Steps {
		step := stepToAPI(s)
		if s.DoneBy != nil {
			step.DoneBy = &api.UserRef{Id: *s.DoneBy, DisplayName: d.DoneBy[*s.DoneBy]}
		}
		out.Steps = append(out.Steps, step)
	}
	for _, c := range d.Comments {
		out.Comments = append(out.Comments, api.TaskComment{Id: c.ID, Author: refToAPI(c.Author), Text: c.Text, CreatedAt: c.CreatedAt})
	}
	return out
}

func areaToAPI(a store.Area) api.TaskArea {
	return api.TaskArea{Id: a.ID, Name: a.Name, Active: a.Active}
}

func personToAPI(p *Person) *api.TaskPerson {
	if p == nil {
		return nil
	}
	return &api.TaskPerson{Id: p.ID, DisplayName: p.Name, HasAccess: p.HasAccess}
}

func refToAPI(p Person) api.UserRef { return api.UserRef{Id: p.ID, DisplayName: p.Name} }

func dayFromAPI(d *openapi_types.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}

func dayToAPI(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}
