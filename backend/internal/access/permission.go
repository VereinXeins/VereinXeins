package access

import (
	"fmt"
	"slices"
	"sync/atomic"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/apperr"
)

// Permission is one thing a department can be allowed to do. Packages announce theirs like app functions their manifest.
type Permission struct {
	Key, Name, Description string
	// Group is the subject the permission is listed under.
	Group string
	// AppFunction is empty for the core.
	AppFunction string
	// Standard lists the standard departments that have the permission in a new tenant.
	Standard []Department
	// Administration marks what the department for admins gets.
	Administration bool
	// Collaboration marks what an own department starts with.
	Collaboration bool
}

type Catalog []Permission

func NewCatalog(sets ...[]Permission) (Catalog, error) {
	var c Catalog
	for _, set := range sets {
		for _, p := range set {
			if p.Key == "" || p.Name == "" {
				return nil, fmt.Errorf("permission %q needs a key and a name", p.Key)
			}
			if _, known := c.Find(p.Key); known {
				return nil, fmt.Errorf("permission %q is announced twice", p.Key)
			}
			for _, d := range p.Standard {
				if !d.IsStandard() {
					return nil, fmt.Errorf("permission %q names the unknown department %q", p.Key, d)
				}
			}
			c = append(c, p)
		}
	}
	return c, nil
}

func (c Catalog) Find(key string) (Permission, bool) {
	i := slices.IndexFunc(c, func(p Permission) bool { return p.Key == key })
	if i < 0 {
		return Permission{}, false
	}
	return c[i], true
}

func (c Catalog) keys(include func(Permission) bool) []string {
	out := []string{}
	for _, p := range c {
		if include(p) {
			out = append(out, p.Key)
		}
	}
	slices.Sort(out)
	return out
}

// For leaves out what a tenant cannot use: the permissions of app functions that are switched off there.
func (c Catalog) For(appFunctions []string) Catalog {
	out := Catalog{}
	for _, p := range c {
		if p.AppFunction == "" || slices.Contains(appFunctions, p.AppFunction) {
			out = append(out, p)
		}
	}
	return out
}

func (c Catalog) Keys() []string { return c.keys(func(Permission) bool { return true }) }

func (c Catalog) StandardOf(d Department) []string {
	return c.keys(func(p Permission) bool { return slices.Contains(p.Standard, d) })
}

func (c Catalog) Administration() []string {
	return c.keys(func(p Permission) bool { return p.Administration })
}

func (c Catalog) Collaboration() []string {
	return c.keys(func(p Permission) bool { return p.Collaboration })
}

// Grant is what one active department of an account allows in a tenant.
type Grant struct {
	Department  Department
	Permissions []string
}

// Has tells whether one of the departments of p allows it.
func (p Principal) Has(permission string) bool {
	return slices.ContainsFunc(p.Grants, func(g Grant) bool { return slices.Contains(g.Permissions, permission) })
}

// HasIn is for permissions that only count for the department they come from.
func (p Principal) HasIn(d Department, permission string) bool {
	return slices.ContainsFunc(p.Grants, func(g Grant) bool { return g.Department == d && slices.Contains(g.Permissions, permission) })
}

var permissionNames atomic.Pointer[Catalog]

// ShowNames lets refusals name a permission the way people see it in the app. Checks themselves never need the catalogue.
func ShowNames(c Catalog) { permissionNames.Store(&c) }

func nameOf(permission string) string {
	if c := permissionNames.Load(); c != nil {
		if p, ok := c.Find(permission); ok {
			return p.Name
		}
	}
	return permission
}

// Require passes if a department of p has one of the permissions. The refusal names the first, which is the
// smallest that would do.
func Require(p Principal, permissions ...string) error {
	if slices.ContainsFunc(permissions, p.Has) {
		return nil
	}
	return missing(permissions[0])
}

// RequireIn is for what a department may only do for itself.
func RequireIn(p Principal, d Department, permission string) error {
	if p.HasIn(d, permission) {
		return nil
	}
	return missing(permission)
}

func missing(permission string) error {
	return apperr.Forbidden(fmt.Sprintf("Dafür fehlt dir das Recht „%s“. Admins eures Vereins können es einem deiner Ressorts geben.", nameOf(permission)))
}
