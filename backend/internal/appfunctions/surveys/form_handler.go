package surveys

import (
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func itemsFromAPI(items []api.SurveyItem) []Item {
	out := make([]Item, 0, len(items))
	for _, i := range items {
		item := Item{
			ID: i.Id, Type: ItemType(i.Type), Title: i.Title, Description: value(i.Description), Required: i.Required,
			Multiple: value(i.Multiple), AllowOther: value(i.AllowOther), Format: TextFormat(value(i.Format)), Levels: value(i.Levels), GoTo: value(i.GoTo),
		}
		for _, o := range value(i.Options) {
			item.Options = append(item.Options, Option{ID: o.Id, Label: o.Label, GoTo: value(o.GoTo)})
		}
		for _, s := range value(i.Statements) {
			item.Statements = append(item.Statements, Statement{ID: s.Id, Label: s.Label})
		}
		out = append(out, item)
	}
	return out
}

func itemsToAPI(items []Item) []api.SurveyItem {
	out := make([]api.SurveyItem, 0, len(items))
	for _, i := range items {
		item := api.SurveyItem{
			Id: i.ID, Type: api.SurveyItemType(i.Type), Title: i.Title, Description: optional(i.Description), Required: i.Required,
			Multiple: optional(i.Multiple), AllowOther: optional(i.AllowOther), Format: optional(api.SurveyTextFormat(i.Format)),
			Levels: optional(i.Levels), GoTo: optional(i.GoTo),
		}
		if len(i.Options) > 0 {
			options := make([]api.SurveyOption, 0, len(i.Options))
			for _, o := range i.Options {
				options = append(options, api.SurveyOption{Id: o.ID, Label: o.Label, GoTo: optional(o.GoTo)})
			}
			item.Options = &options
		}
		if len(i.Statements) > 0 {
			statements := make([]api.SurveyStatement, 0, len(i.Statements))
			for _, s := range i.Statements {
				statements = append(statements, api.SurveyStatement{Id: s.ID, Label: s.Label})
			}
			item.Statements = &statements
		}
		out = append(out, item)
	}
	return out
}

func valuesFromAPI(values []api.SurveyValue) []Value {
	out := make([]Value, 0, len(values))
	for _, v := range values {
		answer := Value{
			QuestionID: v.QuestionId, OptionIDs: value(v.OptionIds), Other: value(v.Other), Text: value(v.Text), Number: v.Number, Date: value(v.Date),
		}
		for _, s := range value(v.Statements) {
			answer.Statements = append(answer.Statements, StatementValue{StatementID: s.StatementId, OptionID: s.OptionId})
		}
		out = append(out, answer)
	}
	return out
}

func valuesToAPI(values []Value) []api.SurveyValue {
	out := make([]api.SurveyValue, 0, len(values))
	for _, v := range values {
		answer := api.SurveyValue{QuestionId: v.QuestionID, Other: optional(v.Other), Text: optional(v.Text), Number: v.Number, Date: optional(v.Date)}
		if len(v.OptionIDs) > 0 {
			answer.OptionIds = &v.OptionIDs
		}
		if len(v.Statements) > 0 {
			statements := make([]api.SurveyStatementValue, 0, len(v.Statements))
			for _, s := range v.Statements {
				statements = append(statements, api.SurveyStatementValue{StatementId: s.StatementID, OptionId: s.OptionID})
			}
			answer.Statements = &statements
		}
		out = append(out, answer)
	}
	return out
}

func questionResultToAPI(q QuestionResult) api.SurveyQuestionResult {
	out := api.SurveyQuestionResult{
		QuestionId: q.QuestionID, Answered: q.Answered, Counts: countsToAPI(q.Counts), Texts: append([]string{}, q.Texts...),
		Statements: make([]api.SurveyStatementResult, 0, len(q.Statements)), Average: q.Average, Sum: q.Sum, Score: q.Score,
	}
	for _, s := range q.Statements {
		out.Statements = append(out.Statements, api.SurveyStatementResult{Id: s.ID, Label: s.Label, Counts: countsToAPI(s.Counts)})
	}
	return out
}

func countsToAPI(counts []Count) []api.SurveyCount {
	out := make([]api.SurveyCount, 0, len(counts))
	for _, c := range counts {
		out = append(out, api.SurveyCount{Key: c.Key, Label: c.Label, Count: c.Count, AverageRank: c.AverageRank})
	}
	return out
}

func value[T any](p *T) T {
	if p == nil {
		var zero T
		return zero
	}
	return *p
}

func optional[T comparable](v T) *T {
	var zero T
	if v == zero {
		return nil
	}
	return &v
}
