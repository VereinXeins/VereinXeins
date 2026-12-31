package tasks

import (
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/store"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/users"
)

// canTakeTasks tells whether the person can be in charge of tasks of the area: they have to be able to read them.
func canTakeTasks(c users.Colleague, area store.Area) bool {
	return c.CanAccess(area, PermManage) && (c.Has(PermRead) || c.Has(PermManage))
}

type inCharge struct {
	responsible, deputy *int64
	viaOffice           bool
}

func (c inCharge) includes(userID int64) bool {
	return equal(c.responsible, &userID) || equal(c.deputy, &userID)
}

// inCharge is the only place that says who is in charge, so that tasks follow their office.
func (d directory) inCharge(officeID, responsibleID, deputyID *int64) inCharge {
	// The person of a task counts before its office, because older tasks carry both.
	out := inCharge{responsible: responsibleID, deputy: deputyID}
	if officeID == nil || responsibleID != nil {
		return out
	}
	if o, ok := d.offices[*officeID]; ok {
		out.responsible, out.viaOffice = o.HolderID, true
		// A deputy stored on the task only fills the gap of an office without one.
		if o.DeputyID != nil {
			out.deputy = o.DeputyID
		}
		if equal(out.responsible, out.deputy) {
			out.deputy = nil
		}
	}
	return out
}
