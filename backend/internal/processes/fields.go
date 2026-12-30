package processes

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
)

// FieldKind decides what a value looks like: Text and Date are strings, Number a number, YesNo a boolean,
// Choice the key of an option and Channels a list of channels.
type FieldKind string

const (
	Text     FieldKind = "text"
	Number   FieldKind = "number"
	Date     FieldKind = "date"
	YesNo    FieldKind = "yes_no"
	Choice   FieldKind = "choice"
	Channels FieldKind = "channels"
)

const (
	// maxFields is what one request may carry, see ProcessValues in the API description.
	maxFields     = 50
	maxTextLength = 2000
	// Numbers stay in a range that every browser shows without an exponent.
	maxNumber      = 1e9
	numberDecimals = 1e6
	dayLayout      = "2006-01-02"
)

// Field is one value a person enters, when starting a run or as the result of a step.
// Runs store their fields, so the JSON names must stay.
type Field struct {
	Key      string    `json:"key"`
	Label    string    `json:"label"`
	Help     string    `json:"help,omitempty"`
	Kind     FieldKind `json:"kind"`
	Required bool      `json:"required"`
	Options  []Option  `json:"options,omitempty"`
}

type Option struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

func validateFields(fields []Field, foreseen []channels.Key) error {
	if len(fields) > maxFields {
		return fmt.Errorf("more than %d fields", maxFields)
	}
	for i, f := range fields {
		if f.Key == "" || f.Label == "" {
			return errors.New("key and label are required")
		}
		if slices.ContainsFunc(fields[:i], func(other Field) bool { return other.Key == f.Key }) {
			return fmt.Errorf("key %q is used twice", f.Key)
		}
		if !slices.Contains([]FieldKind{Text, Number, Date, YesNo, Choice, Channels}, f.Kind) {
			return fmt.Errorf("field %q: unknown kind %q", f.Key, f.Kind)
		}
		if (f.Kind == Choice) != (len(f.Options) > 0) {
			return fmt.Errorf("field %q: options belong to a choice, and only to it", f.Key)
		}
		for j, o := range f.Options {
			if o.Key == "" || o.Label == "" || slices.ContainsFunc(f.Options[:j], func(other Option) bool { return other.Key == o.Key }) {
				return fmt.Errorf("field %q: options need a label and a key of their own", f.Key)
			}
		}
		if f.Kind == Channels && len(foreseen) == 0 {
			return fmt.Errorf("field %q: the process names no channels", f.Key)
		}
	}
	return nil
}

// CheckValues returns the values as they are stored. Fields without a value are left out.
// Only the available channels can be chosen.
func CheckValues(fields []Field, values map[string]any, available []channels.Key) (map[string]any, error) {
	for key := range values {
		if !slices.ContainsFunc(fields, func(f Field) bool { return f.Key == key }) {
			return nil, apperr.Invalid("Diese Angabe gibt es hier nicht.")
		}
	}
	out := map[string]any{}
	for _, f := range fields {
		value, err := f.check(values[f.Key], available)
		if err != nil {
			return nil, err
		}
		if value != nil {
			out[f.Key] = value
			continue
		}
		if !f.Required {
			continue
		}
		if f.Kind == Channels && len(available) == 0 {
			return nil, apperr.Conflict("Euer Verein nutzt keinen der Kanäle, die dieser Prozess vorsieht. Admins stellen das unter „Kanäle“ ein.")
		}
		return nil, apperr.Invalid(fmt.Sprintf("Bitte „%s“ angeben.", f.Label))
	}
	return out, nil
}

// check returns nil for an empty value.
func (f Field) check(value any, available []channels.Key) (any, error) {
	invalid := apperr.Invalid(fmt.Sprintf("Die Angabe „%s“ passt nicht.", f.Label))
	if value == nil {
		return nil, nil
	}
	switch f.Kind {
	case Text:
		text, ok := value.(string)
		if text = strings.TrimSpace(text); !ok {
			return nil, invalid
		}
		if strings.ContainsRune(text, 0) {
			return nil, invalid
		}
		if utf8.RuneCountInString(text) > maxTextLength {
			return nil, apperr.Invalid(fmt.Sprintf("„%s“ ist zu lang, höchstens %d Zeichen.", f.Label, maxTextLength))
		}
		return emptyAsNil(text), nil
	case Number:
		number, ok := value.(float64)
		if !ok || math.Abs(number) > maxNumber {
			return nil, invalid
		}
		return math.Round(number*numberDecimals) / numberDecimals, nil
	case Date:
		day, ok := value.(string)
		if !ok {
			return nil, invalid
		}
		if _, err := time.Parse(dayLayout, day); err != nil && day != "" {
			return nil, invalid
		}
		return emptyAsNil(day), nil
	case YesNo:
		if _, ok := value.(bool); !ok {
			return nil, invalid
		}
		return value, nil
	case Choice:
		key, ok := value.(string)
		if !ok || key != "" && !slices.ContainsFunc(f.Options, func(o Option) bool { return o.Key == key }) {
			return nil, invalid
		}
		return emptyAsNil(key), nil
	case Channels:
		return f.checkChannels(value, available, invalid)
	}
	return nil, fmt.Errorf("unknown kind %q of field %q", f.Kind, f.Key)
}

func (f Field) checkChannels(value any, available []channels.Key, invalid error) (any, error) {
	list, ok := value.([]any)
	if !ok {
		return nil, invalid
	}
	var chosen []channels.Key
	for _, item := range list {
		key, ok := item.(string)
		if !ok || slices.Contains(chosen, channels.Key(key)) {
			return nil, invalid
		}
		if !slices.Contains(available, channels.Key(key)) {
			return nil, apperr.Invalid(fmt.Sprintf("„%s“: Diesen Kanal nutzt euer Verein nicht oder der Prozess sieht ihn nicht vor.", f.Label))
		}
		chosen = append(chosen, channels.Key(key))
	}
	if len(chosen) == 0 {
		return nil, nil
	}
	out := make([]any, 0, len(chosen))
	for _, key := range channels.Sorted(chosen) {
		out = append(out, string(key))
	}
	return out, nil
}

func emptyAsNil(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// withChosen adds the channels the values already name. Whoever corrects something else keeps a channel
// the club has dropped since, but cannot choose it anew.
func withChosen(available []channels.Key, fields []Field, values map[string]any) []channels.Key {
	out := slices.Clone(available)
	for _, f := range fields {
		list, _ := values[f.Key].([]any)
		for _, item := range list {
			if key, ok := item.(string); ok && f.Kind == Channels && !slices.Contains(out, channels.Key(key)) {
				out = append(out, channels.Key(key))
			}
		}
	}
	return out
}
