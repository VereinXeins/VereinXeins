package surveys

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const PermCreate = "surveys.create"

var Permissions = []access.Permission{{
	Key: PermCreate, Name: "Umfragen anlegen", Group: "Umfragen", AppFunction: Manifest.Key,
	Description:   "Umfragen für dieses Ressort anlegen und starten. Wer eine anlegt, ist für sie verantwortlich.",
	Standard:      access.StandardDepartments(),
	Collaboration: true,
}}
