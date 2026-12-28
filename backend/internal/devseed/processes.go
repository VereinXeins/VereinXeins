package devseed

import (
	"context"
	"fmt"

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
		run, err := svc.Start(ctx, p, processes.StartInput{Process: d.Key, Title: "Sommerausflug an den See", EventDate: s.today.AddDate(0, 0, 40)})
		if err != nil {
			return fmt.Errorf("start %q: %w", d.Key, err)
		}
		for next := run.NextStep(); next != nil && next.CanAct && !next.ChecksOwnWork; next = run.NextStep() {
			if run, err = svc.Act(ctx, p, run.ID, next.ID, run.Version, processes.Complete); err != nil {
				return fmt.Errorf("finish step %q: %w", next.Key, err)
			}
		}
	}
	return nil
}
