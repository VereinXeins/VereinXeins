package mail

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestMicrosoftIsReachedAtItsOwnAddresses(t *testing.T) {
	m := newMicrosoft(MicrosoftOptions{ClientID: "app", ClientSecret: "geheim", PublicURL: "https://app.example"})
	login, err := url.Parse(m.loginURL("state", "challenge"))
	if err != nil {
		t.Fatal(err)
	}
	if login.Host != "login.microsoftonline.com" || login.Query().Get("redirect_uri") != "https://app.example/postfach/microsoft" || strings.Contains(login.String(), "geheim") {
		t.Errorf("wrong login: %s", login)
	}
	if m.token != "https://login.microsoftonline.com/organizations/oauth2/v2.0/token" || m.graph != "https://graph.microsoft.com/v1.0/me" {
		t.Errorf("wrong addresses: %s, %s", m.token, m.graph)
	}
	for _, o := range []MicrosoftOptions{{}, {ClientID: "app", PublicURL: "https://app.example"}, {ClientID: "app", ClientSecret: "geheim"}} {
		if newMicrosoft(o) != nil {
			t.Errorf("%+v is not enough", o)
		}
	}
}

func TestMicrosoftFailuresAreToldApartWithoutPersonalData(t *testing.T) {
	for name, tt := range map[string]struct {
		status      int
		body        string
		login, send error
	}{
		"access taken away":  {400, `{"error":"invalid_grant","error_description":"mia@example.org"}`, errLoginLost, errRefused},
		"consent is missing": {400, `{"error":"consent_required"}`, errLoginLost, errRefused},
		"secret has expired": {401, `{"error":"invalid_client","error_description":"AADSTS7000222"}`, errSetup, errRefused},
		"too many requests":  {429, `{"error":{"code":"TooManyRequests","message":"mia@example.org"}}`, errUnreachable, errUnreachable},
		"outage":             {503, `<html>`, errUnreachable, errUnreachable},
		"no permission":      {403, `{"error":{"code":"ErrorAccessDenied","message":"mia@example.org"}}`, errUnreachable, errRefused},
	} {
		t.Run(name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tt.status)
				_, _ = w.Write([]byte(tt.body))
			}))
			defer srv.Close()
			m := newMicrosoft(MicrosoftOptions{ClientID: "app", ClientSecret: "geheim", PublicURL: "https://app.example", Sandbox: srv.URL})
			_, loginErr := m.renew(context.Background(), "refresh")
			sendErr := m.send(context.Background(), "access", account{senderAddress: "info@verein.example", senderName: "TTV"}, message{to: "mia@example.org"})
			if !errors.Is(loginErr, tt.login) || !errors.Is(sendErr, tt.send) {
				t.Errorf("got %v and %v", loginErr, sendErr)
			}
			if text := loginErr.Error() + sendErr.Error(); strings.Contains(text, "example.org") || strings.Contains(text, "geheim") {
				t.Errorf("the error contains personal data or secrets: %s", text)
			}
		})
	}
}
