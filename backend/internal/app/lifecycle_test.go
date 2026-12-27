package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/api"
)

func createArea(admin *client, name string) api.Area {
	admin.env.t.Helper()
	var area api.Area
	admin.mustDo(http.StatusCreated, "POST", "/api/areas", api.AreaInput{Name: name, Kind: api.Club}, &area)
	return area
}

func createUser(admin *client, username string, areaIDs ...int64) api.User {
	admin.env.t.Helper()
	var created api.UserWithTemporaryPassword
	admin.mustDo(http.StatusCreated, "POST", "/api/users", api.CreateUserRequest{
		Username: username, DisplayName: username, Role: api.Contributor, AreaIds: append([]int64{}, areaIDs...),
	}, &created)
	return created.User
}

func createOffice(admin *client, areaID int64, in api.OfficeInput) api.Office {
	admin.env.t.Helper()
	var office api.Office
	admin.mustDo(http.StatusCreated, "POST", fmt.Sprintf("/api/areas/%d/offices", areaID), in, &office)
	return office
}

func setActive(admin *client, u api.User, active bool) {
	admin.env.t.Helper()
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/api/users/%d", u.Id), api.UpdateUserRequest{
		DisplayName: u.DisplayName, Role: u.Role, Active: active, AreaIds: u.AreaIds,
	}, nil)
}

func listOffices(admin *client, areaID int64) map[int64]api.Office {
	admin.env.t.Helper()
	var list []api.Office
	admin.mustDo(http.StatusOK, "GET", fmt.Sprintf("/api/areas/%d/offices", areaID), nil, &list)
	byID := map[int64]api.Office{}
	for _, o := range list {
		byID[o.Id] = o
	}
	return byID
}

func auditCount(e *env, action string) int {
	e.t.Helper()
	var n int
	if err := e.pool.QueryRow(context.Background(), "SELECT count(*) FROM audit_log WHERE action = $1", action).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

// inParallel holds the row lock taken by lockSQL until all requests wait for it, then returns their status codes.
func inParallel(e *env, lockSQL string, id int64, requests ...func() int) []int {
	e.t.Helper()
	ctx := context.Background()
	tx, err := e.pool.Begin(ctx)
	if err != nil {
		e.t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, lockSQL, id); err != nil {
		e.t.Fatal(err)
	}
	results := make(chan int, len(requests))
	for _, request := range requests {
		go func() { results <- request() }()
	}
	waitForBlocked(e.t, e, len(requests))
	if err := tx.Commit(ctx); err != nil {
		e.t.Fatal(err)
	}
	statuses := make([]int, 0, len(requests))
	for range requests {
		statuses = append(statuses, <-results)
	}
	slices.Sort(statuses)
	return statuses
}

func TestParallelOfficeDeletionIsRecordedOnce(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	office := createOffice(admin, createArea(admin, "TTV").Id, api.OfficeInput{Name: "Kasse"})

	remove := func() int { return admin.do("DELETE", fmt.Sprintf("/api/offices/%d", office.Id), nil, nil) }
	got := inParallel(e, "SELECT 1 FROM offices WHERE id = $1 FOR UPDATE", office.Id, remove, remove)

	if !slices.Equal(got, []int{http.StatusNoContent, http.StatusNotFound}) {
		t.Errorf("statuses %v, want one 204 and one 404", got)
	}
	if n := auditCount(e, "office.deleted"); n != 1 {
		t.Errorf("%d deletions recorded, want 1", n)
	}
}

func TestParallelUpdatesRecordConsecutiveStates(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse"})

	for _, tc := range []struct {
		action, lockSQL string
		id              int64
		rename          func(name string) int
	}{
		{"office.updated", "SELECT 1 FROM offices WHERE id = $1 FOR UPDATE", office.Id, func(name string) int {
			return admin.do("PUT", fmt.Sprintf("/api/offices/%d", office.Id), api.OfficeInput{Name: name}, nil)
		}},
		{"area.updated", "SELECT 1 FROM areas WHERE id = $1 FOR UPDATE", area.Id, func(name string) int {
			return admin.do("PUT", fmt.Sprintf("/api/areas/%d", area.Id), api.UpdateAreaRequest{Name: name, Kind: api.Club, Active: true}, nil)
		}},
	} {
		t.Run(tc.action, func(t *testing.T) {
			got := inParallel(e, tc.lockSQL, tc.id,
				func() int { return tc.rename("Neu A") }, func() int { return tc.rename("Neu B") })
			if !slices.Equal(got, []int{http.StatusOK, http.StatusOK}) {
				t.Fatalf("statuses %v, want 200 twice", got)
			}

			rows, err := e.pool.Query(context.Background(), "SELECT details FROM audit_log WHERE action = $1 ORDER BY id", tc.action)
			if err != nil {
				t.Fatal(err)
			}
			defer rows.Close()
			type state struct{ Name string }
			var changes []struct{ Before, After state }
			for rows.Next() {
				var raw []byte
				if err := rows.Scan(&raw); err != nil {
					t.Fatal(err)
				}
				var change struct{ Before, After state }
				if err := json.Unmarshal(raw, &change); err != nil {
					t.Fatal(err)
				}
				changes = append(changes, change)
			}
			if len(changes) != 2 || changes[1].Before != changes[0].After {
				t.Fatalf("second change must start from the first one: %+v", changes)
			}
		})
	}
}

func TestUnchangedInputIsNotRecorded(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV")
	user := createUser(admin, "berta", area.Id)
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse", HolderId: &user.Id})

	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/api/areas/%d", area.Id), api.UpdateAreaRequest{Name: " TTV ", Kind: area.Kind, Active: true}, nil)
	admin.mustDo(http.StatusOK, "PUT", fmt.Sprintf("/api/offices/%d", office.Id), api.OfficeInput{Name: "Kasse", HolderId: &user.Id}, nil)
	setActive(admin, user, true)

	for _, action := range []string{"area.updated", "office.updated", "user.updated"} {
		if n := auditCount(e, action); n != 0 {
			t.Errorf("%s recorded %d times without a change", action, n)
		}
	}
}

func TestDeactivatedAccountLosesItsOffices(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV")
	berta, carl := createUser(admin, "berta"), createUser(admin, "carl")
	held := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse", HolderId: &berta.Id, DeputyId: &carl.Id})
	deputised := createOffice(admin, area.Id, api.OfficeInput{Name: "Presse", HolderId: &carl.Id, DeputyId: &berta.Id})
	unrelated := createOffice(admin, area.Id, api.OfficeInput{Name: "Jugend", HolderId: &carl.Id})

	setActive(admin, berta, false)

	offices := listOffices(admin, area.Id)
	if o := offices[held.Id]; o.Holder != nil || o.Deputy == nil || o.Deputy.Id != carl.Id {
		t.Errorf("only the holder should be cleared: %+v", o)
	}
	if o := offices[deputised.Id]; o.Deputy != nil || o.Holder == nil || o.Holder.Id != carl.Id {
		t.Errorf("only the deputy should be cleared: %+v", o)
	}
	if o := offices[unrelated.Id]; o.Holder == nil {
		t.Errorf("other offices must stay: %+v", o)
	}
	if n := auditCount(e, "office.updated"); n != 2 {
		t.Errorf("%d office changes recorded, want 2", n)
	}

	setActive(admin, berta, true)
	if o := listOffices(admin, area.Id)[held.Id]; o.Holder != nil {
		t.Errorf("reactivation must not hand back offices: %+v", o)
	}
}

func TestSavingAnInactiveAccountClearsLeftoverOffices(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV")
	berta := createUser(admin, "berta")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse", HolderId: &berta.Id})
	if _, err := e.pool.Exec(context.Background(), "UPDATE users SET active = false WHERE id = $1", berta.Id); err != nil {
		t.Fatal(err)
	}

	setActive(admin, berta, false)

	if o := listOffices(admin, area.Id)[office.Id]; o.Holder != nil {
		t.Errorf("inactive account still holds the office: %+v", o)
	}
}

func TestOfficeCannotBeGivenToAnAccountBeingDeactivated(t *testing.T) {
	e := newEnv(t)
	admin := setupAdmin(t, e)
	area := createArea(admin, "TTV")
	berta := createUser(admin, "berta")
	office := createOffice(admin, area.Id, api.OfficeInput{Name: "Kasse"})

	got := inParallel(e, "UPDATE users SET active = false WHERE id = $1", berta.Id,
		func() int {
			return admin.do("POST", fmt.Sprintf("/api/areas/%d/offices", area.Id), api.OfficeInput{Name: "Presse", HolderId: &berta.Id}, nil)
		},
		func() int {
			return admin.do("PUT", fmt.Sprintf("/api/offices/%d", office.Id), api.OfficeInput{Name: "Kasse", DeputyId: &berta.Id}, nil)
		})

	if !slices.Equal(got, []int{http.StatusBadRequest, http.StatusBadRequest}) {
		t.Errorf("statuses %v, want 400 twice", got)
	}
}
