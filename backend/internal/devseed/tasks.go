package devseed

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/appfunctions/tasks"
)

type demoTask struct {
	title, description string
	office             office
	creator            string
	responsible        string
	deputy             string
	// dueIn is the number of days from today, negative for overdue tasks. Nil means no due date.
	dueIn    *int
	priority tasks.Priority
	steps    []string
	// stepsDone counts from the first step.
	stepsDone int
	// helper gets the last step, due in helperDueIn days.
	helper      string
	helperDueIn int
	labels      []string
	status      tasks.StatusInput
	comments    []demoComment
}

type demoComment struct{ author, text string }

func days(n int) *int { return &n }

var demoLabels = []string{"Heimspiel", "Finanzen", "Jugend"}

var demoTasks = []demoTask{
	{
		title: "Hallenzeiten für das neue Jahr bestätigen", description: "Die Gemeinde braucht unsere Rückmeldung, sonst werden die Zeiten neu vergeben.",
		office: office{"Vorstand", "Vorsitz"}, creator: admin, responsible: admin, dueIn: days(-3), priority: "very_important",
		status: tasks.StatusInput{Status: tasks.Open},
	},
	{
		title: "Einladung zur Mitgliederversammlung vorbereiten", description: "Mit Tagesordnung und den Anträgen, die bis dahin eingegangen sind.",
		office: office{"Vorstand", "Schriftführung"}, creator: admin, responsible: admin, dueIn: days(15), priority: "important",
		steps: []string{"Umfrage zum Termin starten", "Tagesordnung schreiben", "Raum reservieren", "Einladung drucken"}, stepsDone: 1,
		status:   tasks.StatusInput{Status: tasks.InProgress},
		comments: []demoComment{{admin, "Der Termin hängt noch von der Umfrage ab."}},
	},
	{
		title: "Zuschuss für neue Trikots beantragen", office: office{"Vorstand", "Kasse"}, creator: admin, responsible: admin, dueIn: days(20), priority: "normal", labels: []string{"Finanzen", "Jugend"},
		status: tasks.StatusInput{Status: tasks.Waiting, WaitingFor: "Sportgeschäft", WaitingWhat: "Angebot für 20 Trikots"},
	},
	{
		title: "Kassenbericht an die Prüfer geben", office: office{"Vorstand", "Kasse"}, creator: admin, responsible: admin, dueIn: days(-10), priority: "important", labels: []string{"Finanzen"},
		steps: []string{"Belege sortieren", "Bericht ausdrucken"}, stepsDone: 2, status: tasks.StatusInput{Status: tasks.Done},
	},
	{
		title: "Betreuung für das Jugendturnier finden", description: "Wir brauchen vier Erwachsene, zwei davon mit Auto.",
		office: office{"Jugend", "Jugendleitung"}, creator: admin, responsible: zuarbeit, deputy: admin, dueIn: days(0), priority: "very_important", labels: []string{"Jugend"},
		steps: []string{"Eltern fragen", "Fahrten aufteilen"}, stepsDone: 1, status: tasks.StatusInput{Status: tasks.InProgress},
		comments: []demoComment{{zuarbeit, "Zwei Zusagen habe ich schon."}, {admin, "Ich kann am Samstag fahren."}},
	},
	{
		title: "Turnmatten prüfen", office: office{"Turnen", "Übungsleitung"}, creator: zuarbeit, dueIn: days(12), priority: "normal",
		status: tasks.StatusInput{Status: tasks.Open},
	},
	{
		title: "Spielplan der Rückrunde aushängen", office: office{"Tischtennis", "Abteilungsleitung"}, creator: bezirk, dueIn: days(2), priority: "important", labels: []string{"Heimspiel"},
		status: tasks.StatusInput{Status: tasks.Open},
	},
	{
		title: "Neue Netze für die Tischtennisplatten besorgen", description: "Zwei Netze sind gerissen. Wer kann das übernehmen?",
		office: office{"Tischtennis", "Gerätewart"}, creator: bezirk, priority: "normal", status: tasks.StatusInput{Status: tasks.Open},
	},
	{
		title: "Ballschrank für die Tischtennishalle", description: "Ein abschließbarer Schrank, damit die Bälle nicht mehr verschwinden.",
		office: office{"Tischtennis", "Gerätewart"}, creator: bezirk, priority: "normal", status: tasks.StatusInput{Status: tasks.Idea},
	},
	{
		title: "Zeltlager der Jugend vorbereiten", office: office{"Jugend", "Jugendleitung"}, creator: admin, responsible: admin, dueIn: days(30), priority: "normal",
		steps: []string{"Zeltplatz buchen", "Elternbrief schreiben"}, stepsDone: 1, helper: zuarbeit, helperDueIn: 3, labels: []string{"Jugend"},
		status: tasks.StatusInput{Status: tasks.InProgress},
	},
	{
		title: "Sommerfest planen", office: office{"Festausschuss", "Leitung"}, creator: bezirk, responsible: bezirk, deputy: admin, dueIn: days(40), priority: "normal",
		steps: []string{"Platz anfragen", "Helfer suchen", "Getränke bestellen", "Einladung verteilen"}, stepsDone: 2,
		status: tasks.StatusInput{Status: tasks.InProgress},
	},
	{
		title: "Flohmarkt im Vereinsheim", office: office{"Festausschuss", "Leitung"}, creator: bezirk, responsible: bezirk, priority: "normal",
		status:   tasks.StatusInput{Status: tasks.Discarded},
		comments: []demoComment{{bezirk, "Das Vereinsheim ist an dem Wochenende belegt."}},
	},
}

func (s *seeder) createTasks(ctx context.Context) error {
	if err := s.switchOn(ctx, tasks.Manifest); err != nil {
		return err
	}
	svc := tasks.NewService(s.pool)
	labelIDs := map[string]uuid.UUID{}
	for _, name := range demoLabels {
		label, err := svc.CreateLabel(ctx, s.principals[admin], name)
		if err != nil {
			return fmt.Errorf("label %q: %w", name, err)
		}
		labelIDs[name] = label.ID
	}
	for _, d := range demoTasks {
		if err := s.createTask(ctx, svc, labelIDs, d); err != nil {
			return fmt.Errorf("%q: %w", d.title, err)
		}
	}
	return nil
}

func (s *seeder) createTask(ctx context.Context, svc *tasks.Service, labelIDs map[string]uuid.UUID, d demoTask) error {
	creator := s.principals[d.creator]
	officeID, ok := s.officeIDs[d.office]
	if !ok {
		return fmt.Errorf("unknown office %+v", d.office)
	}
	in := tasks.Input{
		Title: d.title, Description: d.description, AreaID: s.areaIDs[d.office.area], OfficeID: &officeID,
		ResponsibleID: s.idOf(d.responsible), DeputyID: s.idOf(d.deputy), Priority: d.priority,
	}
	if d.dueIn != nil {
		due := s.today.AddDate(0, 0, *d.dueIn)
		in.DueDate = &due
	}
	for _, name := range d.labels {
		id, ok := labelIDs[name]
		if !ok {
			return fmt.Errorf("unknown label %q", name)
		}
		in.LabelIDs = append(in.LabelIDs, id)
	}
	task, err := svc.Create(ctx, creator, in)
	if err != nil {
		return err
	}
	for i, title := range d.steps {
		step := tasks.StepInput{Title: title}
		if d.helper != "" && i == len(d.steps)-1 {
			due := s.today.AddDate(0, 0, d.helperDueIn)
			step.Assignment = &tasks.Assignment{ResponsibleID: s.idOf(d.helper), DueDate: &due}
		}
		if task, err = svc.AddStep(ctx, creator, task.ID, task.Version, step); err != nil {
			return fmt.Errorf("add step: %w", err)
		}
	}
	for _, step := range task.Steps[:d.stepsDone] {
		if task, err = svc.UpdateStep(ctx, creator, task.ID, step.ID, task.Version, tasks.StepInput{Title: step.Title, Done: true}); err != nil {
			return fmt.Errorf("finish step: %w", err)
		}
	}
	if task, err = svc.SetStatus(ctx, creator, task.ID, task.Version, d.status); err != nil {
		return fmt.Errorf("set status: %w", err)
	}
	for _, c := range d.comments {
		if _, err := svc.AddComment(ctx, s.principals[c.author], task.ID, c.text); err != nil {
			return fmt.Errorf("add comment: %w", err)
		}
	}
	return nil
}
