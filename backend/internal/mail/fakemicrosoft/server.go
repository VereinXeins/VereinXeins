// Package fakemicrosoft imitates the few parts of Microsoft 365 that the app talks to, for tests and local development.
package fakemicrosoft

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"html/template"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
)

const scopes = "offline_access https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read"

type Server struct {
	ClientID, ClientSecret, RedirectURI string
	// Deliver gets every mail that is sent.
	Deliver func(from string, mime []byte) error

	mu      sync.Mutex
	codes   map[string]grant
	refresh map[string]account
	access  map[string]account
}

type account struct{ Mail, Name string }

type grant struct {
	account
	challenge string
}

func (s *Server) Handler() http.Handler {
	s.codes, s.refresh, s.access = map[string]grant{}, map[string]account{}, map[string]account{}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /organizations/oauth2/v2.0/authorize", s.page)
	mux.HandleFunc("POST /organizations/oauth2/v2.0/authorize", s.signIn)
	mux.HandleFunc("POST /organizations/oauth2/v2.0/token", s.token)
	mux.HandleFunc("GET /v1.0/me", s.me)
	mux.HandleFunc("POST /v1.0/me/sendMail", s.sendMail)
	return mux
}

// Revoke ends all logins, like someone who takes the access away in their Microsoft account.
func (s *Server) Revoke() {
	s.mu.Lock()
	defer s.mu.Unlock()
	clear(s.refresh)
	clear(s.access)
}

var loginPage = template.Must(template.New("login").Parse(`<!doctype html>
<html lang="de">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Nachgebaute Microsoft-Anmeldung</title>
<style>
  body { font: 16px system-ui; max-width: 26rem; margin: 10vh auto; padding: 0 1rem }
  label { display: block; margin: 1rem 0 }
  input { display: block; width: 100%; box-sizing: border-box; font: inherit; padding: .5rem; margin-top: .25rem }
  button { font: inherit; padding: .5rem 1rem; margin-right: .5rem }
</style>
<h1>Nachgebaute Microsoft-Anmeldung</h1>
<p>Nur zum Ausprobieren auf diesem Rechner. Hier fragt später Microsoft nach Konto, Passwort und Zustimmung.</p>
<form method="post">
  <label>E-Mail-Adresse des Kontos <input name="mail" type="email" value="info@verein.example"></label>
  <label>Name des Kontos <input name="name" value="Verein (Microsoft)"></label>
  <button name="answer" value="accept">Anmelden und zustimmen</button>
  <button name="answer" value="cancel" formnovalidate>Abbrechen</button>
</form>
</html>
`))

func (s *Server) page(w http.ResponseWriter, r *http.Request) {
	if problem := s.checkLogin(r.URL.Query()); problem != "" {
		http.Error(w, problem, http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = loginPage.Execute(w, nil)
}

func (s *Server) checkLogin(q url.Values) string {
	for name, want := range map[string]string{
		"client_id": s.ClientID, "redirect_uri": s.RedirectURI, "response_type": "code", "scope": scopes, "code_challenge_method": "S256",
	} {
		if q.Get(name) != want {
			return name + " is wrong: " + q.Get(name)
		}
	}
	if q.Get("state") == "" || q.Get("code_challenge") == "" {
		return "state or code_challenge is missing"
	}
	return ""
}

func (s *Server) signIn(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if problem := s.checkLogin(q); problem != "" {
		http.Error(w, problem, http.StatusBadRequest)
		return
	}
	answer := url.Values{"state": {q.Get("state")}}
	if r.PostFormValue("answer") == "cancel" {
		answer.Set("error", "access_denied")
		answer.Set("error_description", "AADSTS65004: User declined to consent to access the app.")
	} else {
		code := rand.Text()
		s.mu.Lock()
		s.codes[code] = grant{account{r.PostFormValue("mail"), r.PostFormValue("name")}, q.Get("code_challenge")}
		s.mu.Unlock()
		answer.Set("code", code)
	}
	http.Redirect(w, r, s.RedirectURI+"?"+answer.Encode(), http.StatusSeeOther)
}

func (s *Server) token(w http.ResponseWriter, r *http.Request) {
	if r.PostFormValue("client_id") != s.ClientID || r.PostFormValue("client_secret") != s.ClientSecret {
		respond(w, http.StatusUnauthorized, map[string]string{"error": "invalid_client"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var who account
	var ok bool
	switch r.PostFormValue("grant_type") {
	case "authorization_code":
		var g grant
		code := r.PostFormValue("code")
		g, ok = s.codes[code]
		delete(s.codes, code)
		sum := sha256.Sum256([]byte(r.PostFormValue("code_verifier")))
		ok = ok && base64.RawURLEncoding.EncodeToString(sum[:]) == g.challenge && r.PostFormValue("redirect_uri") == s.RedirectURI
		who = g.account
	case "refresh_token":
		who, ok = s.refresh[r.PostFormValue("refresh_token")]
	}
	if !ok {
		respond(w, http.StatusBadRequest, map[string]string{"error": "invalid_grant", "error_description": "AADSTS70000: no login for " + who.Mail})
		return
	}
	access, refresh := "access-"+rand.Text(), "refresh-"+rand.Text()
	s.access[access], s.refresh[refresh] = who, who
	respond(w, http.StatusOK, map[string]any{"token_type": "Bearer", "expires_in": 3600, "scope": scopes, "access_token": access, "refresh_token": refresh})
}

func (s *Server) signedIn(w http.ResponseWriter, r *http.Request) (account, bool) {
	s.mu.Lock()
	who, ok := s.access[strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")]
	s.mu.Unlock()
	if !ok {
		refuse(w, http.StatusUnauthorized, "InvalidAuthenticationToken")
	}
	return who, ok
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	who, ok := s.signedIn(w, r)
	if !ok {
		return
	}
	answer := map[string]any{"displayName": who.Name, "mail": nil}
	if who.Mail != "" {
		answer["mail"] = who.Mail
	}
	respond(w, http.StatusOK, answer)
}

func (s *Server) sendMail(w http.ResponseWriter, r *http.Request) {
	who, ok := s.signedIn(w, r)
	if !ok {
		return
	}
	mime, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, r.Body))
	if err != nil || r.Header.Get("Content-Type") != "text/plain" {
		refuse(w, http.StatusBadRequest, "ErrorMimeContentInvalidBase64String")
		return
	}
	if err := s.Deliver(who.Mail, mime); err != nil {
		refuse(w, http.StatusServiceUnavailable, "ErrorServerBusy")
		return
	}
	w.WriteHeader(http.StatusAccepted)
}

func refuse(w http.ResponseWriter, status int, code string) {
	respond(w, status, map[string]any{"error": map[string]string{"code": code, "message": code}})
}

func respond(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
