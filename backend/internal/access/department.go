package access

import "slices"

// Department is what a member is responsible for in a tenant. It is independent of Role:
// being an admin does not include any department.
type Department string

const (
	DepartmentBoard           Department = "board"
	DepartmentFinance         Department = "finance"
	DepartmentSports          Department = "sports"
	DepartmentYouth           Department = "youth"
	DepartmentEvents          Department = "events"
	DepartmentWorkDuties      Department = "work_duties"
	DepartmentPublicRelations Department = "public_relations"
	DepartmentMembership      Department = "membership"
	DepartmentFacilities      Department = "facilities"
	DepartmentSponsoring      Department = "sponsoring"
)

// standard lists the departments in the order people know them. Processes name only these.
var standard = []struct {
	key  Department
	name string
}{
	{DepartmentBoard, "Vorstand"}, {DepartmentFinance, "Finanzen"}, {DepartmentSports, "Sport"}, {DepartmentYouth, "Jugend"},
	{DepartmentEvents, "Veranstaltungen"}, {DepartmentWorkDuties, "Arbeitseinsätze"}, {DepartmentPublicRelations, "Öffentlichkeitsarbeit"},
	{DepartmentMembership, "Mitgliederverwaltung"}, {DepartmentFacilities, "Infrastruktur & Material"}, {DepartmentSponsoring, "Sponsoring"},
}

func StandardDepartments() []Department {
	out := make([]Department, 0, len(standard))
	for _, s := range standard {
		out = append(out, s.key)
	}
	return out
}

// StandardName is the fixed German name; it is empty for departments a tenant made itself.
func StandardName(d Department) string {
	for _, s := range standard {
		if s.key == d {
			return s.name
		}
	}
	return ""
}

func (d Department) IsStandard() bool { return StandardName(d) != "" }

// SortDepartments returns the departments once each, in the order people know them. The result is never nil.
func SortDepartments(in []Department) []Department {
	out := make([]Department, 0, len(in))
	for _, d := range StandardDepartments() {
		if slices.Contains(in, d) {
			out = append(out, d)
		}
	}
	return out
}

func DepartmentsFromStrings(in []string) []Department {
	out := make([]Department, 0, len(in))
	for _, d := range in {
		out = append(out, Department(d))
	}
	return out
}

func (p Principal) HasDepartment(d Department) bool { return slices.Contains(p.Departments, d) }
