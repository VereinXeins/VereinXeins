// Package architecture checks the boundaries between core, modules and processes described in docs/architektur.md.
package architecture

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

const (
	modulesDir    = "internal/modules/"
	processesDir  = "internal/processes/"
	queriesDir    = "internal/store/queries"
	migrationsDir = "internal/platform/database/migrations"
	jobsDir       = "internal/platform/jobs/"
	river         = "github.com/riverqueue/"
	core          = "core"
	processes     = "processes"
)

// These packages put core, modules and processes together and therefore know them all.
var wiring = []string{"cmd/", "internal/app/", "internal/devseed/"}

var (
	createTable = regexp.MustCompile(`(?i)create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_]+(?:\.[a-z_]+)?)`)
	queryName   = regexp.MustCompile(`(?m)^-- name: (\w+)`)
	sqlNoise    = regexp.MustCompile(`--[^\n]*|'[^']*'`)
	sqlName     = regexp.MustCompile(`[a-z_]+(?:\.[a-z_]+)?`)
)

func TestModuleBoundaries(t *testing.T) {
	for _, v := range violations(t, os.DirFS("../..")) {
		t.Error(v)
	}
}

func TestViolationsAreFound(t *testing.T) {
	const migration = `CREATE TABLE areas (id bigint); CREATE SCHEMA tasks; CREATE TABLE tasks.items (id bigint);
		CREATE SCHEMA booking; CREATE TABLE IF NOT EXISTS booking.slots (id bigint);
		CREATE SCHEMA jobs; CREATE TABLE jobs.river_job (id bigint);
		CREATE SCHEMA processes; CREATE TABLE processes.runs (id bigint);`
	goFile := func(imports, body string) string { return "package x\nimport " + imports + "\n" + body }

	for name, tc := range map[string]struct {
		file, content string
		want          bool
	}{
		"module uses core package":         {"internal/modules/tasks/a.go", goFile(`_ "example.org/internal/areas"`, ""), false},
		"module uses own subpackage":       {"internal/modules/tasks/a.go", goFile(`_ "example.org/internal/modules/tasks/sub"`, ""), false},
		"module uses other module":         {"internal/modules/tasks/a.go", goFile(`_ "example.org/internal/modules/booking"`, ""), true},
		"core uses module":                 {"internal/areas/a.go", goFile(`_ "example.org/internal/modules/tasks"`, ""), true},
		"wiring uses module":               {"internal/app/a.go", goFile(`_ "example.org/internal/modules/tasks"`, ""), false},
		"module queries own table":         {queriesDir + "/tasks.sql", "-- name: A :many\nSELECT i.id FROM tasks.items i WHERE i.kind = 'areas'; -- areas", false},
		"module queries core table":        {queriesDir + "/tasks.sql", "-- name: A :many\nSELECT * FROM tasks.items i, areas a", true},
		"module queries other module":      {queriesDir + "/tasks.sql", "-- name: A :exec\nDELETE FROM booking.slots", true},
		"core queries module table":        {queriesDir + "/areas.sql", "-- name: A :one\nSELECT count(*) FROM tasks.items", true},
		"module calls own query":           {"internal/modules/tasks/a.go", goFile(`"example.org/internal/store"`, "func f(q *store.Queries) { q.ListItems() }"), false},
		"module calls core query":          {"internal/modules/tasks/a.go", goFile(`"example.org/internal/store"`, "var f = func(q *store.Queries) { q.ListAreas() }"), true},
		"module opens store itself":        {"internal/modules/tasks/a.go", goFile(`"example.org/internal/store"`, "func f() { store.New(nil).ListAreas() }"), true},
		"module calls service of core":     {"internal/modules/tasks/a.go", goFile(`"example.org/internal/areas"`, "func f(s *areas.Service) { s.ListAreas() }"), false},
		"module calls query of booking":    {"internal/modules/tasks/a.go", goFile(`"example.org/internal/store"`, "func f(q *store.Queries) { q.ListSlots() }"), true},
		"process uses module":              {"internal/processes/a.go", goFile(`_ "example.org/internal/modules/tasks"`, ""), false},
		"process uses core package":        {"internal/processes/a.go", goFile(`_ "example.org/internal/areas"`, ""), false},
		"process uses own subpackage":      {"internal/processes/a.go", goFile(`_ "example.org/internal/processes/sample"`, ""), false},
		"core uses process":                {"internal/areas/a.go", goFile(`_ "example.org/internal/processes"`, ""), true},
		"module uses process":              {"internal/modules/tasks/a.go", goFile(`_ "example.org/internal/processes/sample"`, ""), true},
		"process queries own table":        {queriesDir + "/processes.sql", "-- name: A :many\nSELECT * FROM processes.runs", false},
		"process queries module table":     {queriesDir + "/processes.sql", "-- name: A :many\nSELECT * FROM tasks.items", true},
		"process queries core table":       {queriesDir + "/processes.sql", "-- name: A :many\nSELECT * FROM areas", true},
		"module queries process table":     {queriesDir + "/tasks.sql", "-- name: A :many\nSELECT * FROM processes.runs", true},
		"core queries process table":       {queriesDir + "/areas.sql", "-- name: A :many\nSELECT * FROM processes.runs", true},
		"process calls own query":          {"internal/processes/a.go", goFile(`"example.org/internal/store"`, "func f(q *store.Queries) { q.ListRuns() }"), false},
		"process calls module query":       {"internal/processes/a.go", goFile(`"example.org/internal/store"`, "func f(q *store.Queries) { q.ListItems() }"), true},
		"process calls core query":         {"internal/processes/a.go", goFile(`"example.org/internal/store"`, "func f(q *store.Queries) { q.ListAreas() }"), true},
		"core uses River":                  {"internal/areas/a.go", goFile(`_ "github.com/riverqueue/river"`, ""), true},
		"wiring uses River":                {"internal/app/a.go", goFile(`_ "github.com/riverqueue/river"`, ""), true},
		"queue uses River":                 {"internal/platform/jobs/a.go", goFile(`_ "github.com/riverqueue/river/rivertype"`, ""), false},
		"core queries table of the queue":  {queriesDir + "/areas.sql", "-- name: A :many\nSELECT * FROM jobs.river_job", true},
		"test of module uses other module": {"internal/modules/tasks/a_test.go", goFile(`_ "example.org/internal/modules/booking"`, ""), false},
	} {
		t.Run(name, func(t *testing.T) {
			project := fstest.MapFS{
				migrationsDir + "/000001_x.up.sql": {Data: []byte(migration)},
				"internal/modules/tasks/doc.go":    {Data: []byte("package tasks")},
				"internal/modules/booking/doc.go":  {Data: []byte("package booking")},
				queriesDir + "/areas.sql":          {Data: []byte("-- name: ListAreas :many\nSELECT * FROM areas")},
				queriesDir + "/tasks.sql":          {Data: []byte("-- name: ListItems :many\nSELECT * FROM tasks.items")},
				queriesDir + "/processes.sql":      {Data: []byte("-- name: ListRuns :many\nSELECT * FROM processes.runs")},
				queriesDir + "/booking.sql":        {Data: []byte("-- name: ListSlots :many\nSELECT * FROM booking.slots")},
			}
			project[tc.file] = &fstest.MapFile{Data: []byte(tc.content)}
			if got := violations(t, project); (len(got) > 0) != tc.want {
				t.Errorf("violations %v, want some: %v", got, tc.want)
			}
		})
	}
}

func violations(t *testing.T, project fs.FS) []string {
	t.Helper()
	modules := moduleNames(t, project)
	found, queryOwner := checkQueries(t, project, modules)
	return append(found, checkGoFiles(t, project, queryOwner)...)
}

func moduleNames(t *testing.T, project fs.FS) []string {
	t.Helper()
	dirs, err := fs.Glob(project, modulesDir+"*")
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(dirs))
	for _, dir := range dirs {
		names = append(names, path.Base(dir))
	}
	return names
}

// checkQueries also returns the owner of every named query.
func checkQueries(t *testing.T, project fs.FS, modules []string) (found []string, queryOwner map[string]string) {
	t.Helper()
	tableOwner := map[string]string{}
	for _, file := range glob(t, project, migrationsDir+"/*.up.sql") {
		for _, m := range createTable.FindAllStringSubmatch(read(t, project, file), -1) {
			schema, _, qualified := strings.Cut(strings.ToLower(m[1]), ".")
			if qualified {
				tableOwner[strings.ToLower(m[1])] = schema
			} else {
				tableOwner[schema] = core
			}
		}
	}

	queryOwner = map[string]string{}
	for _, file := range glob(t, project, queriesDir+"/*.sql") {
		owner := strings.TrimSuffix(path.Base(file), ".sql")
		if owner != processes && !slices.Contains(modules, owner) {
			owner = core
		}
		sql := read(t, project, file)
		for _, m := range queryName.FindAllStringSubmatch(sql, -1) {
			queryOwner[m[1]] = owner
		}
		for _, name := range sqlName.FindAllString(strings.ToLower(sqlNoise.ReplaceAllString(sql, "")), -1) {
			if o, known := tableOwner[name]; known && o != owner {
				found = append(found, fmt.Sprintf("%s: %s uses table %s of %s", file, owner, name, o))
			}
		}
	}
	return found, queryOwner
}

func checkGoFiles(t *testing.T, project fs.FS, queryOwner map[string]string) []string {
	t.Helper()
	var found []string
	err := fs.WalkDir(project, ".", func(file string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(file, ".go") || strings.HasSuffix(file, "_test.go") {
			return err
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), file, read(t, project, file), parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		usesRiver := slices.ContainsFunc(parsed.Imports, func(spec *ast.ImportSpec) bool { return strings.HasPrefix(strings.Trim(spec.Path.Value, `"`), river) })
		if usesRiver && !strings.HasPrefix(file, jobsDir) {
			found = append(found, file+": only "+jobsDir+" may use River")
		}
		isWiring := slices.ContainsFunc(wiring, func(prefix string) bool { return strings.HasPrefix(file, prefix) })
		if isWiring {
			return nil
		}
		owner := ownerOf(file)
		for _, spec := range parsed.Imports {
			if imported := ownerOf(strings.Trim(spec.Path.Value, `"`)); !mayImport(owner, imported) {
				found = append(found, fmt.Sprintf("%s: %s imports %s", file, owner, imported))
			}
		}
		if owner != core {
			for _, problem := range foreignQueries(parsed, owner, queryOwner) {
				found = append(found, file+": "+problem)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return found
}

// Processes sit on top of core and modules, which do not know them.
func mayImport(owner, imported string) bool {
	return imported == core || imported == owner || owner == processes
}

// ownerOf returns the name of the module, processes or core.
func ownerOf(p string) string {
	p = "/" + p + "/"
	if strings.Contains(p, "/"+processesDir) {
		return processes
	}
	_, rest, ok := strings.Cut(p, "/"+modulesDir)
	if !ok {
		return core
	}
	name, _, _ := strings.Cut(rest, "/")
	return name
}

// foreignQueries relies on the convention that modules and processes receive *store.Queries as a parameter, from database.InTenant.
func foreignQueries(file *ast.File, owner string, queryOwner map[string]string) []string {
	params := map[string]bool{}
	ast.Inspect(file, func(n ast.Node) bool {
		if f, ok := n.(*ast.FuncType); ok {
			for _, field := range f.Params.List {
				if pointer, ok := field.Type.(*ast.StarExpr); ok && isStore(pointer.X, "Queries") {
					for _, name := range field.Names {
						params[name.Name] = true
					}
				}
			}
		}
		return true
	})

	var found []string
	ast.Inspect(file, func(n ast.Node) bool {
		selector, ok := n.(*ast.SelectorExpr)
		if !ok {
			return true
		}
		if isStore(selector, "New") {
			found = append(found, "store.New bypasses database.InTenant")
		}
		receiver, ok := selector.X.(*ast.Ident)
		if ok && params[receiver.Name] {
			if o, known := queryOwner[selector.Sel.Name]; known && o != owner {
				found = append(found, fmt.Sprintf("%s calls query %s of %s", owner, selector.Sel.Name, o))
			}
		}
		return true
	})
	return found
}

func isStore(e ast.Expr, name string) bool {
	selector, ok := e.(*ast.SelectorExpr)
	if !ok || selector.Sel.Name != name {
		return false
	}
	pkg, ok := selector.X.(*ast.Ident)
	return ok && pkg.Name == "store"
}

func glob(t *testing.T, project fs.FS, pattern string) []string {
	t.Helper()
	files, err := fs.Glob(project, pattern)
	if err != nil || len(files) == 0 {
		t.Fatalf("no files match %s: %v", pattern, err)
	}
	return files
}

func read(t *testing.T, project fs.FS, file string) string {
	t.Helper()
	content, err := fs.ReadFile(project, file)
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}
