// Command fakemicrosoft imitates Microsoft 365 for local development and hands mails to the local test server.
package main

import (
	"bytes"
	"fmt"
	"log/slog"
	"net/http"
	netmail "net/mail"
	"net/smtp"
	"os"
	"strings"
	"time"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/mail/fakemicrosoft"
)

func main() {
	fake := &fakemicrosoft.Server{
		ClientID: os.Getenv("MICROSOFT_CLIENT_ID"), ClientSecret: os.Getenv("MICROSOFT_CLIENT_SECRET"),
		RedirectURI: strings.TrimSuffix(os.Getenv("PUBLIC_URL"), "/") + "/postfach/microsoft",
		Deliver:     func(from string, mime []byte) error { return forward(os.Getenv("MAIL_SANDBOX"), from, mime) },
	}
	srv := &http.Server{Addr: ":8080", Handler: fake.Handler(), ReadHeaderTimeout: 10 * time.Second}
	if err := srv.ListenAndServe(); err != nil {
		slog.Error("fake microsoft failed", "error", err)
		os.Exit(1)
	}
}

func forward(server, from string, mime []byte) error {
	msg, err := netmail.ReadMessage(bytes.NewReader(mime))
	if err != nil {
		return fmt.Errorf("read mail: %w", err)
	}
	to, err := msg.Header.AddressList("To")
	if err != nil {
		return fmt.Errorf("read recipients: %w", err)
	}
	var addresses []string
	for _, a := range to {
		addresses = append(addresses, a.Address)
	}
	return smtp.SendMail(server, nil, from, addresses, mime)
}
