package mail

import (
	"bytes"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestPasswordsBelongToOneTenantAndKey(t *testing.T) {
	b, err := newBox(strings.Repeat("k", 48))
	if err != nil {
		t.Fatal(err)
	}
	other, err := newBox(strings.Repeat("x", 48))
	if err != nil {
		t.Fatal(err)
	}
	tenant := uuid.New()
	sealed := b.seal(forMailbox, tenant, "geheim")
	if bytes.Contains(sealed, []byte("geheim")) || bytes.Equal(sealed, b.seal(forMailbox, tenant, "geheim")) {
		t.Error("password is readable or encrypted the same way twice")
	}
	if got, err := b.open(forMailbox, tenant, sealed); err != nil || got != "geheim" {
		t.Errorf("got %q, %v", got, err)
	}
	if _, err := b.open(forMailbox, uuid.New(), sealed); err == nil {
		t.Error("readable for another tenant")
	}
	if _, err := other.open(forMailbox, tenant, sealed); err == nil {
		t.Error("readable with another key")
	}
	if _, err := b.open(forLogin, tenant, sealed); err == nil {
		t.Error("readable for another purpose")
	}
	if _, err := newBox("kurz"); err == nil {
		t.Error("a short key was accepted")
	}
}
