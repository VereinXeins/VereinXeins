package devseed

import (
	"context"
	"encoding/base64"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/modules/surveys"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/tenantmodules"
)

type demoSurvey struct {
	responsible string
	input       surveys.Input
	// runsFor is the number of days until the deadline. Without it the survey stays a draft.
	runsFor int
	viewers []string
	answers []surveys.AnswerInput
}

func demoSurveys() []demoSurvey {
	return []demoSurvey{summerParty(), youthTrip(), readiness(), training(), generalMeeting()}
}

func (s *seeder) createSurveys(ctx context.Context) error {
	if _, err := tenantmodules.NewService(s.pool, surveys.Manifest).SetEnabled(ctx, s.principals[admin].Account, s.tenantID, surveys.Manifest.Key, true); err != nil {
		return fmt.Errorf("switch on: %w", err)
	}
	if err := s.signIn(ctx); err != nil {
		return err
	}
	svc := surveys.NewService(s.pool)
	for _, d := range demoSurveys() {
		if err := s.createSurvey(ctx, svc, d); err != nil {
			return fmt.Errorf("%q: %w", d.input.Name, err)
		}
	}
	return nil
}

func (s *seeder) createSurvey(ctx context.Context, svc *surveys.Service, d demoSurvey) error {
	responsible := s.principals[d.responsible]
	survey, err := svc.Create(ctx, responsible, d.input)
	if err != nil {
		return err
	}
	if len(d.viewers) > 0 {
		ids := make([]int64, 0, len(d.viewers))
		for _, username := range d.viewers {
			ids = append(ids, s.principals[username].ID)
		}
		if survey, err = svc.SetViewers(ctx, responsible, survey.ID, survey.Version, ids); err != nil {
			return fmt.Errorf("set viewers: %w", err)
		}
	}
	if d.runsFor == 0 {
		return nil
	}
	deadline := time.Now().UTC().Truncate(24*time.Hour).AddDate(0, 0, d.runsFor)
	if survey, err = svc.Start(ctx, responsible, survey.ID, survey.Version, deadline); err != nil {
		return fmt.Errorf("start: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(survey.Token)
	for _, a := range d.answers {
		if err := svc.Answer(ctx, s.tenantID, token, a); err != nil {
			return fmt.Errorf("answer: %w", err)
		}
	}
	return nil
}

func option(label string) surveys.Option { return surveys.Option{ID: uuid.New(), Label: label} }

func options(labels ...string) []surveys.Option {
	out := make([]surveys.Option, 0, len(labels))
	for _, l := range labels {
		out = append(out, option(l))
	}
	return out
}

func chosen(question surveys.Item, indexes ...int) surveys.Value {
	v := surveys.Value{QuestionID: question.ID}
	for _, i := range indexes {
		v.OptionIDs = append(v.OptionIDs, question.Options[i].ID)
	}
	return v
}

func number(question surveys.Item, n float64) surveys.Value {
	return surveys.Value{QuestionID: question.ID, Number: &n}
}

func text(question surveys.Item, s string) surveys.Value {
	return surveys.Value{QuestionID: question.ID, Text: s}
}

// summerParty asks for food and seats only if someone is coming.
func summerParty() demoSurvey {
	no := option("Ich komme nicht")
	no.GoTo = "end"
	return demoSurvey{responsible: bezirk, input: surveys.Input{
		Name: "Anmeldung Sommerfest", Description: "Ziel: Wir planen Essen und Sitzplätze nach der Zahl der Zusagen.",
		Department: access.DepartmentEvents, TargetGroups: groups(members.HobbyPlayer, members.ActiveAdult, members.Passive),
		Items: []surveys.Item{
			{ID: uuid.New(), Type: surveys.Choice, Title: "Kommst du zum Sommerfest?", Required: true, Options: []surveys.Option{option("Ich komme"), no}},
			{ID: uuid.New(), Type: surveys.Text, Title: "Wie viele Personen bringst du mit?", Required: true, Format: surveys.Number},
			{ID: uuid.New(), Type: surveys.Choice, Title: "Was möchtest du essen?", AllowOther: true, Options: options("Mit Fleisch", "Vegetarisch")},
		},
	}}
}

func youthTrip() demoSurvey {
	return demoSurvey{responsible: zuarbeit, viewers: []string{admin}, input: surveys.Input{
		Name: "Ausflug der Jugend", Description: "Ziel: Wir wählen Ziel und Termin so, dass möglichst viele Kinder mitkommen können.",
		Department: access.DepartmentYouth, TargetGroups: groups(members.ActiveYouth),
		Items: []surveys.Item{
			{ID: uuid.New(), Type: surveys.Choice, Title: "Wohin soll es gehen?", Required: true, AllowOther: true, Options: options("Kletterwald", "Freibad", "Tierpark")},
			{ID: uuid.New(), Type: surveys.Date, Title: "Welcher Tag passt am besten?"},
			{ID: uuid.New(), Type: surveys.Text, Title: "Gibt es Allergien oder Unverträglichkeiten?", Format: surveys.LongText},
		},
	}}
}

// readiness is mandatory. One answer comes from an unknown address and one person answers twice.
func readiness() demoSurvey {
	ready := surveys.Item{ID: uuid.New(), Type: surveys.Choice, Title: "Bist du in der Rückrunde einsatzbereit?", Required: true, Options: options("Ja, regelmäßig", "Nur als Ersatz", "Nein")}
	days := surveys.Item{ID: uuid.New(), Type: surveys.Choice, Title: "An welchen Tagen kannst du?", Multiple: true, Options: options("Freitag", "Samstag", "Sonntag")}
	note := surveys.Item{ID: uuid.New(), Type: surveys.Text, Title: "Was sollen wir bei der Planung beachten?", Format: surveys.LongText}
	return demoSurvey{responsible: bezirk, runsFor: 14, viewers: []string{admin}, input: surveys.Input{
		Name: "Einsatzbereitschaft Rückrunde", Description: "Ziel: Wir planen die Mannschaften der Rückrunde nach euren Rückmeldungen.",
		Department: access.DepartmentSports, Mandatory: true, TargetGroups: groups(members.ActiveYouth, members.ActiveAdult),
		Items: []surveys.Item{ready, days, note},
	}, answers: []surveys.AnswerInput{
		{Name: "Emil Erwachsen", Email: "emil.erwachsen@example.org", Values: []surveys.Value{chosen(ready, 0), chosen(days, 0, 1)}},
		{Name: "Katrin Bergmann", Email: "katrin.bergmann@example.org", Values: []surveys.Value{chosen(ready, 1), chosen(days, 1), text(note, "Im Februar bin ich zwei Wochen im Urlaub.")}},
		{Name: "Mehmet Demo", Email: "mehmet.demo@example.org", Values: []surveys.Value{chosen(ready, 0), chosen(days, 0, 1, 2)}},
		{Name: "Lena Ahorn", Email: "petra.ahorn@example.org", Values: []surveys.Value{chosen(ready, 0), chosen(days, 1)}},
		{Name: "Sofia Fiktiv", Email: "sofia.fiktiv@example.org", Values: []surveys.Value{chosen(ready, 2)}},
		{Name: "Vera Vorlage", Email: "vera.privat@example.org", Values: []surveys.Value{chosen(ready, 0), chosen(days, 2)}},
		{Name: "Emil Erwachsen", Email: "emil.erwachsen@example.org", Values: []surveys.Value{chosen(ready, 1)}},
	}}
}

func training() demoSurvey {
	stars := surveys.Item{ID: uuid.New(), Type: surveys.Rating, Title: "Wie gefällt dir das Training?", Required: true, Levels: 5}
	statements := surveys.Item{
		ID: uuid.New(), Type: surveys.Likert, Title: "Wie sehr stimmst du zu?", Options: options("Stimme zu", "Teils, teils", "Stimme nicht zu"),
		Statements: []surveys.Statement{{ID: uuid.New(), Label: "Die Zeiten passen mir."}, {ID: uuid.New(), Label: "Die Halle ist gut ausgestattet."}},
	}
	recommend := surveys.Item{ID: uuid.New(), Type: surveys.NPS, Title: "Würdest du unseren Verein weiterempfehlen?"}
	wish := surveys.Item{ID: uuid.New(), Type: surveys.Text, Title: "Was wünschst du dir?", Format: surveys.LongText}
	answer := func(rating, times, hall, nps int, wishes string) surveys.AnswerInput {
		values := []surveys.Value{number(stars, float64(rating)), {QuestionID: statements.ID, Statements: []surveys.StatementValue{
			{StatementID: statements.Statements[0].ID, OptionID: statements.Options[times].ID},
			{StatementID: statements.Statements[1].ID, OptionID: statements.Options[hall].ID},
		}}, number(recommend, float64(nps))}
		if wishes != "" {
			values = append(values, text(wish, wishes))
		}
		return surveys.AnswerInput{Values: values}
	}
	return demoSurvey{responsible: zuarbeit, runsFor: 21, input: surveys.Input{
		Name: "Zufriedenheit mit dem Training", Description: "Ziel: Wir verbessern Zeiten und Ausstattung. Die Antworten sind anonym, das Ergebnis stellen wir in der Jugendsitzung vor.",
		Department: access.DepartmentYouth, Anonymous: true, TargetGroups: groups(members.ActiveYouth, members.HobbyPlayer),
		Items: []surveys.Item{stars, statements, recommend, wish},
	}, answers: []surveys.AnswerInput{
		answer(5, 0, 0, 10, "Mehr Turniere"), answer(4, 0, 1, 9, ""), answer(3, 2, 1, 7, "Ein späterer Beginn am Freitag"), answer(4, 1, 2, 8, "Neue Bälle"), answer(2, 2, 2, 4, ""),
	}}
}

// generalMeeting has no answers yet.
func generalMeeting() demoSurvey {
	return demoSurvey{responsible: admin, runsFor: 10, viewers: []string{zuarbeit, bezirk}, input: surveys.Input{
		Name: "Termin der Mitgliederversammlung", Description: "Ziel: Wir laden zu dem Termin ein, der den meisten passt.",
		Department: access.DepartmentBoard, TargetGroups: groups(members.HobbyPlayer, members.ActiveAdult, members.Passive),
		Items: []surveys.Item{
			{ID: uuid.New(), Type: surveys.Ranking, Title: "Bringe die Termine in deine Reihenfolge.", Required: true, Options: options("Freitagabend", "Samstagnachmittag", "Sonntagvormittag")},
		},
	}}
}
