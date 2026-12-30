# Umsetzungsplan: Seite „Ressorts & Rechte“ (Schritt 3 aus ADR-0019)

> **Für Agents:** Umsetzen mit superpowers:executing-plans oder superpowers:subagent-driven-development, Aufgabe für Aufgabe. Tests zuerst.

**Ziel:** Admins eines Vereins stellen je Ressort ein, welche Rechte es hat, setzen Standardressorts auf unseren Standard zurück und wählen für ein neues eigenes Ressort einen Vorschlag.

**Architektur:** Der Katalog bleibt im Code und wird Admins über die API gezeigt. Die Rechte eines Ressorts ändert ein eigener Endpunkt, der die `version` des Ressorts prüft und erhöht und Vorher und Nachher protokolliert. Zurücksetzen und Vorschläge füllen in der Oberfläche nur die Häkchen vor; gespeichert wird, was der Admin bestätigt.

**Technik:** wie im Repository, keine neue Abhängigkeit, keine Migration.

**Vorgabe:** [ADR-0019](../../adr/0019-rechte-je-ressort.md), Abschnitte „Standard und Vorschläge“, „Prüfung“ (letzter Punkt), „Oberfläche“ (erster Punkt) und „Umsetzung“ Punkt 3. Nicht Teil dieses Plans: Schritt in der Ersteinrichtung (Schritt 4), Schalter „Admin“ unter „Konten“ und Rolle Zuarbeit entfernen (Schritt 5).

## Entscheidungen

Der ADR legt Seite, Gruppierung, Zurücksetzen und die vier Vorschläge fest. Die folgenden Zeilen beantwortet er nicht; sie sind eigene Festlegungen und noch zu bestätigen.

| Thema | Festlegung |
| --- | --- |
| Katalog in der API | `GET …/permissions`, nur Admins: Schlüssel, Name, Beschreibung, Gruppe, Modul, Standardressorts, `administration`, `collaboration`, in der Reihenfolge des Katalogs. Rechte ausgeschalteter Module fehlen. |
| Ein Ressort lesen | `GET …/departments/{department}`, nur Admins: das Ressort, seine Rechte (ohne die ausgeschalteter Module) und die aktiven Konten darin mit Namen. |
| Rechte ändern | `PUT …/departments/{department}/permissions` mit `version` und der vollständigen Liste, nur Admins. Gilt für Standardressorts, eigene und inaktive. Unbekannte Rechte und Rechte ausgeschalteter Module: 400. Rechte ausgeschalteter Module, die gespeichert sind, bleiben unberührt. Keine Änderung: kein Eintrag, keine neue `version`. |
| Protokoll | `department.permissions_changed`, „Rechte von Ressort „X“ geändert“, mit `before`/`after` als sortierte Schlüssel. |
| Anlegen | `CreateDepartmentRequest` bekommt optional `permissions`. Fehlt das Feld (vorherige Version der Oberfläche), gilt weiter „Mitarbeit“. Eine leere Liste legt ein Ressort ohne Rechte an. |
| Vorschläge | Im Dialog „Ressort anlegen“: „Mitarbeit“ (Rechte mit `collaboration`), „Leitung“ (dazu die mit `administration`), „Wie ein Standardressort“ (mit Auswahl, Standard aus dem Katalog), „Ohne Rechte“. Vorbelegt ist „Mitarbeit“. Die Häkchen darunter lassen sich vor dem Speichern ändern. |
| Zurücksetzen | Knopf „Auf Standard zurücksetzen“ nur bei Standardressorts, setzt die Häkchen auf den Standard aus dem Katalog; gespeichert wird mit „Speichern“. Kein eigener Endpunkt. |
| Abweichung | Die Seite eines Standardressorts markiert jedes Recht, das vom Standard abweicht, und sagt oben, ob das Ressort dem Standard entspricht. Die Liste zeigt das nicht: Sie kommt aus `listDepartments`, das alle Mitglieder lesen, und soll keine Rechte tragen. |
| Seite | Menüpunkt und Titel „Ressorts & Rechte“ unter `/ressorts`; ein Ressort unter `/ressorts/$department`. Umbenennen und (De)aktivieren bleiben in der Liste. |
| Hinweise | Die Seite erklärt, dass Admins Rechte nur über ihre Ressorts haben und dass ein inaktives Ressort keine Rechte gibt. Personen werden unter „Konten“ zugeordnet; die Seite zeigt sie nur. |
| Eigene Rechte | Ein Admin kann dem eigenen Ressort Rechte nehmen. Das ist gewollt (er kann sie sich zurückgeben) und steht im Protokoll; es gibt keine Rückfrage. |

## Regeln für alle Aufgaben

- `make check` ohne Fehler. `make gen` nach Änderungen an Spezifikation oder Queries.
- Jede Änderung prüft und erhöht die `version` und schreibt genau einen Protokolleintrag.
- Bezeichner englisch, Texte deutsch. Farben nur aus dem Theme. Listen über `ListPage` und `PagedList`.
- Neue Endpunkte: Tests für Zuarbeit (403), fremden Verein (404/403) und `x-access`.

## Besonders prüfen

- Ein Recht wird einem Ressort genommen: Ein Konto darin wird ab der nächsten Anfrage abgelehnt, ohne neue Anmeldung. → Aufgabe 1
- Zwei Admins ändern dasselbe Ressort: Die zweite Änderung bekommt 409 `outdated`. → Aufgabe 1
- Modul Umfragen ist aus: `surveys.create` erscheint nicht, bleibt aber gespeichert, wenn andere Rechte geändert werden. → Aufgabe 1
- Die vorherige Oberfläche legt während des Deployments ein Ressort ohne `permissions` an: Es bekommt „Mitarbeit“. → Aufgabe 1
- Ein Admin ohne Ressort kann die Seite öffnen und Rechte ändern. → Aufgabe 1

---

### Task 1: API für Katalog, Ressort und Rechte

**Dateien:** `backend/api/openapi.yaml`, `backend/internal/store/queries/departments.sql`, `backend/internal/departments/service.go`, `handler.go`, `backend/internal/access/permission.go`, `backend/internal/app/department_permissions_test.go` (neu), `app/access_declared_test.go`

**Schnittstellen (entstehen hier):**

- `listPermissions` → `PermissionInfo[]` `{key, name, description, group, module?, standard: Department[], administration, collaboration}`
- `getDepartment` → `DepartmentDetail` `{department: DepartmentInfo, permissions: PermissionKey[], people: UserRef[]}`
- `setDepartmentPermissions` mit `SetDepartmentPermissionsRequest` `{version, permissions}` → `DepartmentDetail`
- `CreateDepartmentRequest.permissions?: PermissionKey[]`
- Go: `access.Catalog.For(modules []string) Catalog`; `departments.Service.Catalog(p)`, `Get(p, key)`, `SetPermissions(p, key, version, permissions)`, `Create(p, name, permissions *[]string)`

- [x] Tests schreiben und scheitern sehen: `TestAdminsSetPermissionsOfADepartment` (ändern, wirkt ohne neue Anmeldung, Protokoll mit Vorher/Nachher, gleiche Liste ohne Eintrag, 409, 400 bei unbekanntem Recht, 404), `TestPermissionsAreSetByAdminsOfTheTenant` (Zuarbeit 403, fremder Verein, Admin ohne Ressort darf), `TestPermissionsOfSwitchedOffModulesStay`, `TestDepartmentsStartWithTheChosenPermissions` (ohne Feld „Mitarbeit“, leer, gewählt, unbekannt 400), `TestDepartmentShowsItsPeople`
- [x] Spezifikation, `make gen`, Queries, Service, Handler
- [x] Tests grün, `x-access`-Test grün
- [x] Commit `feat: let admins set the permissions of a department`

### Task 2: Seite „Ressorts & Rechte“

**Dateien:** `frontend/src/features/departments/DepartmentPage.tsx` (neu), `PermissionChecklist.tsx` (neu), `suggestions.ts` (neu), `DepartmentsPage.tsx`, `DepartmentDialog.tsx`, `app/router.tsx`, `app/tenantPages.tsx`, Tests daneben

**Schnittstellen:** verbraucht die Operationen aus Aufgabe 1 über die generierten Optionen.

- `suggestions.ts`: `suggestionPermissions(catalog, suggestion, like?) => string[]`, `standardOf(catalog, department) => string[]`
- `PermissionChecklist({ catalog, value, onChange, standard? })`: Gruppen in Katalogreihenfolge, je Recht Häkchen, Name, Beschreibung; mit `standard` der Hinweis „weicht vom Standard ab“

- [x] Tests schreiben und scheitern sehen: Seite zeigt Rechte gruppiert und Personen; Speichern schickt `version` und Liste; Zurücksetzen stellt den Standard her; Abweichung wird gezeigt; eigenes Ressort ohne Zurücksetzen; Dialog schickt die Rechte des gewählten Vorschlags; Liste verlinkt; Menü heißt „Ressorts & Rechte“
- [x] Umsetzen
- [x] Tests, Lint, Typen grün
- [x] Commit `feat: add the page for departments and permissions`

### Task 3: Doku

**Dateien:** `docs/berechtigungen.md`, `docs/architektur.md`, `docs/adr/0019-rechte-je-ressort.md`, `docs/offene-fragen.md`, dieser Plan

- [x] Aktuellen Stand beschreiben: Rechte einstellen, Zurücksetzen, Vorschläge, neue Endpunkte; ADR „Umgesetzt sind die Punkte 1 bis 3“
- [x] `make check`
- [x] Commit `docs: describe how permissions are set`
