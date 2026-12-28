package surveys

import (
	"testing"
	"time"
)

func at(t *testing.T, s string) time.Time {
	t.Helper()
	v, err := time.Parse(time.RFC3339, s)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func TestDeadlineCountsCalendarDaysInGermany(t *testing.T) {
	for name, tc := range map[string]struct {
		mandatory     bool
		now, deadline string
		ok            bool
	}{
		"mandatory after 7 days":                {true, "2026-12-01T10:00:00Z", "2026-12-08T00:00:00Z", false},
		"mandatory after 8 days":                {true, "2026-12-01T10:00:00Z", "2026-12-09T00:00:00Z", true},
		"next day has begun in Germany":         {true, "2026-12-01T23:30:00Z", "2026-12-09T00:00:00Z", false},
		"mandatory across start of summer time": {true, "2027-03-26T22:30:00Z", "2027-04-03T00:00:00Z", true},
		"optional until today":                  {false, "2026-12-01T10:00:00Z", "2026-12-01T00:00:00Z", true},
		"optional until yesterday":              {false, "2026-12-01T10:00:00Z", "2026-11-30T00:00:00Z", false},
	} {
		if err := checkDeadline(tc.mandatory, at(t, tc.now), at(t, tc.deadline)); (err == nil) != tc.ok {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestSurveyClosesAtMidnightInGermany(t *testing.T) {
	deadline := at(t, "2027-03-28T00:00:00Z")
	for now, want := range map[string]Status{
		"2027-03-28T21:59:59Z": Running,
		"2027-03-28T22:00:00Z": Closed,
	} {
		if got := statusAt(at(t, now), &deadline); got != want {
			t.Errorf("%s: %s, want %s", now, got, want)
		}
	}
	if got := statusAt(time.Now(), nil); got != Draft {
		t.Errorf("without a deadline: %s", got)
	}
}

// The survey runs from 1 to 15 March.
func TestRemindersAndMissingListFollowTheCalendar(t *testing.T) {
	started, deadline := at(t, "2027-03-01T22:30:00Z"), at(t, "2027-03-15T00:00:00Z")
	day := func(d string) time.Time { return at(t, "2027-03-"+d+"T10:00:00Z") }
	for name, tc := range map[string]struct {
		now  time.Time
		sent []time.Time
		want int
	}{
		"day before the first":            {day("03"), nil, 0},
		"first":                           {day("04"), nil, 1},
		"first at midnight in Germany":    {at(t, "2027-03-03T23:00:00Z"), nil, 1},
		"first is still open":             {day("08"), nil, 1},
		"day before the second":           {day("06"), []time.Time{day("04")}, 0},
		"second":                          {day("07"), []time.Time{day("04")}, 2},
		"second not on the day of a late": {day("08"), []time.Time{day("08")}, 0},
		"second after a late first":       {day("09"), []time.Time{day("08")}, 2},
		"never a third":                   {day("14"), []time.Time{day("04"), day("07")}, 0},
	} {
		if got := dueReminder(started, tc.sent, tc.now); got != tc.want {
			t.Errorf("%s: %d, want %d", name, got, tc.want)
		}
	}
	for d, want := range map[string]bool{"13": false, "14": true, "20": true} {
		if got := missingListed(true, deadline, day(d)); got != want {
			t.Errorf("list on %s March: %v", d, got)
		}
		if missingListed(false, deadline, day(d)) {
			t.Errorf("list of an optional survey on %s March", d)
		}
	}
}

func TestNextReminderFitsBeforeTheDeadline(t *testing.T) {
	started, deadline := at(t, "2027-03-01T22:30:00Z"), at(t, "2027-03-15T00:00:00Z")
	day := func(d string) time.Time { return at(t, "2027-03-"+d+"T10:00:00Z") }
	for name, tc := range map[string]struct {
		now      time.Time
		sent     []time.Time
		deadline time.Time
		want     string
	}{
		"first":                    {day("02"), nil, deadline, "2027-03-04"},
		"first is late":            {day("06"), nil, deadline, "2027-03-06"},
		"too late for today":       {at(t, "2027-03-06T19:30:00Z"), nil, deadline, "2027-03-07"},
		"second":                   {day("04"), []time.Time{day("04")}, deadline, "2027-03-07"},
		"second after a late one":  {day("09"), []time.Time{day("09")}, deadline, "2027-03-10"},
		"never a third":            {day("08"), []time.Time{day("04"), day("07")}, deadline, ""},
		"on the last day":          {day("02"), nil, at(t, "2027-03-04T00:00:00Z"), "2027-03-04"},
		"not after a short survey": {day("02"), nil, at(t, "2027-03-03T00:00:00Z"), ""},
	} {
		got := ""
		if d := nextReminder(started, tc.sent, tc.deadline, tc.now); d != nil {
			got = d.Format(time.DateOnly)
		}
		if got != tc.want {
			t.Errorf("%s: %q, want %q", name, got, tc.want)
		}
	}
}

func TestRemindersGoOutDuringTheDay(t *testing.T) {
	for now, want := range map[string]bool{
		"2027-01-10T06:59:00Z": false, "2027-01-10T07:00:00Z": true, "2027-07-10T06:00:00Z": true, "2027-01-10T18:59:00Z": true, "2027-01-10T19:00:00Z": false,
	} {
		if got := remindingHours(at(t, now)); got != want {
			t.Errorf("%s: %v", now, got)
		}
	}
}
