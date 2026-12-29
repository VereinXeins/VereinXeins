package access_test

import (
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
)

func TestCatalogRejectsDuplicates(t *testing.T) {
	one := []access.Permission{{Key: "a.read", Name: "A lesen"}}
	if _, err := access.NewCatalog(one, one); err == nil {
		t.Fatal("a permission announced twice was accepted")
	}
}

func TestCatalogRejectsUnknownStandardDepartment(t *testing.T) {
	_, err := access.NewCatalog([]access.Permission{{Key: "a.read", Name: "A lesen", Standard: []access.Department{"treasurer"}}})
	if err == nil {
		t.Fatal("a standard for a department that does not exist was accepted")
	}
}

func TestCatalogListsByDepartment(t *testing.T) {
	c, err := access.NewCatalog([]access.Permission{
		{Key: "b.manage", Name: "B", Standard: []access.Department{access.DepartmentBoard}, Administration: true},
		{Key: "a.read", Name: "A", Standard: access.StandardDepartments(), Collaboration: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := c.StandardOf(access.DepartmentBoard); len(got) != 2 || got[0] != "a.read" || got[1] != "b.manage" {
		t.Fatalf("board = %v", got)
	}
	if got := c.StandardOf(access.DepartmentYouth); len(got) != 1 || got[0] != "a.read" {
		t.Fatalf("youth = %v", got)
	}
	if got := c.Administration(); len(got) != 1 || got[0] != "b.manage" {
		t.Fatalf("administration = %v", got)
	}
	if got := c.Collaboration(); len(got) != 1 || got[0] != "a.read" {
		t.Fatalf("collaboration = %v", got)
	}
}
