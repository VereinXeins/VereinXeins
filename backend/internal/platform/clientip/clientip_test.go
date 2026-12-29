package clientip_test

import (
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/clientip"
)

func TestLimitKey(t *testing.T) {
	tests := map[string]string{
		"203.0.113.7":          "203.0.113.7",
		"::ffff:203.0.113.7":   "::ffff:203.0.113.7",
		"2001:db8:1:2:3:4:5:6": "2001:db8:1:2::/64",
		"2001:db8:1:2::9":      "2001:db8:1:2::/64",
		"":                     "",
	}
	for ip, want := range tests {
		if got := clientip.LimitKey(ip); got != want {
			t.Errorf("LimitKey(%q) = %q, want %q", ip, got, want)
		}
	}
}
