package processes_test

import (
	"reflect"
	"strings"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes/sample"
)

func validDefinition() processes.Definition {
	return processes.Definition{
		Key: "party", Name: "Fest", Version: 1, Owner: access.DepartmentEvents, StartedBy: []access.Department{access.DepartmentEvents},
		Inputs:   []processes.Field{{Key: "guests", Label: "Gäste", Kind: processes.Number}},
		Channels: []channels.Key{channels.Email, channels.NoticeBoard},
		Steps: []processes.Step{
			{
				Key: "plan", Title: "Planen", Module: processes.ModuleManual, Light: processes.Red, Department: access.DepartmentEvents,
				Result: []processes.Field{
					{Key: "place", Label: "Ort", Kind: processes.Choice, Options: []processes.Option{{Key: "hall", Label: "Halle"}, {Key: "yard", Label: "Hof"}}},
					{Key: "invited", Label: "Eingeladen über", Kind: processes.Channels},
				},
			},
			{Key: "check", Title: "Prüfen", Module: processes.ModuleApprove, Light: processes.Yellow, After: []string{"plan"}, Checks: "plan"},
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
		"step without module":     func(d *processes.Definition) { d.Steps[0].Module = "" },
		"unknown module":          func(d *processes.Definition) { d.Steps[0].Module = "M-99" },
		"retired module":          func(d *processes.Definition) { d.Steps[0].Module = "M-03" },
		"unknown channel":         func(d *processes.Definition) { d.Channels = append(d.Channels, "fax") },
		"channel twice":           func(d *processes.Definition) { d.Channels = append(d.Channels, channels.Email) },
		"input without key":       func(d *processes.Definition) { d.Inputs[0].Key = "" },
		"input without label":     func(d *processes.Definition) { d.Inputs[0].Label = "" },
		"input key twice":         func(d *processes.Definition) { d.Inputs = append(d.Inputs, d.Inputs[0]) },
		"unknown field kind":      func(d *processes.Definition) { d.Inputs[0].Kind = "photo" },
		"options without choice":  func(d *processes.Definition) { d.Inputs[0].Options = []processes.Option{{Key: "a", Label: "A"}} },
		"choice without options":  func(d *processes.Definition) { d.Steps[0].Result[0].Options = nil },
		"option without label":    func(d *processes.Definition) { d.Steps[0].Result[0].Options[0].Label = "" },
		"option key twice":        func(d *processes.Definition) { d.Steps[0].Result[0].Options[1].Key = "hall" },
		"result key twice":        func(d *processes.Definition) { d.Steps[0].Result[1].Key = "place" },
		"channels without any":    func(d *processes.Definition) { d.Channels = nil },
		"too many fields": func(d *processes.Definition) {
			for i := range 51 {
				d.Inputs = append(d.Inputs, processes.Field{Key: strings.Repeat("k", i+1), Label: "Feld", Kind: processes.Text})
			}
		},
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

func TestValuesAreChecked(t *testing.T) {
	fields := []processes.Field{
		{Key: "name", Label: "Name", Kind: processes.Text, Required: true},
		{Key: "count", Label: "Anzahl", Kind: processes.Number},
		{Key: "day", Label: "Tag", Kind: processes.Date},
		{Key: "ok", Label: "Einverstanden", Kind: processes.YesNo},
		{Key: "place", Label: "Ort", Kind: processes.Choice, Options: []processes.Option{{Key: "hall", Label: "Halle"}}},
		{Key: "via", Label: "Kanäle", Kind: processes.Channels},
	}
	available := []channels.Key{channels.Email, channels.WhatsApp}
	full := map[string]any{"name": " Fest ", "count": 12.5, "day": "2027-06-12", "ok": false, "place": "hall", "via": []any{"whatsapp", "email"}}
	got, err := processes.CheckValues(fields, full, available)
	want := map[string]any{"name": "Fest", "count": 12.5, "day": "2027-06-12", "ok": false, "place": "hall", "via": []any{"email", "whatsapp"}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, %v, want %v", got, err, want)
	}
	if got, err := processes.CheckValues(fields, map[string]any{"name": "Fest", "count": nil, "via": []any{}, "day": ""}, available); err != nil || !reflect.DeepEqual(got, map[string]any{"name": "Fest"}) {
		t.Errorf("empty values are not left out: %v, %v", got, err)
	}
	longest := strings.Repeat("ä", 2000)
	if got, err := processes.CheckValues(fields, map[string]any{"name": longest, "count": 0.1234567}, available); err != nil || got["name"] != longest || got["count"] != 0.123457 {
		t.Errorf("got %v, %v", got["count"], err)
	}
	// Whatever order the channels are offered in, they are stored in the order of the club's list.
	if got, _ := processes.CheckValues(fields, full, []channels.Key{channels.WhatsApp, channels.Email}); !reflect.DeepEqual(got["via"], []any{"email", "whatsapp"}) {
		t.Errorf("channels are stored as %v", got["via"])
	}
	for name, values := range map[string]map[string]any{
		"required is missing": {},
		"required is blank":   {"name": "   "},
		"unknown key":         {"name": "Fest", "other": 1.0},
		"text is a number":    {"name": 5.0},
		"text is too long":    {"name": strings.Repeat("ä", 2001)},
		"text has a NUL":      {"name": "Fe\x00st"},
		"number is too large": {"name": "Fest", "count": 1e9 + 1},
		"number is too small": {"name": "Fest", "count": -1e9 - 1},
		"number is a text":    {"name": "Fest", "count": "12"},
		"date is no day":      {"name": "Fest", "day": "12.06.2027"},
		"yes_no is a text":    {"name": "Fest", "ok": "ja"},
		"unknown option":      {"name": "Fest", "place": "yard"},
		"channels is a text":  {"name": "Fest", "via": "email"},
		"channel is not used": {"name": "Fest", "via": []any{"signal"}},
		"channel twice":       {"name": "Fest", "via": []any{"email", "email"}},
	} {
		t.Run(name, func(t *testing.T) {
			if got, err := processes.CheckValues(fields, values, available); err == nil {
				t.Errorf("no error, got %v", got)
			}
		})
	}
}

func TestModulesHaveTheNamesOfTheCatalogue(t *testing.T) {
	for key, want := range map[processes.Module]string{processes.ModuleApprove: "Prüfen & freigeben", processes.ModuleManual: "Manuelle Tätigkeit", "M-24": "Nachhaken"} {
		if got := key.Name(); got != want {
			t.Errorf("%s is %q, want %q", key, got, want)
		}
	}
}
