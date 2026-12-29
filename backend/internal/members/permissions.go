package members

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const (
	PermRead   = "members.read"
	PermManage = "members.manage"
)

var Permissions = []access.Permission{
	{
		Key: PermRead, Name: "Mitglieder lesen", Group: "Mitglieder",
		Description:    "Die Mitglieder des Vereins mit ihren Kontaktdaten sehen.",
		Standard:       access.StandardDepartments(),
		Administration: true, Collaboration: true,
	},
	{
		Key: PermManage, Name: "Mitglieder verwalten", Group: "Mitglieder",
		Description:    "Mitglieder anlegen, aus einer Datei importieren, ändern und deaktivieren. Schließt das Lesen ein.",
		Standard:       []access.Department{access.DepartmentMembership, access.DepartmentBoard},
		Administration: true,
	},
}
