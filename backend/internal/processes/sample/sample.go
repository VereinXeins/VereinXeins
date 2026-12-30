// Package sample has an invented process for tests and local demo data. No club ever sees it.
package sample

import (
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
)

func days(n int) *int { return &n }

var Definition = processes.Definition{
	Key: "sample", Version: 2,
	Name:        "Vereinsausflug (Beispiel)",
	Description: "Ein erfundener Prozess zum Ausprobieren: vom Ziel über die Freigabe der Kosten bis zur Abrechnung.",
	Owner:       access.DepartmentEvents,
	StartedBy:   []access.Department{access.DepartmentEvents, access.DepartmentBoard},
	Inputs: []processes.Field{
		{Key: "participants", Label: "Wie viele fahren ungefähr mit?", Kind: processes.Number, Required: true},
		{Key: "overnight", Label: "Mit Übernachtung?", Kind: processes.YesNo},
	},
	Channels: []channels.Key{channels.Email, channels.WhatsApp, channels.NoticeBoard},
	Steps: []processes.Step{
		{
			Module: processes.ModuleManual,
			Key:    "plan", Title: "Ziel und Programm festlegen", Department: access.DepartmentEvents, Light: processes.Red, DueDays: days(-42),
			Instruction: "Wohin geht es, wann fahrt ihr los, und was macht ihr vor Ort?",
		},
		{
			Module: processes.ModuleCalculate,
			Result: []processes.Field{{Key: "amount", Label: "Geschätzte Kosten in Euro", Kind: processes.Number, Required: true}},
			Key:    "costs", Title: "Kosten schätzen", Department: access.DepartmentEvents, Light: processes.Yellow, DueDays: days(-35), After: []string{"plan"},
			Instruction: "Fahrt, Eintritt und Verpflegung zusammenrechnen. Eine grobe Schätzung reicht.",
		},
		{
			Module: processes.ModuleApprove,
			Result: []processes.Field{
				{Key: "decision", Label: "Entscheidung", Kind: processes.Choice, Required: true, Options: []processes.Option{
					{Key: "approved", Label: "Freigegeben"}, {Key: "changed", Label: "Mit Änderungen freigegeben"},
				}},
				{Key: "note", Label: "Anmerkung", Kind: processes.Text, Help: "Zum Beispiel, was sich ändern soll."},
			},
			Key: "approval", Title: "Kosten freigeben", Department: access.DepartmentBoard, Light: processes.Yellow, DueDays: days(-30), After: []string{"costs"}, Checks: "costs",
			Instruction: "Passt der Betrag zum Haushalt? Wer die Kosten geschätzt hat, kann sie nicht selbst freigeben.",
		},
		{
			Module: processes.ModuleManual,
			Key:    "bus", Title: "Bus buchen", Light: processes.Red, DueDays: days(-28), After: []string{"approval"},
			Condition: "Nur wenn ihr nicht mit eigenen Autos fahrt", Instruction: "Zwei Angebote einholen und das passende buchen.",
		},
		{
			Module: processes.ModuleDistribute,
			Result: []processes.Field{{Key: "channels", Label: "Worüber habt ihr eingeladen?", Kind: processes.Channels, Required: true}},
			Key:    "invitation", Title: "Jugend einladen", Department: access.DepartmentYouth, Light: processes.Red, DueDays: days(-21), After: []string{"approval"},
			Instruction: "Treffpunkt, Uhrzeit und Kosten nennen. Eltern mit ansprechen.",
		},
		{
			Module: processes.ModuleManual,
			Result: []processes.Field{{Key: "settledOn", Label: "Abgerechnet am", Kind: processes.Date}},
			Key:    "accounting", Title: "Ausflug abrechnen", Department: access.DepartmentFinance, Light: processes.Yellow, DueDays: days(7),
			Instruction: "Belege einsammeln und die Ausgaben festhalten.",
		},
	},
}
