package surveys

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
)

type ItemType string

const (
	Section ItemType = "section"
	Choice  ItemType = "choice"
	Text    ItemType = "text"
	Rating  ItemType = "rating"
	Date    ItemType = "date"
	Ranking ItemType = "ranking"
	// Likert asks for one of the options per statement.
	Likert ItemType = "likert"
	// NPS is the Net Promoter Score: 0 to 10.
	NPS ItemType = "nps"
)

type TextFormat string

const (
	ShortText TextFormat = "short"
	LongText  TextFormat = "long"
	Number    TextFormat = "number"
)

// toEnd as a target finishes the form.
const toEnd = "end"

const (
	minLevels = 2
	maxLevels = 10
	npsLevels = 10
)

// Item is a question or the heading of a section. Questions belong to the last section before them. The JSON form is
// stored in the database, so fields must not be renamed.
type Item struct {
	ID          uuid.UUID   `json:"id"`
	Type        ItemType    `json:"type"`
	Title       string      `json:"title"`
	Description string      `json:"description,omitempty"`
	Required    bool        `json:"required,omitempty"`
	Options     []Option    `json:"options,omitempty"`
	Statements  []Statement `json:"statements,omitempty"`
	Multiple    bool        `json:"multiple,omitempty"`
	AllowOther  bool        `json:"allowOther,omitempty"`
	Format      TextFormat  `json:"format,omitempty"`
	Levels      int         `json:"levels,omitempty"`
	// GoTo is what follows a question or a whole section: the ID of a later item, toEnd, or empty for the next item.
	GoTo string `json:"goTo,omitempty"`
}

type Option struct {
	ID    uuid.UUID `json:"id"`
	Label string    `json:"label"`
	// GoTo takes precedence over the one of the question. Only for choices with a single answer.
	GoTo string `json:"goTo,omitempty"`
}

type Statement struct {
	ID    uuid.UUID `json:"id"`
	Label string    `json:"label"`
}

func decodeForm(raw []byte) ([]Item, error) {
	var items []Item
	if err := json.Unmarshal(raw, &items); err != nil {
		return nil, fmt.Errorf("decode form: %w", err)
	}
	return items, nil
}

// normalizeForm trims texts, drops settings that do not belong to the type and rejects forms nobody could answer.
func normalizeForm(items []Item) ([]Item, error) {
	out := make([]Item, 0, len(items))
	seen := map[uuid.UUID]bool{}
	questions, sections := 0, 0
	for _, in := range items {
		where := ""
		if in.Type == Section {
			sections++
			where = fmt.Sprintf("Abschnitt %d", sections)
		} else {
			questions++
			where = fmt.Sprintf("Frage %d", questions)
		}
		if seen[in.ID] {
			return nil, apperr.Invalid(where + ": Die ID kommt mehrfach vor.")
		}
		seen[in.ID] = true
		item, problem := normalizeItem(in)
		if problem != "" {
			return nil, apperr.Invalid(where + ": " + problem)
		}
		out = append(out, item)
	}
	if questions == 0 {
		return nil, apperr.Invalid("Bitte mindestens eine Frage anlegen.")
	}
	if err := checkTargets(out); err != nil {
		return nil, err
	}
	// Which question comes first does not depend on any answer.
	if !slices.ContainsFunc(visited(out, nil), func(i Item) bool { return i.Type != Section }) {
		return nil, apperr.Invalid("Die Verzweigungen führen an allen Fragen vorbei.")
	}
	return out, nil
}

func normalizeItem(in Item) (Item, string) {
	out := Item{ID: in.ID, Type: in.Type, Title: strings.TrimSpace(in.Title), Description: strings.TrimSpace(in.Description), GoTo: in.GoTo}
	if out.Title == "" {
		return Item{}, "Bitte einen Titel angeben."
	}
	if in.Type != Section {
		out.Required = in.Required
	}
	switch in.Type {
	case Choice:
		out.Multiple, out.AllowOther = in.Multiple, in.AllowOther
	case Text:
		out.Format = in.Format
		if out.Format == "" {
			out.Format = ShortText
		}
	case Rating:
		out.Levels = in.Levels
		if out.Levels < minLevels || out.Levels > maxLevels {
			return Item{}, fmt.Sprintf("Eine Bewertung braucht %d bis %d Stufen.", minLevels, maxLevels)
		}
	}
	if in.Type == Choice || in.Type == Ranking || in.Type == Likert {
		labels := make([]Statement, 0, len(in.Options))
		for _, o := range in.Options {
			labels = append(labels, Statement{o.ID, o.Label})
		}
		labels, problem := normalizeLabels(labels, "Antwortoption")
		if problem != "" {
			return Item{}, problem
		}
		if len(labels) < 2 && !(out.AllowOther && len(labels) == 1) {
			return Item{}, "Bitte mindestens zwei Antwortoptionen angeben."
		}
		for i, l := range labels {
			o := Option{ID: l.ID, Label: l.Label}
			if in.Type == Choice && !in.Multiple {
				o.GoTo = in.Options[i].GoTo
			}
			out.Options = append(out.Options, o)
		}
	}
	if in.Type == Likert {
		statements, problem := normalizeLabels(in.Statements, "Aussage")
		if problem != "" {
			return Item{}, problem
		}
		if len(statements) == 0 {
			return Item{}, "Bitte mindestens eine Aussage angeben."
		}
		out.Statements = statements
	}
	return out, ""
}

func normalizeLabels(in []Statement, kind string) ([]Statement, string) {
	out := make([]Statement, 0, len(in))
	for _, l := range in {
		l.Label = strings.TrimSpace(l.Label)
		if l.Label == "" {
			return nil, kind + "en dürfen nicht leer sein."
		}
		if slices.ContainsFunc(out, func(other Statement) bool { return other.ID == l.ID || strings.EqualFold(other.Label, l.Label) }) {
			return nil, "Jede " + kind + " darf nur einmal vorkommen."
		}
		out = append(out, l)
	}
	return out, ""
}

// checkTargets allows only jumps forward, so every way through the form ends.
func checkTargets(items []Item) error {
	for i, item := range items {
		first := i + 1
		if item.Type == Section {
			// The jump happens after the questions of the section.
			for first < len(items) && items[first].Type != Section {
				first++
			}
		}
		targets := []string{item.GoTo}
		for _, o := range item.Options {
			targets = append(targets, o.GoTo)
		}
		for _, target := range targets {
			if target != "" && target != toEnd && indexOf(items, target) < first {
				return apperr.Invalid(fmt.Sprintf("„%s“: Eine Verzweigung kann nur zu einer späteren Frage, einem späteren Abschnitt oder zum Ende führen.", item.Title))
			}
		}
	}
	return nil
}

// indexOf returns -1 for unknown items.
func indexOf(items []Item, target string) int {
	return slices.IndexFunc(items, func(i Item) bool { return i.ID.String() == target })
}
