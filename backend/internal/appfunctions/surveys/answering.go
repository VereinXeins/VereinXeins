package surveys

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
)

// Value is the answer to one question. Which field is set depends on the type of the question. The JSON form is
// stored in the database, so fields must not be renamed.
type Value struct {
	QuestionID uuid.UUID `json:"questionId"`
	// OptionIDs are the chosen options, for rankings all of them from first to last.
	OptionIDs []uuid.UUID `json:"optionIds,omitempty"`
	Other     string      `json:"other,omitempty"`
	Text      string      `json:"text,omitempty"`
	Number    *float64    `json:"number,omitempty"`
	Date      string      `json:"date,omitempty"`
	// Statements holds the chosen option per statement.
	Statements []StatementValue `json:"statements,omitempty"`
}

type StatementValue struct {
	StatementID uuid.UUID `json:"statementId"`
	OptionID    uuid.UUID `json:"optionId"`
}

func (v Value) empty() bool {
	return len(v.OptionIDs) == 0 && v.Other == "" && v.Text == "" && v.Number == nil && v.Date == "" && len(v.Statements) == 0
}

func decodeValues(raw []byte) ([]Value, error) {
	var values []Value
	if err := json.Unmarshal(raw, &values); err != nil {
		return nil, fmt.Errorf("decode answer: %w", err)
	}
	return values, nil
}

// visited returns the items someone gets to see with these answers. frontend/src/appfunctions/surveys/form.ts has the same
// rules for the public page; both are tested with visited.testdata.json there.
func visited(items []Item, values map[uuid.UUID]Value) []Item {
	var out []Item
	jumped := false
	for i := 0; i < len(items); {
		target := ""
		if items[i].Type == Section && !jumped {
			target = sectionBefore(items, i).GoTo
		}
		if target == "" {
			out = append(out, items[i])
			target = next(items[i], values[items[i].ID])
		}
		switch jumped = target != ""; {
		case target == toEnd:
			return out
		case jumped:
			i = indexOf(items, target)
		default:
			i++
		}
	}
	return out
}

// next returns where a question leads. Sections only lead somewhere after their last question.
func next(item Item, v Value) string {
	if item.Type == Section {
		return ""
	}
	if item.Type == Choice && !item.Multiple && len(v.OptionIDs) == 1 {
		for _, o := range item.Options {
			if o.ID == v.OptionIDs[0] && o.GoTo != "" {
				return o.GoTo
			}
		}
	}
	return item.GoTo
}

func sectionBefore(items []Item, i int) Item {
	for i--; i >= 0; i-- {
		if items[i].Type == Section {
			return items[i]
		}
	}
	return Item{}
}

// checkValues returns the answers in the order of the form, or why they cannot be accepted.
func checkValues(items []Item, in []Value) ([]Value, error) {
	values := make(map[uuid.UUID]Value, len(in))
	for _, v := range in {
		v.Other, v.Text = strings.TrimSpace(v.Other), strings.TrimSpace(v.Text)
		if _, twice := values[v.QuestionID]; twice {
			return nil, apperr.Invalid("Zu einer Frage gibt es mehrere Antworten.")
		}
		if !v.empty() {
			values[v.QuestionID] = v
		}
	}
	out := make([]Value, 0, len(values))
	for _, item := range visited(items, values) {
		v, given := values[item.ID]
		if !given {
			if item.Required {
				return nil, apperr.Invalid(fmt.Sprintf("Bitte „%s“ beantworten.", item.Title))
			}
			continue
		}
		if problem := checkValue(item, v); problem != "" {
			return nil, apperr.Invalid(fmt.Sprintf("„%s“: %s", item.Title, problem))
		}
		out = append(out, v)
	}
	if len(out) != len(values) {
		return nil, apperr.Invalid("Eine Antwort gehört nicht zu den gestellten Fragen.")
	}
	if len(out) == 0 {
		return nil, apperr.Invalid("Bitte mindestens eine Frage beantworten.")
	}
	return out, nil
}

const wrongKind = "Diese Antwort passt nicht zur Frage."

func checkValue(item Item, v Value) string {
	// Only what belongs to the type may be left after removing it.
	rest := v
	switch item.Type {
	case Choice:
		rest.OptionIDs, rest.Other = nil, ""
	case Ranking:
		rest.OptionIDs = nil
	case Likert:
		rest.Statements = nil
	case Date:
		rest.Date = ""
	case Rating, NPS:
		rest.Number = nil
	case Text:
		if item.Format == Number {
			rest.Number = nil
		} else {
			rest.Text = ""
		}
	}
	if !rest.empty() {
		return wrongKind
	}

	known := make([]uuid.UUID, 0, len(item.Options))
	for _, o := range item.Options {
		known = append(known, o.ID)
	}
	if !distinctAndKnown(v.OptionIDs, known) {
		return wrongKind
	}
	switch item.Type {
	case Choice:
		count := len(v.OptionIDs)
		if v.Other != "" {
			if !item.AllowOther {
				return wrongKind
			}
			count++
		}
		if count > 1 && !item.Multiple {
			return "Hier ist nur eine Antwort möglich."
		}
	case Ranking:
		if len(v.OptionIDs) != len(known) {
			return "Bitte alle Möglichkeiten in eine Reihenfolge bringen."
		}
	case Rating:
		return checkLevel(*v.Number, 1, item.Levels)
	case NPS:
		return checkLevel(*v.Number, 0, npsLevels)
	case Date:
		if _, err := time.Parse(time.DateOnly, v.Date); err != nil {
			return "Bitte ein gültiges Datum angeben."
		}
	case Likert:
		return checkStatements(item, v.Statements, known)
	}
	return ""
}

func checkStatements(item Item, chosen []StatementValue, options []uuid.UUID) string {
	statements := make([]uuid.UUID, 0, len(item.Statements))
	for _, s := range item.Statements {
		statements = append(statements, s.ID)
	}
	rated := make([]uuid.UUID, 0, len(chosen))
	for _, c := range chosen {
		if !slices.Contains(options, c.OptionID) {
			return wrongKind
		}
		rated = append(rated, c.StatementID)
	}
	if !distinctAndKnown(rated, statements) {
		return wrongKind
	}
	if item.Required && len(rated) != len(statements) {
		return "Bitte zu jeder Aussage eine Antwort wählen."
	}
	return ""
}

func checkLevel(n float64, low, high int) string {
	if n != math.Trunc(n) || n < float64(low) || n > float64(high) {
		return wrongKind
	}
	return ""
}

func distinctAndKnown(ids, known []uuid.UUID) bool {
	for i, id := range ids {
		if !slices.Contains(known, id) || slices.Contains(ids[:i], id) {
			return false
		}
	}
	return true
}
