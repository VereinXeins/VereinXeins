package apperr

import "errors"

type Code string

const (
	CodeInvalid                Code = "invalid"
	CodeUnauthenticated        Code = "unauthenticated"
	CodeForbidden              Code = "forbidden"
	CodeNotFound               Code = "not_found"
	CodeConflict               Code = "conflict"
	CodeOutdated               Code = "outdated"
	CodeRateLimited            Code = "rate_limited"
	CodePasswordChangeRequired Code = "password_change_required"
	CodeAccountChanged         Code = "account_changed"
)

// Error is a failure the caller can act on. Message is German and shown to users as-is.
type Error struct {
	Code    Code
	Message string
}

func (e *Error) Error() string { return string(e.Code) + ": " + e.Message }

func New(code Code, message string) error { return &Error{Code: code, Message: message} }

func Invalid(message string) error   { return New(CodeInvalid, message) }
func Forbidden(message string) error { return New(CodeForbidden, message) }
func NotFound(message string) error  { return New(CodeNotFound, message) }
func Conflict(message string) error  { return New(CodeConflict, message) }

// CheckVersion fails if an object has changed since the caller read the version its edit is based on.
func CheckVersion(current, basedOn int64) error {
	if current == basedOn {
		return nil
	}
	return New(CodeOutdated, "Jemand anderes hat hier inzwischen etwas geändert. Deine Eingaben sind noch nicht gespeichert.")
}

func Unauthenticated() error {
	return New(CodeUnauthenticated, "Bitte melde dich an.")
}

func As(err error) (*Error, bool) {
	var e *Error
	ok := errors.As(err, &e)
	return e, ok
}
