package surveys

import (
	"cmp"
	"maps"
	"slices"
	"strconv"

	"github.com/google/uuid"
)

// QuestionResult sums up the counted answers to one question. Which fields are set depends on its type.
type QuestionResult struct {
	QuestionID uuid.UUID
	Answered   int
	Counts     []Count
	Statements []StatementResult
	// Texts are sorted by the alphabet, so their order does not hint at who wrote them.
	Texts        []string
	Average, Sum *float64
	// Score is the Net Promoter Score: percentage of 9 and 10 minus percentage of 0 to 6.
	Score *float64
}

type Count struct {
	// Key is the ID of an option, otherOption, or the value itself.
	Key, Label string
	Count      int
	// AverageRank is only set for rankings, 1 is the best.
	AverageRank *float64
}

type StatementResult struct {
	Statement
	Counts []Count
}

const otherOption = "other"

func evaluate(items []Item, answers [][]Value) []QuestionResult {
	given := map[uuid.UUID][]Value{}
	for _, values := range answers {
		for _, v := range values {
			given[v.QuestionID] = append(given[v.QuestionID], v)
		}
	}
	out := []QuestionResult{}
	for _, item := range items {
		if item.Type != Section {
			out = append(out, evaluateQuestion(item, given[item.ID]))
		}
	}
	return out
}

func evaluateQuestion(item Item, values []Value) QuestionResult {
	out := QuestionResult{QuestionID: item.ID, Answered: len(values)}
	switch item.Type {
	case Choice:
		out.Counts, out.Texts = countChoices(item, values)
	case Ranking:
		out.Counts = averageRanks(item, values)
	case Likert:
		for _, s := range item.Statements {
			chosen := map[uuid.UUID]int{}
			for _, v := range values {
				for _, c := range v.Statements {
					if c.StatementID == s.ID {
						chosen[c.OptionID]++
					}
				}
			}
			out.Statements = append(out.Statements, StatementResult{s, optionCounts(item.Options, chosen)})
		}
	case Date:
		days := map[string]int{}
		for _, v := range values {
			days[v.Date]++
		}
		for _, day := range slices.Sorted(maps.Keys(days)) {
			out.Counts = append(out.Counts, Count{Key: day, Label: day, Count: days[day]})
		}
	case Rating:
		out.Counts, out.Average = countLevels(values, 1, item.Levels), average(values)
	case NPS:
		out.Counts, out.Average, out.Score = countLevels(values, 0, npsLevels), average(values), promoterScore(values)
	case Text:
		if item.Format == Number {
			out.Counts, out.Average, out.Sum = countNumbers(values), average(values), sum(values)
			break
		}
		for _, v := range values {
			out.Texts = append(out.Texts, v.Text)
		}
		slices.Sort(out.Texts)
	}
	return out
}

func countChoices(item Item, values []Value) ([]Count, []string) {
	chosen := map[uuid.UUID]int{}
	var others []string
	for _, v := range values {
		for _, id := range v.OptionIDs {
			chosen[id]++
		}
		if v.Other != "" {
			others = append(others, v.Other)
		}
	}
	slices.Sort(others)
	counts := optionCounts(item.Options, chosen)
	if item.AllowOther {
		counts = append(counts, Count{Key: otherOption, Label: "Sonstiges", Count: len(others)})
	}
	return counts, others
}

func optionCounts(options []Option, chosen map[uuid.UUID]int) []Count {
	out := make([]Count, 0, len(options))
	for _, o := range options {
		out = append(out, Count{Key: o.ID.String(), Label: o.Label, Count: chosen[o.ID]})
	}
	return out
}

// averageRanks lists the most popular option first.
func averageRanks(item Item, values []Value) []Count {
	out := optionCounts(item.Options, nil)
	if len(values) == 0 {
		return out
	}
	for i, o := range item.Options {
		total := 0
		for _, v := range values {
			total += slices.Index(v.OptionIDs, o.ID) + 1
		}
		rank := float64(total) / float64(len(values))
		out[i].Count, out[i].AverageRank = len(values), &rank
	}
	slices.SortStableFunc(out, func(a, b Count) int { return cmp.Compare(*a.AverageRank, *b.AverageRank) })
	return out
}

func countLevels(values []Value, low, high int) []Count {
	out := make([]Count, 0, high-low+1)
	for level := low; level <= high; level++ {
		n := 0
		for _, v := range values {
			if int(*v.Number) == level {
				n++
			}
		}
		out = append(out, Count{Key: strconv.Itoa(level), Label: strconv.Itoa(level), Count: n})
	}
	return out
}

func countNumbers(values []Value) []Count {
	numbers := map[float64]int{}
	for _, v := range values {
		numbers[*v.Number]++
	}
	out := make([]Count, 0, len(numbers))
	for _, n := range slices.Sorted(maps.Keys(numbers)) {
		text := strconv.FormatFloat(n, 'f', -1, 64)
		out = append(out, Count{Key: text, Label: text, Count: numbers[n]})
	}
	return out
}

func sum(values []Value) *float64 {
	total := 0.0
	for _, v := range values {
		total += *v.Number
	}
	return &total
}

func average(values []Value) *float64 {
	if len(values) == 0 {
		return nil
	}
	mean := *sum(values) / float64(len(values))
	return &mean
}

func promoterScore(values []Value) *float64 {
	if len(values) == 0 {
		return nil
	}
	balance := 0
	for _, v := range values {
		switch {
		case *v.Number >= 9:
			balance++
		case *v.Number <= 6:
			balance--
		}
	}
	score := 100 * float64(balance) / float64(len(values))
	return &score
}
