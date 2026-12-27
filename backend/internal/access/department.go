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

var departments = []Department{
	DepartmentBoard, DepartmentFinance, DepartmentSports, DepartmentYouth, DepartmentEvents, DepartmentWorkDuties,
	DepartmentPublicRelations, DepartmentMembership, DepartmentFacilities, DepartmentSponsoring,
}

func (d Department) Valid() bool { return slices.Contains(departments, d) }

// SortDepartments returns the departments once each, in the order people know them. The result is never nil.
func SortDepartments(in []Department) []Department {
	out := make([]Department, 0, len(in))
	for _, d := range departments {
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
