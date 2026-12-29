package mail

import "github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"

const PermManage = "mailbox.manage"

// No standard department has it: the mailbox holds a password, so only the department for admins starts with it.
var Permissions = []access.Permission{{
	Key: PermManage, Name: "Postfach verwalten", Group: "Kanäle",
	Description:    "Das Postfach des Vereins einrichten, verbinden, testen und entfernen.",
	Administration: true,
}}
