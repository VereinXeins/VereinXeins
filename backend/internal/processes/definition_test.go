package processes_test

import (
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes/sample"
)

func validDefinition() processes.Definition {
	return processes.Definition{
		Key: "party", Name: "Fest", Version: 1, Owner: access.DepartmentEvents, StartedBy: []access.Department{access.DepartmentEvents},
		Steps: []processes.Step{
			{Key: "plan", Title: "Planen", Light: processes.Red, Department: access.DepartmentEvents},
			{Key: "check", Title: "Prüfen", Light: processes.Yellow, After: []string{"plan"}, Checks: "plan"},
		},
	}
}

func TestInvalidDefinitionsAreFound(t *testing.T) {
	if err := validDefinition().Validate(); err != nil {
		t.Fatalf("valid definition: %v", err)
	}
	for name, breakIt := range map[string]func(d *processes.Definition){
		"no key":                  func(d *processes.Definition) { d.Key = "" },
		"no name":                 func(d *processes.Definition) { d.Name = "" },
		"no version":              func(d *processes.Definition) { d.Version = 0 },
		"unknown owner":           func(d *processes.Definition) { d.Owner = "kitchen" },
		"nobody may start":        func(d *processes.Definition) { d.StartedBy = nil },
		"unknown starter":         func(d *processes.Definition) { d.StartedBy = []access.Department{"kitchen"} },
		"no steps":                func(d *processes.Definition) { d.Steps = nil },
		"step without key":        func(d *processes.Definition) { d.Steps[1].Key = "" },
		"step without title":      func(d *processes.Definition) { d.Steps[0].Title = "" },
		"step key twice":          func(d *processes.Definition) { d.Steps[1] = d.Steps[0] },
		"unknown step department": func(d *processes.Definition) { d.Steps[0].Department = "kitchen" },
		"unknown light":           func(d *processes.Definition) { d.Steps[0].Light = "blue" },
		"after unknown step":      func(d *processes.Definition) { d.Steps[1].After = []string{"plan", "x"} },
		"after itself":            func(d *processes.Definition) { d.Steps[1].After = []string{"plan", "check"} },
		"after later step":        func(d *processes.Definition) { d.Steps[0].After = []string{"check"} },
		"checks without waiting":  func(d *processes.Definition) { d.Steps[1].After = nil },
		"checks a skippable step": func(d *processes.Definition) { d.Steps[0].Condition = "Nur manchmal" },
		"skippable check":         func(d *processes.Definition) { d.Steps[1].Condition = "Nur manchmal" },
		"checks their own step":   func(d *processes.Definition) { d.Steps[0].Department = "" },
	} {
		t.Run(name, func(t *testing.T) {
			d := validDefinition()
			breakIt(&d)
			if d.Validate() == nil {
				t.Error("no error")
			}
		})
	}
}

func TestSampleIsValid(t *testing.T) {
	if err := sample.Definition.Validate(); err != nil {
		t.Error(err)
	}
}
