package channels

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const PermManage = "channels.manage"

var Permissions = []access.Permission{{
	Key: PermManage, Name: "Kanäle verwalten", Group: "Kanäle",
	Description:    "Festlegen, über welche Kanäle der Verein Menschen erreicht, und den Hinweis dazu ändern.",
	Standard:       []access.Department{access.DepartmentBoard, access.DepartmentPublicRelations},
	Administration: true,
}}
