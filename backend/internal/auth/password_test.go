package auth

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestHashAndVerifyPassword(t *testing.T) {
	hash, err := HashPassword(t.Context(), "geheimes-passwort")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "$argon2id$") {
		t.Fatalf("unexpected hash format: %s", hash)
	}

	ok, err := VerifyPassword(t.Context(), hash, "geheimes-passwort")
	if err != nil || !ok {
		t.Fatalf("correct password rejected: ok=%v err=%v", ok, err)
	}
	ok, err = VerifyPassword(t.Context(), hash, "falsch")
	if err != nil || ok {
		t.Fatalf("wrong password accepted: ok=%v err=%v", ok, err)
	}
	if _, err := VerifyPassword(t.Context(), "not-a-hash", "x"); err == nil {
		t.Fatal("malformed hash should fail")
	}
}

func TestGenerateTemporaryPassword(t *testing.T) {
	a, _ := GenerateTemporaryPassword()
	b, _ := GenerateTemporaryPassword()
	if len(a) != 14 || a == b {
		t.Fatalf("weak temporary passwords: %q %q", a, b)
	}
	if strings.ContainsAny(a, "0O1lI") {
		t.Fatalf("temporary password contains look-alike characters: %q", a)
	}
}

func TestHashingIsLimited(t *testing.T) {
	for range cap(hashSlots) {
		hashSlots <- struct{}{}
	}
	defer func() {
		for range cap(hashSlots) {
			<-hashSlots
		}
	}()

	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := HashPassword(ctx, "geheimes-passwort"); !errors.Is(err, context.Canceled) {
		t.Fatalf("hashing should wait for a free slot until the request ends, got %v", err)
	}
}

func TestRateLimitIP(t *testing.T) {
	tests := map[string]string{
		"203.0.113.7":          "203.0.113.7",
		"::ffff:203.0.113.7":   "::ffff:203.0.113.7",
		"2001:db8:1:2:3:4:5:6": "2001:db8:1:2::/64",
		"2001:db8:1:2::9":      "2001:db8:1:2::/64",
		"":                     "",
	}
	for ip, want := range tests {
		if got := rateLimitIP(ip); got != want {
			t.Errorf("rateLimitIP(%q) = %q, want %q", ip, got, want)
		}
	}
}
