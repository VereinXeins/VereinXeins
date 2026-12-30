package devseed

import (
	"context"
	"fmt"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/processes"
)

// startProcesses finishes the first steps of each run, so that the next one belongs to another person.
func (s *seeder) startProcesses(ctx context.Context) error {
	if len(s.processes) == 0 {
		return nil
	}
	if err := s.switchOn(ctx, processes.Manifest); err != nil {
		return err
	}
	svc, err := processes.NewService(s.pool, s.processes...)
	if err != nil {
		return err
	}
	p := s.principals[bezirk]
	for _, d := range s.processes {
		run, err := svc.Start(ctx, p, processes.StartInput{
			Process: d.Key, Title: "Sommerausflug an den See", EventDate: s.today.AddDate(0, 0, 40), Inputs: s.demoValues(d.Inputs, nil),
		})
		if err != nil {
			return fmt.Errorf("start %q: %w", d.Key, err)
		}
		for next := run.NextStep(); next != nil && next.CanAct && !next.ChecksOwnWork; next = run.NextStep() {
			if run, err = svc.Act(ctx, p, run.ID, next.ID, run.Version, processes.Complete, s.demoValues(next.ResultFields, run.Available)); err != nil {
				return fmt.Errorf("finish step %q: %w", next.Key, err)
			}
		}
	}
	return nil
}

// demoValues answers every field, whatever the process asks.
func (s *seeder) demoValues(fields []processes.Field, available []channels.Key) map[string]any {
	out := map[string]any{}
	for _, f := range fields {
		switch f.Kind {
		case processes.Text:
			out[f.Key] = "Beispiel"
		case processes.Number:
			out[f.Key] = 40.0
		case processes.Date:
			out[f.Key] = s.today.Format("2006-01-02")
		case processes.YesNo:
			out[f.Key] = true
		case processes.Choice:
			out[f.Key] = f.Options[0].Key
		case processes.Channels:
			list := make([]any, 0, len(available))
			for _, c := range available {
				list = append(list, string(c))
			}
			out[f.Key] = list
		}
	}
	return out
}
