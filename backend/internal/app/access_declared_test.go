package app_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

// declaredAccess is what an operation for members of a tenant says about who may call it.
type declaredAccess struct {
	operation, method, path string
	tags, permissions       []string
	admin, members          bool
}

func declaredAccesses(t *testing.T) []declaredAccess {
	t.Helper()
	spec, err := api.GetSpec()
	if err != nil {
		t.Fatal(err)
	}
	var out []declaredAccess
	for path, item := range spec.Paths.Map() {
		if !strings.HasPrefix(path, "/api/tenants/{tenantId}/") {
			continue
		}
		for method, op := range item.Operations() {
			// The embedded specification spells operations like the generated Go names.
			d := declaredAccess{operation: strings.ToLower(op.OperationID[:1]) + op.OperationID[1:], method: method, path: path, tags: op.Tags}
			declared, _ := op.Extensions["x-access"].(map[string]any)
			for _, p := range asList(declared["permissions"]) {
				d.permissions = append(d.permissions, fmt.Sprint(p))
			}
			d.admin, _ = declared["admin"].(bool)
			d.members, _ = declared["members"].(bool)
			out = append(out, d)
		}
	}
	slices.SortFunc(out, func(a, b declaredAccess) int { return strings.Compare(a.operation, b.operation) })
	return out
}

func asList(v any) []any {
	list, _ := v.([]any)
	return list
}

func TestEveryTenantEndpointDeclaresAccess(t *testing.T) {
	known := catalog(t)
	named := map[string]bool{}
	all := declaredAccesses(t)
	if len(all) < 60 {
		t.Fatalf("found only %d operations for tenants", len(all))
	}
	for _, d := range all {
		ways := 0
		for _, chosen := range []bool{len(d.permissions) > 0, d.admin, d.members} {
			if chosen {
				ways++
			}
		}
		if ways != 1 {
			t.Errorf("%s must declare exactly one of permissions, admin and members in x-access", d.operation)
		}
		for _, p := range d.permissions {
			if _, ok := known.Find(p); !ok {
				t.Errorf("%s names the permission %q, which is not in the catalogue", d.operation, p)
			}
			named[p] = true
		}
	}
	for _, p := range known.Keys() {
		if !named[p] {
			t.Errorf("no operation asks for %q", p)
		}
	}
}

type sampleRequest struct {
	// path follows /api/tenants/{tenantId}/.
	path string
	body any
}

// sampleRequests has a well-formed request for every operation of a tenant.
// The objects they name need not exist: a refusal for a missing permission or a foreign tenant comes first.
func sampleRequests(admin *client, area api.Area, task api.TaskDetail, member api.Member) map[string]func(api.User) sampleRequest {
	fixed := func(path string, body any) func(api.User) sampleRequest {
		return func(api.User) sampleRequest { return sampleRequest{path, body} }
	}
	version, missing := task.Task.Version, uuid.NewString()
	taskAt := func(rest string) string { return "tasks/" + task.Task.Id.String() + rest }
	row := api.MemberImportRow{Line: 2, FirstName: "Mia", LastName: "Muster", TargetGroups: []string{}}
	return map[string]func(api.User) sampleRequest{
		"updateTenantChannel":     fixed("channels/whatsapp", channelInput(1, true, "")),
		"getMailbox":              fixed("mailbox", nil),
		"updateMailbox":           fixed("mailbox", mailboxInput(0, "geheim")),
		"deleteMailbox":           fixed("mailbox", nil),
		"testMailbox":             fixed("mailbox/test", nil),
		"startMicrosoftLogin":     fixed("mailbox/microsoft/login", nil),
		"connectMicrosoftMailbox": fixed("mailbox/microsoft", api.ConnectMicrosoftRequest{Code: "code", State: "state"}),
		"listMembers":             fixed("members", nil),
		"createMember":            fixed("members", api.CreateMemberRequest{FirstName: "Neu", LastName: "Fantasie", TargetGroups: []api.TargetGroup{}}),
		"importMembers":           fixed("members/import", api.ImportMembersRequest{DryRun: true, Rows: []api.MemberImportRow{row}}),
		"updateMember":            fixed("members/"+missing, updateOf(member)),
		"createSurvey": func(u api.User) sampleRequest {
			return sampleRequest{"surveys", surveyInput("Umfrage von "+u.DisplayName, u.Departments[0])}
		},
		"listTasks":        fixed("tasks", nil),
		"getTask":          fixed(taskAt(""), nil),
		"updateTask":       fixed(taskAt(""), updateOfTask(task)),
		"updateTaskStatus": fixed(taskAt("/status"), api.UpdateTaskStatusRequest{Version: version, Status: "done"}),
		"addTaskStep":      fixed(taskAt("/steps"), api.AddTaskStepRequest{Version: version, Title: "Neu"}),
		"orderTaskSteps":   fixed(taskAt("/step-order"), api.OrderTaskStepsRequest{Version: version, StepIds: []uuid.UUID{task.Steps[0].Id}}),
		"updateTaskStep":   fixed(taskAt("/steps/"+task.Steps[0].Id.String()), api.UpdateTaskStepRequest{Version: version, Title: "Neu", Done: true}),
		"deleteTaskStep":   fixed(taskAt("/steps/"+task.Steps[0].Id.String()), nil),
		"addTaskComment":   fixed(taskAt("/comments"), api.AddTaskCommentRequest{Text: "Hallo"}),
		"listTaskLabels":   fixed("task-labels", nil),
		"createTaskLabel":  fixed("task-labels", api.TaskLabelInput{Name: "Neu"}),
		"updateTaskLabel":  fixed("task-labels/"+missing, api.UpdateTaskLabelRequest{Version: 1, Name: "Neu"}),
		"mergeTaskLabel":   fixed("task-labels/"+missing+"/merge", api.MergeTaskLabelRequest{Version: 1, IntoId: uuid.New()}),
		"deleteTaskLabel":  fixed("task-labels/"+missing, nil),
		"listTaskColumns":  fixed("task-columns", nil),
		"orderTaskColumns": fixed("task-columns", api.TaskColumnOrderInput{Columns: []struct {
			Status  api.TaskColumnStatus  `json:"status"`
			Version api.TaskColumnVersion `json:"version"`
		}{{Status: "done"}, {Status: "waiting"}, {Status: "in_progress"}, {Status: "open"}, {Status: "idea"}}}),
		"updateTaskColumn":  fixed("task-columns/open", api.TaskColumnInput{Name: "Neu"}),
		"createTask":        fixed("tasks", taskInput(area.Id, "Neu")),
		"listTaskAssignees": fixed(fmt.Sprintf("task-assignees?areaId=%d", area.Id), nil),
		"listTaskOffices":   fixed(fmt.Sprintf("task-offices?areaId=%d", area.Id), nil),
		"createArea":        fixed("areas", api.AreaInput{Name: "Neuer Bereich"}),
		"updateArea":        fixed("areas/999999", api.UpdateAreaRequest{Version: 1, Name: "Anders", Active: true}),
		"createOffice":      fixed("areas/999999/offices", api.OfficeInput{Name: "Kassenwart"}),
		"updateOffice":      fixed("offices/999999", api.UpdateOfficeRequest{Version: 1, Name: "Kassenwart"}),
		"deleteOffice":      fixed("offices/999999", nil),
		"listOfficeHolders": fixed("office-holders", nil),
		"listAuditEntries":  fixed("audit", nil),

		"updateTenantSetup":         fixed("setup", setupInput(1, false)),
		"createDepartment":          fixed("departments", api.CreateDepartmentRequest{Name: "Neues Ressort"}),
		"updateDepartment":          fixed("departments/"+missing, api.UpdateDepartmentRequest{Version: 1, Name: "Anders", Active: true}),
		"getDepartment":             fixed("departments/board", nil),
		"setDepartmentPermissions":  fixed("departments/board/permissions", api.SetDepartmentPermissionsRequest{Version: 1, Permissions: []string{}}),
		"listDepartmentPermissions": fixed("department-permissions", nil),
		"listPermissions":           fixed("permissions", nil),
		"listUsers":                 fixed("users", nil),
		"listAssignableAreas":       fixed("assignable-areas", nil),
		"createUser": fixed("users", api.CreateUserRequest{
			Username: "neu@example.org", DisplayName: "Neu", Admin: notAdmin, Departments: []api.Department{}, AreaIds: []int64{},
		}),
		"updateUser": fixed("users/999999", api.UpdateUserRequest{
			Version: 1, DisplayName: "Neu", Admin: notAdmin, Active: true, Departments: []api.Department{}, AreaIds: []int64{},
		}),
		"resetUserPassword": fixed("users/999999/password-reset", nil),

		"listAreas":                  fixed("areas", nil),
		"listOffices":                fixed("areas/999999/offices", nil),
		"listDepartments":            fixed("departments", nil),
		"listTenantChannels":         fixed("channels", nil),
		"listSurveys":                fixed("surveys", nil),
		"getSurvey":                  fixed("surveys/"+missing, nil),
		"updateSurvey":               fixed("surveys/"+missing, updateOfSurvey(1, surveyInput("Neu", "sports"))),
		"startSurvey":                fixed("surveys/"+missing+"/start", api.StartSurveyRequest{Version: 1, Deadline: *day("2027-03-01")}),
		"previewSurveyInvitation":    fixed("surveys/"+missing+"/invitation?deadline=2027-03-01", nil),
		"repeatSurveyMails":          fixed("surveys/"+missing+"/mails/repeat", api.RepeatSurveyMailsRequest{MailIds: []uuid.UUID{uuid.New()}}),
		"listSurveyViewerCandidates": fixed("surveys/"+missing+"/viewer-candidates", nil),
		"updateSurveyViewers":        fixed("surveys/"+missing+"/viewers", api.UpdateSurveyViewersRequest{Version: 1, UserIds: []int64{}}),
		"getSurveyDistribution":      fixed("surveys/"+missing+"/distribution", nil),
		"assignSurveyAnswer":         fixed("surveys/"+missing+"/answers/"+missing+"/member", api.AssignSurveyAnswerRequest{Version: 1}),
		"setAutomaticReminders":      fixed("surveys/"+missing+"/automatic-reminders", api.AutomaticRemindersRequest{Version: 1}),
		"recordSurveyReminder":       fixed("surveys/"+missing+"/reminders", api.RecordSurveyReminderRequest{Number: 1}),
		"getSurveyResults":           fixed("surveys/"+missing+"/results", nil),
		"listProcesses":              fixed("processes", nil),
		"listProcessRuns":            fixed("process-runs", nil),
		"startProcessRun":            fixed("process-runs", startRequest("Neu")),
		"getProcessRun":              fixed("process-runs/"+missing, nil),
		"updateProcessRun":           fixed("process-runs/"+missing, api.UpdateProcessRunRequest{Version: 1, Title: "Neu", EventDate: *day("2027-03-01")}),
		"takeOverProcessRun":         fixed("process-runs/"+missing+"/responsible", api.TakeOverProcessRunRequest{Version: 1}),
		"closeProcessRun":            fixed("process-runs/"+missing+"/state", api.CloseProcessRunRequest{Version: 1, State: "completed"}),
		"actOnProcessStep":           fixed("process-runs/"+missing+"/steps/"+missing+"/actions", api.ProcessStepActionRequest{Version: 1, Action: "claim"}),
	}
}

type accessEnv struct {
	*env
	admin   *client
	samples map[string]func(api.User) sampleRequest
}

func newAccessEnv(t *testing.T) accessEnv {
	t.Helper()
	e := newEnv(t)
	admin := setupAdmin(t, e)
	switchTasks(admin, true)
	switchSurveys(admin, true)
	area := createArea(admin, "TTV Musterhausen")
	task := addStep(admin, createTask(admin, taskInput(area.Id, "Halle buchen")), "Anrufen")
	return accessEnv{env: e, admin: admin, samples: sampleRequests(admin, area, task, createMember(admin, "Mia"))}
}

// send returns the status and the message of the answer.
func (e accessEnv) send(c *client, d declaredAccess, u api.User) (int, string) {
	e.t.Helper()
	sample, ok := e.samples[d.operation]
	if !ok {
		e.t.Fatalf("%s has no sample request; add one to sampleRequests", d.operation)
	}
	r := sample(u)
	var raw json.RawMessage
	status := c.do(strings.ToUpper(d.method), "/t/"+r.path, r.body, &raw)
	var answer api.Error
	// Answers that are not errors have another shape and no message.
	_ = json.Unmarshal(raw, &answer)
	return status, answer.Message
}

func TestDeclaredPermissionsAreEnforced(t *testing.T) {
	e := newAccessEnv(t)
	bare, bareUser := memberWith(e.admin)
	for _, d := range declaredAccesses(t) {
		if len(d.permissions) == 0 {
			continue
		}
		status, refusal := e.send(bare, d, bareUser)
		if status != http.StatusForbidden {
			t.Errorf("%s answers %d (%s) to a member without permissions, want 403", d.operation, status, refusal)
			continue
		}
		for _, p := range d.permissions {
			c, user := memberWith(e.admin, p)
			if status, message := e.send(c, d, user); status == http.StatusForbidden && message == refusal {
				t.Errorf("%s refuses a member with %q like one without: %s", d.operation, p, message)
			}
		}
	}
}

func TestAdminEndpointsRejectOtherMembers(t *testing.T) {
	e := newAccessEnv(t)
	powerful, user := memberWith(e.admin, catalog(t).Keys()...)
	for _, d := range declaredAccesses(t) {
		if !d.admin {
			continue
		}
		if status, message := e.send(powerful, d, user); status != http.StatusForbidden || message != "Nur Admins dürfen das." {
			t.Errorf("%s answers %d (%s) to a member with every permission, want the refusal for admins", d.operation, status, message)
		}
	}
}
