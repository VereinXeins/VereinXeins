package mail

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/audit"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/platform/database"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
)

type Status string

const (
	Waiting Status = "waiting"
	// Sent means that the mail server has taken the mail, not that it arrived.
	Sent    Status = "sent"
	Failed  Status = "failed"
	Dropped Status = "dropped"
)

type Reason string

const (
	// Reasons for Failed.
	Refused Reason = "refused"
	TooLate Reason = "too_late"
	// Reasons for Dropped.
	NoAddress      Reason = "no_address"
	NotAllowed     Reason = "not_allowed"
	MemberInactive Reason = "member_inactive"
	ChannelOff     Reason = "channel_off"
	NotNeeded      Reason = "not_needed"
	TestOnly       Reason = "test_only"
)

type Letter struct{ Subject, Text string }

// Writer writes the mail to a member right before it goes out. It returns nil if the mail is no longer needed.
type Writer func(ctx context.Context, q *store.Queries, tenant, subject uuid.UUID, member store.Member) (*Letter, error)

// WrittenBy names who writes the mails of an occasion. It has to be called before the queue starts.
func (s *Service) WrittenBy(occasion string, w Writer) { s.writers[occasion] = w }

const (
	// Mailboxes limit how fast they take mails.
	sendPace = 2 * time.Second
	// A job must end within a minute, and the last mail may take as long as sendTimeout.
	batchTime = 30 * time.Second
	// The queue gives up after about a day. By then every mail must have an outcome.
	giveUpAfter = 22 * time.Hour
)

type sendArgs struct {
	Tenant uuid.UUID `json:"tenant"`
}

func (sendArgs) Kind() string { return "mail.send" }

// Send puts one mail for each member into the outbox. Whoever already has one for the occasion does not get another.
// It belongs into the transaction of the change that causes the mails, which also has to record it.
func (s *Service) Send(ctx context.Context, q *store.Queries, tenant uuid.UUID, occasion string, subject uuid.UUID, members []uuid.UUID) error {
	if s.writers[occasion] == nil {
		return fmt.Errorf("nobody writes mails for %q", occasion)
	}
	for _, member := range members {
		id, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("create id: %w", err)
		}
		if err := q.AddMail(ctx, store.AddMailParams{ID: id, TenantID: tenant, Occasion: occasion, SubjectID: subject, MemberID: member}); err != nil {
			return fmt.Errorf("add mail: %w", err)
		}
	}
	return s.queue.Enqueue(ctx, q, sendArgs{tenant})
}

// Repeat sends mails again that failed or were dropped, and returns how many. The caller has to record it.
func (s *Service) Repeat(ctx context.Context, q *store.Queries, tenant, subject uuid.UUID, ids []uuid.UUID) (int64, error) {
	n, err := q.RepeatMails(ctx, store.RepeatMailsParams{TenantID: tenant, SubjectID: subject, Ids: ids})
	if err != nil {
		return 0, fmt.Errorf("repeat mails: %w", err)
	}
	if n == 0 {
		return 0, nil
	}
	return n, s.queue.Enqueue(ctx, q, sendArgs{tenant})
}

// Mails returns what became of the mails about a subject.
func (s *Service) Mails(ctx context.Context, q *store.Queries, tenant, subject uuid.UUID) ([]store.MailMessage, error) {
	mails, err := q.ListMails(ctx, store.ListMailsParams{TenantID: tenant, SubjectID: subject})
	if err != nil {
		return nil, fmt.Errorf("list mails: %w", err)
	}
	return mails, nil
}

// resume continues after a pause, whose time does not count towards giveUpAfter.
func (s *Service) resume(ctx context.Context, q *store.Queries, tenant uuid.UUID) error {
	n, err := q.ResumeMails(ctx, tenant)
	if err != nil {
		return fmt.Errorf("resume mails: %w", err)
	}
	if n == 0 {
		return nil
	}
	return s.queue.Enqueue(ctx, q, sendArgs{tenant})
}

// dispatch sends the waiting mails of one club one after the other. One job for all of them lets the club pause as a
// whole when its mail server is down, instead of trying every single mail for a day.
func (s *Service) dispatch(ctx context.Context, tenant uuid.UUID) error {
	p := access.Principal{TenantID: tenant}
	row, err := s.read(ctx, p)
	// Without a working mailbox the mails wait for the next successful test mail.
	if err != nil || s.box == nil || row == nil || row.TestedAt == nil {
		return err
	}
	var send deliver
	for end := time.Now().Add(batchTime); time.Now().Before(end); {
		next, err := s.next(ctx, tenant)
		if err != nil {
			return err
		}
		if next == nil {
			return s.finish(ctx, tenant, nil)
		}
		if next.message == nil {
			continue
		}
		if send == nil {
			send, err = s.open(ctx, p, *row)
		}
		if err == nil {
			err = send(ctx, *next.message)
		}
		if err != nil && ctx.Err() != nil {
			return ctx.Err()
		}
		goOn, settleErr := s.settle(ctx, p, *row, next.mail, err)
		if settleErr != nil {
			return settleErr
		}
		if !goOn {
			return s.finish(ctx, tenant, err)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(s.pace):
		}
	}
	// Other clubs get their turn in between.
	return database.InTenant(ctx, s.pool, tenant, func(q *store.Queries) error { return s.queue.Enqueue(ctx, q, sendArgs{tenant}) })
}

type taken struct {
	mail store.MailMessage
	// message is nil if the mail does not go out now.
	message *message
}

// next takes a waiting mail and writes it, or drops it if it no longer makes sense.
func (s *Service) next(ctx context.Context, tenant uuid.UUID) (*taken, error) {
	var out *taken
	err := database.InTenant(ctx, s.pool, tenant, func(q *store.Queries) error {
		m, err := q.TakeMail(ctx, tenant)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("take mail: %w", err)
		}
		out = &taken{mail: m}
		return nil
	})
	if err != nil || out == nil {
		return nil, err
	}
	err = database.InTenant(ctx, s.pool, tenant, func(q *store.Queries) error {
		var reason Reason
		if out.message, reason, err = s.write(ctx, q, out.mail); err != nil || out.message != nil {
			return err
		}
		return settle(ctx, q, out.mail, Dropped, reason)
	})
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		// The mail stays taken for a while, so it does not hold up the others.
		s.logger.ErrorContext(ctx, "mail cannot be written", "error", err, "tenant", tenant, "mail", out.mail.ID)
		out.message = nil
	}
	return out, nil
}

// Ready tells whether the club can send mails right now.
func (s *Service) Ready(ctx context.Context, q *store.Queries, tenant uuid.UUID) (bool, error) {
	row, err := find(ctx, q, access.Principal{TenantID: tenant})
	if err != nil || s.box == nil || row == nil || row.TestedAt == nil {
		return false, err
	}
	return channels.Used(ctx, q, tenant, channels.Email)
}

// Unreachable returns why a member gets no mails, or nothing.
func (s *Service) Unreachable(ctx context.Context, q *store.Queries, member store.Member) (Reason, error) {
	switch {
	case !member.Active:
		return MemberInactive, nil
	case member.Email == nil:
		return NoAddress, nil
	case !member.EmailAllowed:
		return NotAllowed, nil
	case s.allRecipients:
		return "", nil
	}
	account, err := q.IsAccountAddress(ctx, store.IsAccountAddressParams{TenantID: member.TenantID, Address: *member.Email})
	if err != nil {
		return "", fmt.Errorf("check address: %w", err)
	}
	if !account {
		return TestOnly, nil
	}
	return "", nil
}

func (s *Service) write(ctx context.Context, q *store.Queries, m store.MailMessage) (*message, Reason, error) {
	tenant, err := q.GetTenant(ctx, m.TenantID)
	if err != nil {
		return nil, "", fmt.Errorf("get tenant: %w", err)
	}
	writer := s.writers[m.Occasion]
	if !tenant.Tenant.Active || writer == nil {
		return nil, NotNeeded, nil
	}
	used, err := channels.Used(ctx, q, m.TenantID, channels.Email)
	if err != nil {
		return nil, "", err
	}
	if !used {
		return nil, ChannelOff, nil
	}
	member, err := q.GetClubMember(ctx, store.GetClubMemberParams{TenantID: m.TenantID, ID: m.MemberID})
	if err != nil {
		return nil, "", fmt.Errorf("get member: %w", err)
	}
	if reason, err := s.Unreachable(ctx, q, member); err != nil || reason != "" {
		return nil, reason, err
	}
	letter, err := writer(ctx, q, m.TenantID, m.SubjectID, member)
	if err != nil {
		return nil, "", fmt.Errorf("write mail: %w", err)
	}
	if letter == nil {
		return nil, NotNeeded, nil
	}
	return &message{to: *member.Email, subject: letter.Subject, text: letter.Text, id: m.ID.String()}, "", nil
}

// settle notes the outcome of a mail and tells whether the mailbox can take the next one.
func (s *Service) settle(ctx context.Context, p access.Principal, row store.TenantMailbox, m store.MailMessage, sendErr error) (goOn bool, err error) {
	// The mail is out already, so its outcome must be saved even if the app is stopping.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if sendErr != nil {
		s.logger.WarnContext(ctx, "mail was not sent", "error", sendErr, "tenant", p.TenantID, "mail", m.ID)
	}
	err = database.InTenant(ctx, s.pool, p.TenantID, func(q *store.Queries) error {
		switch {
		case sendErr == nil:
			goOn = true
			return settle(ctx, q, m, Sent, "")
		case errors.Is(sendErr, errLater):
			goOn = true
			return nil
		case errors.Is(sendErr, errRefused) && !errors.Is(sendErr, errSender):
			goOn = true
			if err := settle(ctx, q, m, Failed, Refused); err != nil {
				return err
			}
			return audit.Record(ctx, q, p, audit.Entry{
				Action: "mail.failed", EntityType: "mail", EntityID: m.ID.String(), Summary: "Mail vom Mailserver abgelehnt",
				Details: map[string]any{"occasion": m.Occasion, "subjectId": m.SubjectID, "memberId": m.MemberID},
			})
		}
		if err := q.ReleaseMail(ctx, store.ReleaseMailParams{TenantID: p.TenantID, ID: m.ID}); err != nil {
			return fmt.Errorf("release mail: %w", err)
		}
		if !errors.Is(sendErr, errLogin) && !errors.Is(sendErr, errDecrypt) {
			return nil
		}
		n, err := q.RefuseMailboxLogin(ctx, store.RefuseMailboxLoginParams{TenantID: p.TenantID, Version: row.Version})
		if err != nil {
			return fmt.Errorf("refuse mailbox login: %w", err)
		}
		if n == 0 {
			return nil
		}
		return record(ctx, q, p, "mailbox.login_lost", "Mailserver nimmt die Anmeldung des Postfachs nicht mehr an", nil)
	})
	return goOn, err
}

func settle(ctx context.Context, q *store.Queries, m store.MailMessage, status Status, reason Reason) error {
	var why *string
	if reason != "" {
		text := string(reason)
		why = &text
	}
	if _, err := q.SettleMail(ctx, store.SettleMailParams{TenantID: m.TenantID, ID: m.ID, Status: string(status), Reason: why}); err != nil {
		return fmt.Errorf("settle mail: %w", err)
	}
	return nil
}

// finish returns an error if mails are left that can go out later, so the queue tries again with growing pauses.
func (s *Service) finish(ctx context.Context, tenant uuid.UUID, stopped error) error {
	if errors.Is(stopped, errLogin) || errors.Is(stopped, errLoginLost) || errors.Is(stopped, errDecrypt) {
		return nil
	}
	var left int64
	err := database.InTenant(ctx, s.pool, tenant, func(q *store.Queries) error {
		reason := string(TooLate)
		expired, err := q.ExpireMails(ctx, store.ExpireMailsParams{TenantID: tenant, Before: time.Now().Add(-giveUpAfter), Reason: &reason})
		if err != nil {
			return fmt.Errorf("expire mails: %w", err)
		}
		if expired > 0 {
			err := audit.Record(ctx, q, access.Principal{TenantID: tenant}, audit.Entry{
				Action: "mail.expired", EntityType: "mailbox", EntityID: tenant.String(),
				Summary: "Mails nach einem Tag ohne Erfolg aufgegeben", Details: map[string]any{"count": expired},
			})
			if err != nil {
				return err
			}
		}
		left, err = q.CountWaitingMails(ctx, tenant)
		if err != nil {
			return fmt.Errorf("count waiting mails: %w", err)
		}
		return nil
	})
	if err != nil || left == 0 {
		return err
	}
	if stopped == nil {
		return fmt.Errorf("%d mails have to wait", left)
	}
	return fmt.Errorf("%d mails have to wait: %w", left, stopped)
}
