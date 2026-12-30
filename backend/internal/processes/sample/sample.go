// Package sample has an invented process for tests and local demo data. No club ever sees it.
package sample

import (
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
)

func days(n int) *int { return &n }

var Definition = processes.Definition{
	Key: "sample", Version: 1,
	Name:        "Vereinsausflug (Beispiel)",
	Description: "Ein erfundener Prozess zum Ausprobieren: vom Ziel über die Freigabe der Kosten bis zur Abrechnung.",
	Owner:       access.DepartmentEvents,
	StartedBy:   []access.Department{access.DepartmentEvents, access.DepartmentBoard},
	Steps: []processes.Step{
		{
			Key: "plan", Title: "Ziel und Programm festlegen", Department: access.DepartmentEvents, Light: processes.Red, DueDays: days(-42),
			Instruction: "Wohin geht es, wann fahrt ihr los, und was macht ihr vor Ort?",
		},
		{
			Key: "costs", Title: "Kosten schätzen", Department: access.DepartmentEvents, Light: processes.Yellow, DueDays: days(-35), After: []string{"plan"},
			Instruction: "Fahrt, Eintritt und Verpflegung zusammenrechnen. Eine grobe Schätzung reicht.",
		},
		{
			Key: "approval", Title: "Kosten freigeben", Department: access.DepartmentBoard, Light: processes.Yellow, DueDays: days(-30), After: []string{"costs"}, Checks: "costs",
			Instruction: "Passt der Betrag zum Haushalt? Wer die Kosten geschätzt hat, kann sie nicht selbst freigeben.",
		},
		{
			Key: "bus", Title: "Bus buchen", Light: processes.Red, DueDays: days(-28), After: []string{"approval"},
			Condition: "Nur wenn ihr nicht mit eigenen Autos fahrt", Instruction: "Zwei Angebote einholen und das passende buchen.",
		},
		{
			Key: "invitation", Title: "Jugend einladen", Department: access.DepartmentYouth, Light: processes.Red, DueDays: days(-21), After: []string{"approval"},
			Instruction: "Treffpunkt, Uhrzeit und Kosten nennen. Eltern mit ansprechen.",
		},
		{
			Key: "accounting", Title: "Ausflug abrechnen", Department: access.DepartmentFinance, Light: processes.Yellow, DueDays: days(7),
			Instruction: "Belege einsammeln und die Ausgaben festhalten.",
		},
	},
}
