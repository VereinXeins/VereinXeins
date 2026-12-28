package mail

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// callbackPath is a page of the frontend: only a request from the app itself carries the session.
// It has to match the address that is registered at Microsoft.
const callbackPath = "/postfach/microsoft"

const microsoftScopes = "offline_access https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read"

type MicrosoftOptions struct {
	ClientID, ClientSecret string
	// PublicURL is the address of the app in the browser. Microsoft sends people back there.
	PublicURL string
	// Sandbox is a local imitation of Microsoft. The browser reaches it at SandboxLogin.
	Sandbox, SandboxLogin string
}

// microsoft logs in with the account of a club and sends through its mailbox.
type microsoft struct {
	clientID, clientSecret, redirectURI string
	// The browser goes to authorize, the server to the other two.
	authorize, token, graph string
	http                    *http.Client
}

func newMicrosoft(o MicrosoftOptions) *microsoft {
	if o.ClientID == "" || o.ClientSecret == "" || o.PublicURL == "" {
		return nil
	}
	login, server, graph := "https://login.microsoftonline.com", "https://login.microsoftonline.com", "https://graph.microsoft.com"
	if o.Sandbox != "" {
		login, server, graph = o.SandboxLogin, o.Sandbox, o.Sandbox
	}
	// Accounts of any organization, but no private ones: those have no Microsoft 365.
	const path = "/organizations/oauth2/v2.0/"
	return &microsoft{
		clientID: o.ClientID, clientSecret: o.ClientSecret, redirectURI: strings.TrimSuffix(o.PublicURL, "/") + callbackPath,
		authorize: login + path + "authorize", token: server + path + "token", graph: graph + "/v1.0/me",
		http: &http.Client{Timeout: sendTimeout},
	}
}

var (
	errLoginLost = errors.New("microsoft no longer accepts the login")
	errSetup     = errors.New("microsoft does not accept the registration of the app")
)

func (m *microsoft) loginURL(state, challenge string) string {
	return m.authorize + "?" + url.Values{
		"client_id":             {m.clientID},
		"response_type":         {"code"},
		"response_mode":         {"query"},
		"redirect_uri":          {m.redirectURI},
		"scope":                 {microsoftScopes},
		"state":                 {state},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
		// Otherwise Microsoft takes the account that happens to be signed in.
		"prompt": {"select_account"},
	}.Encode()
}

type tokens struct {
	Access  string `json:"access_token"`
	Refresh string `json:"refresh_token"`
}

func (m *microsoft) redeem(ctx context.Context, code, verifier string) (tokens, error) {
	return m.requestTokens(ctx, url.Values{
		"grant_type": {"authorization_code"}, "code": {code}, "redirect_uri": {m.redirectURI}, "code_verifier": {verifier},
	})
}

func (m *microsoft) renew(ctx context.Context, refresh string) (tokens, error) {
	return m.requestTokens(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refresh}})
}

func (m *microsoft) requestTokens(ctx context.Context, form url.Values) (tokens, error) {
	form.Set("client_id", m.clientID)
	form.Set("client_secret", m.clientSecret)
	form.Set("scope", microsoftScopes)
	status, body, err := m.do(ctx, http.MethodPost, m.token, "", "application/x-www-form-urlencoded", strings.NewReader(form.Encode()))
	if err != nil {
		return tokens{}, err
	}
	if status != http.StatusOK {
		var answer struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(body, &answer)
		return tokens{}, loginReason(status, answer.Error)
	}
	var out tokens
	if err := json.Unmarshal(body, &out); err != nil || out.Access == "" || out.Refresh == "" {
		return tokens{}, fmt.Errorf("%w (incomplete answer to the login)", errUnreachable)
	}
	return out, nil
}

func loginReason(status int, code string) error {
	switch code {
	case "invalid_grant", "interaction_required", "consent_required", "login_required":
		return fmt.Errorf("%w (%s)", errLoginLost, code)
	}
	if temporary(status) || code == "" || code == "temporarily_unavailable" || code == "server_error" {
		return fmt.Errorf("%w (%d)", errUnreachable, status)
	}
	return fmt.Errorf("%w (%d %s)", errSetup, status, code)
}

func temporary(status int) bool { return status == http.StatusTooManyRequests || status >= 500 }

type profile struct {
	Mail string `json:"mail"`
	Name string `json:"displayName"`
}

func (m *microsoft) profile(ctx context.Context, access string) (profile, error) {
	status, body, err := m.do(ctx, http.MethodGet, m.graph+"?$select=mail,displayName", access, "", nil)
	if err != nil {
		return profile{}, err
	}
	if status != http.StatusOK {
		return profile{}, graphReason(status, body)
	}
	var out profile
	if err := json.Unmarshal(body, &out); err != nil {
		return profile{}, fmt.Errorf("%w (incomplete answer to the profile)", errUnreachable)
	}
	return out, nil
}

func (m *microsoft) send(ctx context.Context, access string, a account, msg message) error {
	composed, err := compose(a, msg)
	if err != nil {
		return err
	}
	var raw bytes.Buffer
	if _, err := composed.WriteTo(&raw); err != nil {
		return fmt.Errorf("write mail: %w", err)
	}
	encoded := base64.StdEncoding.EncodeToString(raw.Bytes())
	status, body, err := m.do(ctx, http.MethodPost, m.graph+"/sendMail", access, "text/plain", strings.NewReader(encoded))
	if err != nil {
		return err
	}
	if status != http.StatusAccepted {
		return graphReason(status, body)
	}
	return nil
}

// graphReason keeps the message of Microsoft out of the error, because it can contain addresses.
func graphReason(status int, body []byte) error {
	var answer struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	_ = json.Unmarshal(body, &answer)
	reason := errRefused
	if temporary(status) {
		reason = errUnreachable
	} else if status == http.StatusUnauthorized || status == http.StatusForbidden || status == http.StatusNotFound {
		reason = errSender
	}
	return fmt.Errorf("%w (%d %s)", reason, status, answer.Error.Code)
}

func (m *microsoft) do(ctx context.Context, method, address, access, contentType string, body io.Reader) (int, []byte, error) {
	ctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, address, body)
	if err != nil {
		return 0, nil, fmt.Errorf("create request: %w", err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if access != "" {
		req.Header.Set("Authorization", "Bearer "+access)
	}
	res, err := m.http.Do(req)
	if err != nil {
		return 0, nil, fmt.Errorf("%w: %w", errUnreachable, err)
	}
	defer func() { _ = res.Body.Close() }()
	answer, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return 0, nil, fmt.Errorf("%w: %w", errUnreachable, err)
	}
	return res.StatusCode, answer, nil
}
