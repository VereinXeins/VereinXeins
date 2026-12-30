// Package surveys is the app function for process S01: people with a department ask members for answers.
package surveys

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantfunctions"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

var Manifest = tenantfunctions.Manifest{
	Key:         "surveys",
	Name:        "Umfragen",
	Description: "Mitglieder befragen und Rückmeldungen auswerten.",
}

const tokenBytes = 32

type Service struct {
	pool      *pgxpool.Pool
	mails     *mail.Service
	publicURL string
}

// NewService needs the address of the app for the links in mails. Without mails, surveys are only handed out by hand.
func NewService(pool *pgxpool.Pool, mails *mail.Service, publicURL string) *Service {
	s := &Service{pool: pool, mails: mails, publicURL: strings.TrimSuffix(publicURL, "/")}
	if mails != nil {
		mails.WrittenBy(invitation, s.writeInvitation)
		for n := 1; n <= maxReminders; n++ {
			mails.WrittenBy(reminderOccasion(n), s.writeReminder)
		}
	}
	return s
}

type Person struct {
	ID   int64
	Name string
}

type Survey struct {
	store.SurveysSurvey
	Status       Status
	Items        []Item
	Responsible  Person
	Viewers      []Person
	Participants int64
	// Responded is the number of answers that count.
	Responded int64
	Reminders []store.SurveysReminder
	// DueReminder is 1 or 2, or 0 if none is due by hand.
	DueReminder int
	// NextReminder is the day on which the app reminds by itself, or nil.
	NextReminder *time.Time
}

func (s Survey) visibleTo(p access.Principal) bool {
	return s.ResponsibleID == p.ID || slices.ContainsFunc(s.Viewers, func(v Person) bool { return v.ID == p.ID })
}

// List returns only surveys the caller is responsible for or was given access to, for admins as well.
func (s *Service) List(ctx context.Context, p access.Principal) ([]Survey, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return nil, err
	}
	var out []Survey
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		rows, err := q.ListSurveys(ctx, store.ListSurveysParams{TenantID: p.TenantID, UserID: p.ID})
		if err != nil {
			return fmt.Errorf("list surveys: %w", err)
		}
		out, err = withDetails(ctx, q, p, rows...)
		out = slices.DeleteFunc(out, func(s Survey) bool { return !s.visibleTo(p) })
		return err
	})
	return out, err
}

func (s *Service) Get(ctx context.Context, p access.Principal, id uuid.UUID) (Survey, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return Survey{}, err
	}
	var out Survey
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		row, err := q.GetSurvey(ctx, store.GetSurveyParams{TenantID: p.TenantID, ID: id})
		if err != nil {
			return notFound(err)
		}
		out, err = visible(ctx, q, p, row)
		return err
	})
	return out, err
}

type Input struct {
	Name, Description string
	Department        access.Department
	Items             []Item
	Mandatory         bool
	Anonymous         bool
	TargetGroups      []members.TargetGroup
}

func (s *Service) Create(ctx context.Context, p access.Principal, in Input) (Survey, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return Survey{}, err
	}
	if err := requireDepartment(p, in.Department); err != nil {
		return Survey{}, err
	}
	in, err := normalize(in)
	if err != nil {
		return Survey{}, err
	}
	form, err := json.Marshal(in.Items)
	if err != nil {
		return Survey{}, fmt.Errorf("encode form: %w", err)
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Survey{}, fmt.Errorf("generate id: %w", err)
	}

	var out Survey
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		row, err := q.CreateSurvey(ctx, store.CreateSurveyParams{
			ID: id, TenantID: p.TenantID, ResponsibleID: p.ID, Department: string(in.Department), Name: in.Name, Description: in.Description,
			Form: form, Mandatory: in.Mandatory, Anonymous: in.Anonymous, TargetGroups: groupStrings(in.TargetGroups),
		})
		if err != nil {
			return nameTaken(err)
		}
		if err := record(ctx, q, p, id, "survey.created", "Umfrage angelegt", nil); err != nil {
			return err
		}
		out, err = withDetail(ctx, q, p, row)
		return err
	})
	return out, err
}

func (s *Service) Update(ctx context.Context, p access.Principal, id uuid.UUID, version int64, in Input) (Survey, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		if err := requireDraft(before); err != nil {
			return err
		}
		if err := requireDepartment(p, in.Department); err != nil {
			return err
		}
		in, err := normalize(in)
		if err != nil {
			return err
		}
		form, err := json.Marshal(in.Items)
		if err != nil {
			return fmt.Errorf("encode form: %w", err)
		}
		changed, err := changedFields(before, in, form)
		if err != nil {
			return err
		}
		if len(changed) == 0 {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		if _, err := q.UpdateSurvey(ctx, store.UpdateSurveyParams{
			TenantID: p.TenantID, ID: id, Department: string(in.Department), Name: in.Name, Description: in.Description,
			Form: form, Mandatory: in.Mandatory, Anonymous: in.Anonymous, TargetGroups: groupStrings(in.TargetGroups),
		}); err != nil {
			return nameTaken(err)
		}
		return record(ctx, q, p, id, "survey.updated", "Umfrage geändert", map[string]any{"changedFields": changed})
	})
}

// Start fixes who takes part. From then on only the access of further people can be changed.
func (s *Service) Start(ctx context.Context, p access.Principal, id uuid.UUID, version int64, deadline time.Time, sendMails bool) (Survey, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		if err := requireDraft(before); err != nil {
			return err
		}
		if err := requireDepartment(p, access.Department(before.Department)); err != nil {
			return err
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		now := time.Now()
		if err := checkDeadline(before.Mandatory, now, deadline); err != nil {
			return err
		}
		participants, err := members.InTargetGroups(ctx, q, p, groupsOf(before))
		if err != nil {
			return err
		}
		if len(participants) == 0 {
			return apperr.Invalid("In den gewählten Zielgruppen gibt es keine aktiven Mitglieder.")
		}
		for _, m := range participants {
			if err := addParticipant(ctx, q, p, id, m); err != nil {
				return err
			}
		}
		token := make([]byte, tokenBytes)
		if _, err := rand.Read(token); err != nil {
			return fmt.Errorf("generate token: %w", err)
		}
		if _, err := q.StartSurvey(ctx, store.StartSurveyParams{TenantID: p.TenantID, ID: id, StartedAt: now, Deadline: deadline, Token: token}); err != nil {
			return fmt.Errorf("start survey: %w", err)
		}
		if !sendMails {
			return record(ctx, q, p, id, "survey.started", "Umfrage gestartet", nil)
		}
		if err := s.invite(ctx, q, p, id, participants); err != nil {
			return err
		}
		if err := q.SetAutomaticReminders(ctx, store.SetAutomaticRemindersParams{TenantID: p.TenantID, ID: id, Active: true}); err != nil {
			return fmt.Errorf("set automatic reminders: %w", err)
		}
		return record(ctx, q, p, id, "survey.started", "Umfrage gestartet, Einladungen gehen per E-Mail hinaus", nil)
	})
}

// ViewerCandidates lists who can be given access. It stays available if the responsible person has lost all departments.
func (s *Service) ViewerCandidates(ctx context.Context, p access.Principal, id uuid.UUID) ([]Person, error) {
	survey, err := s.Get(ctx, p, id)
	if err != nil {
		return nil, err
	}
	if err := requireResponsible(p, survey); err != nil {
		return nil, err
	}
	var out []Person
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		people, err := users.Directory(ctx, q, p)
		if err != nil {
			return err
		}
		for _, c := range people {
			if c.Active && c.ID != survey.ResponsibleID {
				out = append(out, Person{c.ID, c.DisplayName})
			}
		}
		return nil
	})
	return out, err
}

// SetViewers replaces the people who may see the survey besides the responsible person.
func (s *Service) SetViewers(ctx context.Context, p access.Principal, id uuid.UUID, version int64, userIDs []int64) (Survey, error) {
	return s.change(ctx, p, id, func(q *store.Queries, before Survey) error {
		wanted := slices.Compact(slices.Sorted(slices.Values(userIDs)))
		wanted = slices.DeleteFunc(wanted, func(id int64) bool { return id == before.ResponsibleID })
		current := make([]int64, 0, len(before.Viewers))
		for _, v := range before.Viewers {
			current = append(current, v.ID)
		}
		added, removed := without(wanted, current), without(current, wanted)
		if len(added)+len(removed) == 0 {
			return nil
		}
		if err := apperr.CheckVersion(before.Version, version); err != nil {
			return err
		}
		people, err := users.Directory(ctx, q, p)
		if err != nil {
			return err
		}
		for _, id := range added {
			if !slices.ContainsFunc(people, func(c users.Colleague) bool { return c.ID == id && c.Active }) {
				return apperr.Invalid("Zugriff können nur Personen mit aktivem Zugang zu diesem Verein bekommen.")
			}
		}
		if err := q.DeleteSurveyViewers(ctx, store.DeleteSurveyViewersParams{TenantID: p.TenantID, SurveyID: id}); err != nil {
			return fmt.Errorf("delete viewers: %w", err)
		}
		if err := q.AddSurveyViewers(ctx, store.AddSurveyViewersParams{TenantID: p.TenantID, SurveyID: id, UserIds: wanted}); err != nil {
			return fmt.Errorf("add viewers: %w", err)
		}
		if _, err := q.TouchSurvey(ctx, store.TouchSurveyParams{TenantID: p.TenantID, ID: id}); err != nil {
			return fmt.Errorf("raise version: %w", err)
		}
		return record(ctx, q, p, id, "survey.viewers_changed", "Zugriff auf Umfrage geändert", map[string]any{"added": added, "removed": removed})
	})
}

// change locks the survey, lets the responsible person apply a change and returns the result.
func (s *Service) change(ctx context.Context, p access.Principal, id uuid.UUID, apply func(q *store.Queries, before Survey) error) (Survey, error) {
	if err := access.RequireAppFunction(p, Manifest.Key); err != nil {
		return Survey{}, err
	}
	var out Survey
	err := database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		row, err := q.LockSurvey(ctx, store.LockSurveyParams{TenantID: p.TenantID, ID: id})
		if err != nil {
			return notFound(err)
		}
		before, err := visible(ctx, q, p, row)
		if err != nil {
			return err
		}
		if err := requireResponsible(p, before); err != nil {
			return err
		}
		if err := apply(q, before); err != nil {
			return err
		}
		if row, err = q.GetSurvey(ctx, store.GetSurveyParams{TenantID: p.TenantID, ID: id}); err != nil {
			return fmt.Errorf("reload survey: %w", err)
		}
		out, err = withDetail(ctx, q, p, row)
		return err
	})
	return out, err
}

// visible hides the survey from everyone without access, as if it did not exist.
func visible(ctx context.Context, q *store.Queries, p access.Principal, row store.SurveysSurvey) (Survey, error) {
	survey, err := withDetail(ctx, q, p, row)
	if err != nil {
		return Survey{}, err
	}
	if !survey.visibleTo(p) {
		return Survey{}, notFound(pgx.ErrNoRows)
	}
	return survey, nil
}

func withDetail(ctx context.Context, q *store.Queries, p access.Principal, row store.SurveysSurvey) (Survey, error) {
	list, err := withDetails(ctx, q, p, row)
	if err != nil {
		return Survey{}, err
	}
	return list[0], nil
}

// withDetails reads the viewers last. If access is withdrawn meanwhile, visibleTo then hides what was read before.
func withDetails(ctx context.Context, q *store.Queries, p access.Principal, rows ...store.SurveysSurvey) ([]Survey, error) {
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	counts, err := q.CountSurveyParticipants(ctx, store.CountSurveyParticipantsParams{TenantID: p.TenantID, SurveyIds: ids})
	if err != nil {
		return nil, fmt.Errorf("count participants: %w", err)
	}
	answers, err := q.ListSurveyAnswers(ctx, store.ListSurveyAnswersParams{TenantID: p.TenantID, SurveyIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list answers: %w", err)
	}
	answersOf := map[uuid.UUID][]store.SurveysAnswer{}
	for _, a := range answers {
		answersOf[a.SurveyID] = append(answersOf[a.SurveyID], a)
	}
	reminders, err := q.ListSurveyReminders(ctx, store.ListSurveyRemindersParams{TenantID: p.TenantID, SurveyIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list reminders: %w", err)
	}
	viewers, err := q.ListSurveyViewers(ctx, store.ListSurveyViewersParams{TenantID: p.TenantID, SurveyIds: ids})
	if err != nil {
		return nil, fmt.Errorf("list viewers: %w", err)
	}
	people, err := users.Directory(ctx, q, p)
	if err != nil {
		return nil, err
	}
	names := make(map[int64]string, len(people))
	for _, c := range people {
		names[c.ID] = c.DisplayName
	}

	now := time.Now()
	out := make([]Survey, 0, len(rows))
	for _, r := range rows {
		survey := Survey{SurveysSurvey: r, Status: statusAt(now, r.Deadline), Responsible: Person{r.ResponsibleID, names[r.ResponsibleID]}}
		if survey.Items, err = decodeForm(r.Form); err != nil {
			return nil, err
		}
		for _, v := range viewers {
			if v.SurveyID == r.ID {
				survey.Viewers = append(survey.Viewers, Person{v.UserID, names[v.UserID]})
			}
		}
		for _, c := range counts {
			if c.SurveyID == r.ID {
				survey.Participants = c.Participants
			}
		}
		for _, sent := range reminders {
			if sent.SurveyID == r.ID {
				survey.Reminders = append(survey.Reminders, sent)
			}
		}
		survey.Responded = int64(len(counted(answersOf[r.ID])))
		if survey.Status == Running && int64(len(answeredParticipants(answersOf[r.ID]))) < survey.Participants {
			if days := sentDays(survey.Reminders); remindsItself(r) {
				survey.NextReminder = nextReminder(*r.StartedAt, days, *r.Deadline, now)
			} else {
				survey.DueReminder = dueReminder(*r.StartedAt, days, now)
			}
		}
		out = append(out, survey)
	}
	return out, nil
}

func addParticipant(ctx context.Context, q *store.Queries, p access.Principal, surveyID uuid.UUID, m store.Member) error {
	id, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("generate id: %w", err)
	}
	if err := q.AddSurveyParticipant(ctx, store.AddSurveyParticipantParams{
		ID: id, TenantID: p.TenantID, SurveyID: surveyID, MemberID: m.ID, TargetGroups: m.TargetGroups,
	}); err != nil {
		return fmt.Errorf("add participant: %w", err)
	}
	return nil
}

// record leaves out names and texts, because entries can never be deleted.
func record(ctx context.Context, q *store.Queries, p access.Principal, id uuid.UUID, action, summary string, details map[string]any) error {
	return audit.Record(ctx, q, p, audit.Entry{Action: action, EntityType: "survey", EntityID: id.String(), Summary: summary, Details: details})
}

// requireDepartment asks the department the survey runs for: the permission of another department of p does not count.
func requireDepartment(p access.Principal, d access.Department) error {
	if p.HasIn(d, PermCreate) {
		return nil
	}
	return apperr.Forbidden("Umfragen kannst du nur für ein Ressort anlegen, das Umfragen anlegen darf.")
}

func requireResponsible(p access.Principal, s Survey) error {
	if s.ResponsibleID == p.ID {
		return nil
	}
	return apperr.Forbidden("Das darf nur die verantwortliche Person.")
}

func requireDraft(s Survey) error {
	if s.Status == Draft {
		return nil
	}
	return apperr.Conflict("Die Umfrage ist schon gestartet und lässt sich nicht mehr ändern.")
}

func normalize(in Input) (Input, error) {
	in.Name, in.Description = strings.TrimSpace(in.Name), strings.TrimSpace(in.Description)
	if in.Name == "" || in.Description == "" {
		return Input{}, apperr.Invalid("Bitte Name und Beschreibung angeben.")
	}
	items, err := normalizeForm(in.Items)
	if err != nil {
		return Input{}, err
	}
	in.Items = items
	groups, err := members.NormalizeTargetGroups(in.TargetGroups)
	if err != nil {
		return Input{}, err
	}
	if len(groups) == 0 {
		return Input{}, apperr.Invalid("Bitte mindestens eine Zielgruppe wählen.")
	}
	in.TargetGroups = groups
	if in.Mandatory && in.Anonymous {
		return Input{}, apperr.Invalid("Eine Umfrage mit Teilnahmepflicht kann nicht anonym sein.")
	}
	return in, nil
}

// changedFields encodes the stored form again, because the database keeps JSON in a different layout.
func changedFields(before Survey, in Input, form []byte) ([]string, error) {
	stored, err := json.Marshal(before.Items)
	if err != nil {
		return nil, fmt.Errorf("encode form: %w", err)
	}
	var out []string
	for _, f := range []struct {
		name string
		same bool
	}{
		{"name", before.Name == in.Name},
		{"description", before.Description == in.Description},
		{"department", before.Department == string(in.Department)},
		{"items", bytes.Equal(stored, form)},
		{"mandatory", before.Mandatory == in.Mandatory},
		{"anonymous", before.Anonymous == in.Anonymous},
		{"targetGroups", slices.Equal(before.TargetGroups, groupStrings(in.TargetGroups))},
	} {
		if !f.same {
			out = append(out, f.name)
		}
	}
	return out, nil
}

func groupStrings(groups []members.TargetGroup) []string {
	out := make([]string, 0, len(groups))
	for _, g := range groups {
		out = append(out, string(g))
	}
	return out
}

func groupsOf(s Survey) []members.TargetGroup {
	out := make([]members.TargetGroup, 0, len(s.TargetGroups))
	for _, g := range s.TargetGroups {
		out = append(out, members.TargetGroup(g))
	}
	return out
}

func without(list, excluded []int64) []int64 {
	out := []int64{}
	for _, id := range list {
		if !slices.Contains(excluded, id) {
			out = append(out, id)
		}
	}
	return out
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound("Umfrage nicht gefunden.")
	}
	return fmt.Errorf("get survey: %w", err)
}

func nameTaken(err error) error {
	if database.IsUniqueViolation(err) {
		return apperr.Conflict("Eine Umfrage mit diesem Namen gibt es schon.")
	}
	return fmt.Errorf("save survey: %w", err)
}
