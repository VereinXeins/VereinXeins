package surveys

import (
	"time"
	_ "time/tzdata" // The production image has no time zone database.

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
)

// minMandatoryDays leaves room for reminders on days 3 and 6 and the list of missing answers a day before the deadline.
const minMandatoryDays = 8

var berlin = func() *time.Location {
	loc, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		panic(err)
	}
	return loc
}()

// calendarDay returns the day in Germany as midnight UTC, like dates from the database and the API.
func calendarDay(t time.Time) time.Time {
	y, m, d := t.In(berlin).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func checkDeadline(mandatory bool, now, deadline time.Time) error {
	today := calendarDay(now)
	if deadline.Before(today) {
		return apperr.Invalid("Die Frist darf nicht in der Vergangenheit liegen.")
	}
	if mandatory && deadline.Before(today.AddDate(0, 0, minMandatoryDays)) {
		return apperr.Invalid("Bei Teilnahmepflicht muss die Frist mindestens 8 Tage nach dem Start liegen.")
	}
	return nil
}

type Status string

const (
	Draft   Status = "draft"
	Running Status = "running"
	Closed  Status = "closed"
)

func statusAt(now time.Time, deadline *time.Time) Status {
	switch {
	case deadline == nil:
		return Draft
	case calendarDay(now).After(*deadline):
		return Closed
	default:
		return Running
	}
}
