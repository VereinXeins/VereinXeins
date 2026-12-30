package tasks

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const (
	PermRead   = "tasks.read"
	PermCreate = "tasks.create"
	PermManage = "tasks.manage"
	PermLabels = "tasks.labels"
)

var Permissions = []access.Permission{
	{
		Key: PermRead, Name: "Aufgaben lesen", Group: "Aufgaben", AppFunction: Manifest.Key,
		Description:    "Aufgaben der eigenen Bereiche lesen und kommentieren. Verantwortete, vertretene und selbst angelegte bearbeiten.",
		Standard:       access.StandardDepartments(),
		Administration: true, Collaboration: true,
	},
	{
		Key: PermCreate, Name: "Aufgaben anlegen", Group: "Aufgaben", AppFunction: Manifest.Key,
		Description:   "Aufgaben in den eigenen Bereichen anlegen.",
		Standard:      access.StandardDepartments(),
		Collaboration: true,
	},
	{
		Key: PermManage, Name: "Alle Aufgaben verwalten", Group: "Aufgaben", AppFunction: Manifest.Key,
		Description:    "Alle Aufgaben des Vereins sehen, anlegen und bearbeiten, auch in inaktiven Bereichen.",
		Standard:       []access.Department{access.DepartmentBoard},
		Administration: true,
	},
	{
		Key: PermLabels, Name: "Labels pflegen", Group: "Aufgaben", AppFunction: Manifest.Key,
		Description: "Labels für Aufgaben anlegen, umbenennen, zusammenführen und löschen, Spalten des Boards umbenennen und verschieben, im ganzen Verein.",
		Standard:    []access.Department{access.DepartmentBoard},
	},
}
