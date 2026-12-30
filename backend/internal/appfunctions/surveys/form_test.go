package surveys

import (
	"encoding/json"
	"os"
	"slices"
	"testing"

	"github.com/google/uuid"
)

func TestVisited(t *testing.T) {
	raw, err := os.ReadFile("../../../../frontend/src/appfunctions/surveys/visited.testdata.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name    string
		Items   []Item
		Values  []Value
		Visited []uuid.UUID
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		t.Run(c.Name, func(t *testing.T) {
			if _, err := normalizeForm(c.Items); err != nil {
				t.Fatalf("invalid form: %v", err)
			}
			values := map[uuid.UUID]Value{}
			for _, v := range c.Values {
				values[v.QuestionID] = v
			}
			var got []uuid.UUID
			for _, item := range visited(c.Items, values) {
				got = append(got, item.ID)
			}
			if !slices.Equal(got, c.Visited) {
				t.Errorf("visited %v, want %v", got, c.Visited)
			}
		})
	}
}

func TestCheckValueRejects(t *testing.T) {
	a, b, statement := uuid.New(), uuid.New(), uuid.New()
	options := []Option{{ID: a, Label: "A"}, {ID: b, Label: "B"}}
	number := func(n float64) Value { return Value{Number: &n} }
	likert := Item{Type: Likert, Required: true, Options: options, Statements: []Statement{{ID: statement}, {ID: uuid.New()}}}
	for name, c := range map[string]struct {
		item  Item
		value Value
	}{
		"section":                {Item{Type: Section}, Value{Text: "x"}},
		"two options":            {Item{Type: Choice, Options: options}, Value{OptionIDs: []uuid.UUID{a, b}}},
		"option and other":       {Item{Type: Choice, Options: options, AllowOther: true}, Value{OptionIDs: []uuid.UUID{a}, Other: "x"}},
		"other is not offered":   {Item{Type: Choice, Options: options}, Value{Other: "x"}},
		"same option twice":      {Item{Type: Choice, Options: options, Multiple: true}, Value{OptionIDs: []uuid.UUID{a, a}}},
		"incomplete ranking":     {Item{Type: Ranking, Options: options}, Value{OptionIDs: []uuid.UUID{a}}},
		"text instead of number": {Item{Type: Text, Format: Number}, Value{Text: "3"}},
		"number instead of text": {Item{Type: Text, Format: ShortText}, number(3)},
		"half a star":            {Item{Type: Rating, Levels: 5}, number(2.5)},
		"no star":                {Item{Type: Rating, Levels: 5}, number(0)},
		"too many stars":         {Item{Type: Rating, Levels: 5}, number(6)},
		"nps above 10":           {Item{Type: NPS}, number(11)},
		"impossible date":        {Item{Type: Date}, Value{Date: "2027-02-30"}},
		"missing statement":      {likert, Value{Statements: []StatementValue{{statement, a}}}},
		"unknown statement":      {likert, Value{Statements: []StatementValue{{uuid.New(), a}}}},
	} {
		t.Run(name, func(t *testing.T) {
			if checkValue(c.item, c.value) == "" {
				t.Error("was accepted")
			}
		})
	}
	if problem := checkValue(Item{Type: NPS}, number(0)); problem != "" {
		t.Errorf("0 is a valid score: %s", problem)
	}
}
