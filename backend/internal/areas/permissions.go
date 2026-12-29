package areas

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const PermManage = "areas.manage"

var Permissions = []access.Permission{{
	Key: PermManage, Name: "Bereiche und Ämter verwalten", Group: "Bereiche & Ämter",
	Description:    "Bereiche anlegen, ändern und deaktivieren, Ämter besetzen. Sieht alle Bereiche, auch inaktive.",
	Standard:       []access.Department{access.DepartmentBoard},
	Administration: true,
}}
