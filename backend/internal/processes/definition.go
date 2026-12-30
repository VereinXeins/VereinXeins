// Package processes runs processes that are described in code: who does which step until when.
// It sits on top of core and app functions, see docs/adr/0017-prozessschicht.md.
package processes

import (
	"errors"
	"fmt"
	"slices"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
)

// Light says how much of a step the app can take over one day.
type Light string

const (
	Red    Light = "red"
	Yellow Light = "yellow"
	Green  Light = "green"
)

// Definition describes a process. Starting it copies the steps, so later changes only affect new runs.
type Definition struct {
	Key, Name, Description string
	Version                int32
	Owner                  access.Department
	StartedBy              []access.Department
	// Inputs are asked when a run starts. The responsible person can correct them while it is running.
	Inputs []Field
	// Channels are the ways in which the process reaches people. A run only offers those the club uses.
	Channels []channels.Key
	Steps    []Step
}

type Step struct {
	Key, Title, Instruction string
	// Module is the process module the step uses, so a step means the same in every process.
	Module Module
	// Department is empty if the step belongs to the person responsible for the run.
	Department access.Department
	Light      Light
	// DueDays counts from the event date, negative for days before it. Nil means no due date.
	DueDays *int
	// Condition says when the step is needed. Only steps with a condition can be skipped.
	Condition string
	// After has the keys of earlier steps that must be closed first.
	After []string
	// Checks is the key of the step that somebody else must have done.
	Checks string
	// Result is asked when the step is completed.
	Result []Field
}

func (d Definition) Validate() error {
	if d.Key == "" || d.Name == "" || d.Version < 1 {
		return errors.New("key, name and version are required")
	}
	if !d.Owner.IsStandard() {
		return fmt.Errorf("unknown owner %q", d.Owner)
	}
	if len(d.StartedBy) == 0 || slices.ContainsFunc(d.StartedBy, func(s access.Department) bool { return !s.IsStandard() }) {
		return errors.New("startedBy needs known departments")
	}
	for i, c := range d.Channels {
		if !c.Known() || slices.Contains(d.Channels[:i], c) {
			return fmt.Errorf("channel %q is unknown or named twice", c)
		}
	}
	if err := validateFields(d.Inputs, d.Channels); err != nil {
		return fmt.Errorf("inputs: %w", err)
	}
	if len(d.Steps) == 0 {
		return errors.New("steps are required")
	}
	earlier := map[string]Step{}
	for _, s := range d.Steps {
		if err := s.validate(earlier, d.Channels); err != nil {
			return fmt.Errorf("step %q: %w", s.Key, err)
		}
		earlier[s.Key] = s
	}
	return nil
}

func (s Step) validate(earlier map[string]Step, foreseen []channels.Key) error {
	if s.Key == "" || s.Title == "" {
		return errors.New("key and title are required")
	}
	if !s.Module.known() {
		return fmt.Errorf("unknown module %q", s.Module)
	}
	if err := validateFields(s.Result, foreseen); err != nil {
		return fmt.Errorf("result: %w", err)
	}
	if _, taken := earlier[s.Key]; taken {
		return errors.New("key is used twice")
	}
	if s.Department != "" && !s.Department.IsStandard() {
		return fmt.Errorf("unknown department %q", s.Department)
	}
	if !slices.Contains([]Light{Red, Yellow, Green}, s.Light) {
		return fmt.Errorf("unknown light %q", s.Light)
	}
	for _, key := range s.After {
		if _, ok := earlier[key]; !ok {
			return fmt.Errorf("%q is not an earlier step", key)
		}
	}
	if s.Checks == "" {
		return nil
	}
	if !slices.Contains(s.After, s.Checks) {
		return errors.New("a checked step must be in After")
	}
	if earlier[s.Checks].Condition != "" {
		return errors.New("a checked step must not be skippable")
	}
	if s.Condition != "" {
		return errors.New("a checking step must not be skippable")
	}
	if s.Department == "" && earlier[s.Checks].Department == "" {
		return errors.New("the responsible person cannot check their own step")
	}
	return nil
}
