package processes

// Module is a process module (Prozessmodul) from the team's catalogue. The numbers are never given to another module.
type Module string

const (
	ModuleDeadline     Module = "M-01"
	ModuleRemind       Module = "M-02"
	ModuleCalendar     Module = "M-04"
	ModuleSignUp       Module = "M-05"
	ModuleAssign       Module = "M-06"
	ModuleSurvey       Module = "M-07"
	ModuleList         Module = "M-08"
	ModuleImport       Module = "M-09"
	ModuleStock        Module = "M-10"
	ModuleChecklist    Module = "M-11"
	ModuleApprove      Module = "M-12"
	ModuleReadDocument Module = "M-13"
	ModuleFile         Module = "M-14"
	ModuleReport       Module = "M-15"
	ModuleText         Module = "M-16"
	ModuleDistribute   Module = "M-17"
	ModulePublish      Module = "M-18"
	ModuleCalculate    Module = "M-19"
	ModulePayment      Module = "M-20"
	ModuleDecide       Module = "M-21"
	ModuleAnswer       Module = "M-22"
	ModuleManual       Module = "M-23"
	ModuleFollowUp     Module = "M-24"
)

var moduleNames = map[Module]string{
	ModuleDeadline: "Frist berechnen", ModuleRemind: "Erinnern", ModuleCalendar: "Kalendereintrag",
	ModuleSignUp: "Anmeldung per Link", ModuleAssign: "Einteilung nach Regeln", ModuleSurvey: "Umfrage",
	ModuleList: "Liste pflegen", ModuleImport: "Daten von außen lesen", ModuleStock: "Bestand prüfen & Bestellung vorbereiten",
	ModuleChecklist: "Checkliste abarbeiten", ModuleApprove: "Prüfen & freigeben", ModuleReadDocument: "Dokument auslesen",
	ModuleFile: "Ablegen", ModuleReport: "Protokoll/Bericht erstellen", ModuleText: "Text vorbereiten",
	ModuleDistribute: "Verteilen", ModulePublish: "Veröffentlichen", ModuleCalculate: "Berechnen",
	ModulePayment: "Zahlung vorbereiten", ModuleDecide: "Abstimmen & beschließen", ModuleAnswer: "Auskunft geben",
	ModuleManual: "Manuelle Tätigkeit", ModuleFollowUp: "Nachhaken",
}

func (m Module) known() bool { return moduleNames[m] != "" }

// Name falls back to the number, so a run still shows a module the catalogue no longer has.
func (m Module) Name() string {
	if name := moduleNames[m]; name != "" {
		return name
	}
	return string(m)
}
