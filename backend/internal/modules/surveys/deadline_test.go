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
