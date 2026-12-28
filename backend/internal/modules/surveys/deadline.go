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

const (
	reminderInterval = 3
	maxReminders     = 2
)

// dueReminder returns the number of the reminder that is due in a running survey, or 0. Reminders are due 3 and 6
// days after the start. If the first one was late, the second does not follow on the same day.
func dueReminder(startedAt time.Time, sent []time.Time, now time.Time) int {
	number := len(sent) + 1
	today := calendarDay(now)
	if number > maxReminders || today.Before(calendarDay(startedAt).AddDate(0, 0, number*reminderInterval)) {
		return 0
	}
	if len(sent) > 0 && !today.After(calendarDay(sent[len(sent)-1])) {
		return 0
	}
	return number
}

// nextReminder returns the day of the next automatic reminder, or nil if there is none before the deadline.
func nextReminder(startedAt time.Time, sent []time.Time, deadline, now time.Time) *time.Time {
	number := len(sent) + 1
	if number > maxReminders {
		return nil
	}
	day := calendarDay(startedAt).AddDate(0, 0, number*reminderInterval)
	if len(sent) > 0 {
		day = latest(day, calendarDay(sent[len(sent)-1]).AddDate(0, 0, 1))
	}
	today := calendarDay(now)
	if now.In(berlin).Hour() >= remindUntil {
		today = today.AddDate(0, 0, 1)
	}
	if day = latest(day, today); day.After(deadline) {
		return nil
	}
	return &day
}

func latest(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

const (
	remindFrom  = 8
	remindUntil = 20
)

// remindingHours keeps reminders out of the night. Normally they go out in the morning, after a breakdown also later.
func remindingHours(now time.Time) bool {
	hour := now.In(berlin).Hour()
	return hour >= remindFrom && hour < remindUntil
}

// missingListed tells whether people without an answer are listed: only if they had to answer, and
// from the day before the deadline.
func missingListed(mandatory bool, deadline, now time.Time) bool {
	return mandatory && !calendarDay(now).Before(deadline.AddDate(0, 0, -1))
}
