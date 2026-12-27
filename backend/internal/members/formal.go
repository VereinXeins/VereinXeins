package members

import (
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/getkin/kin-openapi/openapi3"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

var createSchema = sync.OnceValues(func() (*openapi3.Schema, error) {
	spec, err := api.GetSpec()
	if err != nil {
		return nil, fmt.Errorf("load openapi spec: %w", err)
	}
	return spec.Components.Schemas["CreateMemberRequest"].Value, nil
})

var fieldLabels = map[string]string{
	"firstName": "Vorname", "lastName": "Nachname", "email": "E-Mail-Adresse", "phone": "Telefon", "guardianName": "Elternteil",
}

// formalProblem applies the rules of CreateMemberRequest to one row of an import, where the request as a
// whole must not fail. It returns German sentences, or nothing if the row is fine.
func formalProblem(in Input) (string, error) {
	schema, err := createSchema()
	if err != nil {
		return "", err
	}
	groups := make([]any, 0, len(in.TargetGroups))
	for _, g := range in.TargetGroups {
		groups = append(groups, string(g))
	}
	body := map[string]any{"firstName": in.FirstName, "lastName": in.LastName, "targetGroups": groups}
	for name, text := range map[string]string{"email": in.Email, "phone": in.Phone, "guardianName": in.GuardianName} {
		if text != "" {
			body[name] = text
		}
	}

	var problems []string
	for _, e := range schemaErrors(schema.VisitJSON(body, openapi3.MultiErrors())) {
		problems = append(problems, describe(e))
	}
	return strings.Join(problems, " "), nil
}

func schemaErrors(err error) []error {
	var several openapi3.MultiError
	if !errors.As(err, &several) {
		if err == nil {
			return nil
		}
		return []error{err}
	}
	var out []error
	for _, e := range several {
		out = append(out, schemaErrors(e)...)
	}
	return out
}

func describe(err error) string {
	var broken *openapi3.SchemaError
	if !errors.As(err, &broken) || len(broken.JSONPointer()) == 0 {
		return "Diese Zeile ist ungültig."
	}
	field := broken.JSONPointer()[0]
	if field == "targetGroups" {
		return fmt.Sprintf("Die Zielgruppe „%v“ ist unbekannt.", broken.Value)
	}
	label := fieldLabels[field]
	switch broken.SchemaField {
	case "minLength":
		return label + " fehlt."
	case "maxLength":
		return fmt.Sprintf("%s ist zu lang (höchstens %d Zeichen).", label, *broken.Schema.MaxLength)
	default:
		return label + " ist ungültig."
	}
}
