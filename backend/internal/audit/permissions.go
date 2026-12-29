package audit

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const PermRead = "audit.read"

var Permissions = []access.Permission{{
	Key: PermRead, Name: "Protokoll lesen", Group: "Protokoll",
	Description:    "Sehen, wer im Verein wann was geändert hat.",
	Standard:       []access.Department{access.DepartmentBoard},
	Administration: true,
}}
