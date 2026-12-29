# Umsetzungsplan: Rechte und Prüfungen (Schritt 2 aus ADR-0019)

> **Für Agents:** Umsetzen mit superpowers:executing-plans oder superpowers:subagent-driven-development, Aufgabe für Aufgabe. Tests zuerst.

**Ziel:** Was jemand im Verein darf, folgt aus den gespeicherten Rechten seiner Ressorts statt aus festen Regeln im Code. Einstellen lässt sich noch nichts; das kommt mit Schritt 3.

**Architektur:** Kern, Module melden ihre Rechte als `access.Permission` an; `app.go` fügt sie zum Katalog zusammen. Die Rechte je Ressort stehen in `department_permissions` und werden mit dem Konto geladen. Services prüfen mit `access.Require` und `access.RequireIn`. `RequireAdmin` bleibt für Konten, Ressorts und Ersteinrichtung.

**Technik:** wie im Repository, keine neue Abhängigkeit.

**Vorgabe:** [ADR-0019](../../adr/0019-rechte-je-ressort.md), Abschnitte „Katalog der Rechte“, „Ressort ‚Verwaltung‘“, „Was Rechte nicht ändern“, „Standard und Vorschläge“ (nur Kopieren beim Anlegen), „Prüfung“, „Übergang“ und „Umsetzung“ Punkt 2. Nicht Teil dieses Plans: Rechte ändern und zurücksetzen, die Seite „Ressorts & Rechte“, Vorschläge in der Oberfläche (Schritt 3), Ersteinrichtung (Schritt 4), Rolle Zuarbeit entfernen (Schritt 5).

## Entscheidungen

Mit „eigene Festlegung“ markierte Zeilen beantwortet der ADR nicht; sie sind am 2026-12-29 bestätigt.

| Thema | Festlegung |
| --- | --- |
| Rolle | `memberships.role` und `Role` in der API bleiben in diesem Schritt. `admin` entscheidet nur noch über Konten, Ressorts und Ersteinrichtung. |
| Katalog | Die zehn Rechte aus dem ADR mit genau dem dort genannten Standard. Jedes Fachpaket hält seine Rechte selbst (`members.Permissions`, `areas.Permissions`, `channels.Permissions`, `mail.Permissions`, `audit.Permissions`, `tasks.Permissions`, `surveys.Permissions`). Der Kern importiert weiter kein Modul. |
| Row-Level Security | **Eigene Festlegung, weicht von der früheren Empfehlung ab:** `department_permissions` ist eine Plattformtabelle ohne Row-Level Security. Der ADR lädt die Rechte mit den Mitgliedschaften, also für alle Vereine eines Kontos, bevor ein Mandant gesetzt ist; `/api/auth/me` braucht sie je Verein. Jede Abfrage filtert nach `tenant_id`, ein zusammengesetzter Fremdschlüssel bindet an `departments`. |
| Laden | **Eigene Festlegung:** `access.LoadAccount` liest die Rechte mit einer zweiten Abfrage im selben Aufruf (`ListAccessiblePermissions`), statt sie in `ListAccessibleTenants` zu verschachteln. Nur aktive Mitgliedschaften, aktive Vereine, aktive Ressorts. |
| „verwalten“ schließt ein | **Eigene Festlegung:** `members.manage` genügt auch zum Lesen der Mitglieder. `tasks.manage` genügt zum Lesen, Anlegen und Bearbeiten in allen Bereichen, auch inaktiven. Die Prüfung nennt beide Rechte ausdrücklich; es gibt keine allgemeine Vererbung. |
| „Verwaltung“ | Eigenes Ressort je Verein mit `members.read`, `members.manage`, `areas.manage`, `channels.manage`, `mailbox.manage`, `audit.read`, `tasks.read`, `tasks.manage`. Im Katalog trägt jedes dieser Rechte `Administration: true`. Das erste Admin-Konto eines neuen Vereins und alle heutigen Admins, auch deaktivierte, sind darin. |
| „Mitarbeit“ (Übergang) | Nur in Vereinen, in denen ein Zuarbeit-Konto kein aktives Ressort hat. Rechte `tasks.read`, `tasks.create`. Diese Konten werden zugeordnet. |
| Bestehende eigene Ressorts | **Eigene Festlegung:** bekommen `members.read`, `tasks.read`, `tasks.create`, `surveys.create`. Das entspricht dem, was sie heute bewirken, plus Aufgaben, die heute an der Rolle hängen. |
| Neue eigene Ressorts | **Eigene Festlegung:** bekommen beim Anlegen dieselben vier Rechte (`Collaboration: true` im Katalog), bis Schritt 3 die Auswahl bringt. Sonst wäre ein neues Ressort bis dahin wirkungslos. |
| Namenskonflikt | **Eigene Festlegung:** Heißt in einem Verein schon ein Ressort „Verwaltung“ oder „Mitarbeit“, legt die Migration „Verwaltung 2“ bzw. „Mitarbeit 2“ an. |
| Schlüssel | „Verwaltung“ und „Mitarbeit“ sind eigene Ressorts mit zufälligem Schlüssel (`gen_random_uuid()::text` in der Migration, UUID v7 im Code). Der Code erkennt sie später nicht wieder und braucht das nicht. |
| Vorherige Version | `memberships.departments` wird weiter mitgeschrieben, auch durch die Migration: `departments.Reconcile` richtet `membership_departments` bei jedem Start nach dieser Spalte aus und würde die neuen Zuordnungen sonst entfernen. |
| Vereine der vorherigen Version | **Eigene Festlegung:** `tenants.permissions_seeded` (Standard `false`). Migration und neuer Code setzen `true`. `Reconcile` gibt Vereinen mit `false` den Standard und „Verwaltung“ mit ihren Admins. Das ist kein Abgleich bestehender Rechte: Ein Verein wird genau einmal versorgt. |
| Bereiche | Zugeordnete aktive Bereiche gelten für alle, auch für Admins. Alle Bereiche, auch inaktive, sieht in der Liste, wer Admin ist (zum Zuordnen unter „Konten“) oder `areas.manage` hat. Ämter fremder Bereiche liest nur `areas.manage`. Aufgaben fremder und inaktiver Bereiche nur `tasks.manage`. |
| Übersicht | `/api/overview` zeigt je Verein die zugeordneten aktiven Bereiche, für `areas.manage` alle aktiven. |
| Unter „Konten“ | Bereiche lassen sich auch Admins zuordnen, weil sie ohne `tasks.manage` sonst keine Aufgaben sähen. |
| Endpunkte | Jede Operation unter `/api/tenants/{tenantId}/` trägt in `openapi.yaml` `x-access` mit `permission: <Schlüssel>`, `admin: true` oder `members: true` (alle Mitglieder; Eigentum, Bereich oder Vorgabe des Prozesses entscheidet). |
| Meldungen | Fehlt ein Recht: 403 mit „Dafür fehlt dir das Recht „<Name des Rechts>“. Admins eures Vereins können es einem deiner Ressorts geben.“ |
| API | `Tenant` in `/api/auth/me` bekommt `grants: [{department, permissions}]` für die aktiven Ressorts des Kontos. `departments` und `role` bleiben. Keine neuen Endpunkte. |

Bei der Umsetzung dazugekommen, noch zu bestätigen:

- **Ämter besetzen ohne Admin:** Die Liste der Konten bleibt Admins vorbehalten. Wer `areas.manage` hat, bekommt über `GET …/office-holders` die Namen der aktiven Konten, sonst nichts über sie.
- **Umfrage starten:** verlangt weiter, Mitglieder lesen zu dürfen. Ein Ressort mit nur `surveys.create` kann anlegen, aber nicht starten.
- **Neu ernannte Admins** kommen nicht von selbst in „Verwaltung“; wer das Konto anlegt, ordnet das Ressort zu. Das ändert sich frühestens mit der Seite „Ressorts & Rechte“.
- **Bereiche für Admins:** `…/areas` liefert auch Admins nur, was sie öffnen dürfen. Zum Zuordnen unter „Konten“ gibt es `GET …/assignable-areas` nur für Admins.
- **Zweiter Admin in der Ersteinrichtung:** vorbelegt mit den eigenen Ressorts des Vereins, die die anlegende Person hat (in der Regel „Verwaltung“), nicht mit Standardressorts.
- **Kanäle:** Die Seite öffnet sich mit `channels.manage` oder `mailbox.manage` und zeigt jeden Teil nur mit seinem Recht.

## Regeln für alle Aufgaben

- `make check` ohne Fehler. `make gen` nach Änderungen an Spezifikation, Queries oder Migration.
- Zugriffe auf Vereinsdaten in `database.InTenant` mit Filter auf `tenant_id`.
- Jede Änderung prüft und erhöht die `version` und schreibt genau einen Protokolleintrag.
- Ein ausgeschaltetes Modul antwortet mit 404, vor jeder Rechteprüfung.
- Eigentum bleibt: Umfragen, Abläufe und ihre Tests ändern sich nur dort, wo dieser Plan es nennt.
- Bezeichner englisch, Texte deutsch. Farben nur aus dem Theme.
- Testhelfer: `addTenant` und `addMember` in `app/tenants_test.go` legen Rechte nach Standard an und setzen Admins in „Verwaltung“, damit bestehende Tests das Verhalten des Produkts abbilden. Neuer Helfer `memberWith(e, tenant, permissions ...string) *client` legt ein eigenes Ressort mit genau diesen Rechten und ein Zuarbeit-Konto darin an.

## Besonders prüfen

- Nach der Migration startet die App neu: `Reconcile` darf die Zuordnungen zu „Verwaltung“ und „Mitarbeit“ nicht entfernen. → Aufgabe 1
- Die vorherige Version legt während des Deployments einen Verein an: Nach dem Start der neuen hat er den Standard und „Verwaltung“ mit seinem Admin, genau einmal. → Aufgabe 1
- Ein Admin ohne Ressort: verwaltet Konten und Ressorts, bekommt bei Mitgliedern, Protokoll und Kanälen 403 und sieht nur Aufgaben seiner Bereiche. → Aufgaben 2 und 3
- Ein Ressort wird deaktiviert: Seine Rechte gelten ab der nächsten Anfrage nicht mehr, ohne neue Anmeldung. → Aufgabe 2
- Wer `surveys.create` nur über Ressort A hat und auch in Ressort B ohne das Recht ist, kann für B keine Umfrage anlegen oder starten. → Aufgabe 4

---

### Task 1: Katalog, Tabelle, Übergang, Rechte am Konto

**Dateien:** `backend/internal/access/permission.go` (neu), `access/access.go`, `platform/database/migrations/000028_department_permissions.{up,down}.sql`, `store/queries/departments.sql`, `store/queries/tenants.sql`, `internal/departments/service.go`, je `Permissions` in `members`, `areas`, `channels`, `mail`, `audit`, `modules/tasks`, `modules/surveys`, `app/app.go`, `auth/service.go`, `tenants/service.go`, `api/openapi.yaml`, `auth/handler.go` (bzw. wo `Tenant` für `me` entsteht), `app/isolation_test.go`, `app/tenants_test.go`, `app/permissions_test.go` (neu), `access/permission_test.go` (neu)

**Schnittstellen (entstehen hier):**

```go
// access/permission.go
type Permission struct {
	Key, Name, Description, Group string
	Module         string       // "" für den Kern
	Standard       []Department // Standardressorts, die es nach unserem Standard haben
	Administration bool         // gehört zu „Verwaltung“
	Collaboration  bool         // gehört zum Vorschlag „Mitarbeit“
}
type Catalog []Permission
func NewCatalog(sets ...[]Permission) (Catalog, error) // Fehler bei doppeltem oder leerem Schlüssel, unbekanntem Standardressort
func (c Catalog) Find(key string) (Permission, bool)
func (c Catalog) StandardOf(d Department) []string // sortiert
func (c Catalog) Administration() []string
func (c Catalog) Collaboration() []string

type Grant struct { Department Department; Permissions []string }
// Membership und Principal bekommen: Grants []Grant
func (p Principal) Has(permission string) bool                 // in einem aktiven Ressort
func (p Principal) HasIn(d Department, permission string) bool
```

- Schlüssel als Konstanten im jeweiligen Paket: `members.PermRead = "members.read"`, `members.PermManage`, `areas.PermManage`, `channels.PermManage`, `mail.PermManage = "mailbox.manage"`, `audit.PermRead`, `tasks.PermRead`, `tasks.PermCreate`, `tasks.PermManage`, `surveys.PermCreate`. Name und Beschreibung deutsch nach der Tabelle im ADR; `Group` ist der Name des Fachgebiets („Mitglieder“, „Bereiche & Ämter“, „Kanäle“, „Protokoll“, „Aufgaben“, „Umfragen“).
- `Collaboration: true` für `members.read`, `tasks.read`, `tasks.create`, `surveys.create`.
- `departments.CreateStandard(ctx, q, tenantID, catalog) (administration access.Department, err error)`: zehn Ressorts, ihre Rechte nach Katalog, dazu „Verwaltung“; setzt `permissions_seeded`.
- `departments.Reconcile(ctx, pool, catalog)`: wie bisher, dazu Vereine mit `permissions_seeded = false` versorgen.
- Tabelle `department_permissions (tenant_id uuid, department_key text, permission text)`, Primärschlüssel alle drei, Fremdschlüssel `(tenant_id, department_key)` auf `departments` mit `ON DELETE CASCADE`.
- Query `ListAccessiblePermissions(user_id)`: Zeilen `(tenant_id, department_key, permission)`.
- API: `Grant { department: Department, permissions: PermissionKey[] }`, `PermissionKey` als `string` (1–60), `Tenant.grants` Pflichtfeld.

- [x] **Tests schreiben**
  - `access/permission_test.go`: `TestCatalogRejectsDuplicates`, `TestCatalogRejectsUnknownStandardDepartment`.
  - `TestCatalogMatchesTheDecision` (in `app`, über den Katalog aus `app.go`): genau die zehn Schlüssel; `StandardOf(board)` = `areas.manage, audit.read, channels.manage, members.manage, members.read, surveys.create, tasks.create, tasks.manage, tasks.read`; `StandardOf(membership)` = `members.manage, members.read, surveys.create, tasks.create, tasks.read`; `StandardOf(public_relations)` enthält `channels.manage`; `StandardOf(youth)` = `members.read, surveys.create, tasks.create, tasks.read`; `mailbox.manage` in keinem Standardressort; `Administration()` = die acht Rechte aus „Entscheidungen“.
  - `TestNewTenantsGetTheStandardPermissions`: Ersteinrichtung und `POST /api/platform/tenants` ergeben je Verein die Rechte nach Katalog, ein elftes Ressort „Verwaltung“ (nicht `standard`) mit `Administration()`, das erste Admin-Konto darin, `permissions_seeded`.
  - `TestMigrationGivesEveryTenantTheStandard`: bis 000027 migrieren; ein Verein mit Admin ohne Ressort, Zuarbeit mit `youth`, Zuarbeit ohne Ressort, Zuarbeit mit nur einem deaktivierten eigenen Ressort, ein aktives eigenes Ressort; weiter migrieren. Danach: Rechte der zehn = Katalog (das ist der Test aus dem ADR); Admin in „Verwaltung“; beide Zuarbeit-Konten ohne aktives Ressort in „Mitarbeit“ mit genau `tasks.create, tasks.read`; das eigene Ressort hat die vier Rechte; `memberships.departments` enthält die neuen Schlüssel. Zweiter Verein ohne solche Konten: kein „Mitarbeit“. Dritter Verein mit eigenem Ressort „Verwaltung“: bekommt „Verwaltung 2“.
  - `TestStartKeepsTheTransition`: nach der Migration `departments.Reconcile` aufrufen; Zuordnungen und Rechte unverändert.
  - `TestStartEquipsTenantsOfThePreviousRelease`: Verein per SQL wie von 000027-Code angelegt (zehn Ressorts, Admin, `permissions_seeded = false`, keine Rechte); `Reconcile` zweimal; danach Standard, eine „Verwaltung“ mit dem Admin. Dazwischen ein Recht per SQL entfernen: Der zweite Lauf stellt es nicht wieder her.
  - `TestMeListsGrants`: Zuarbeit mit `youth` und einem deaktivierten eigenen Ressort sieht in `me` genau einen Eintrag für `youth` mit dessen vier Rechten.
  - `department_permissions` in `platformTables` aufnehmen; in `TestDatabaseRejectsDepartmentsOfOtherTenants` eine Zeile mit Ressort eines anderen Vereins: abgelehnt.
- [x] **Tests rot** (`make test-backend`; erwartet: Kompilierfehler für `access.Catalog`, danach fehlende Tabelle).
- [x] **Katalog und Anmeldungen** der Pakete; `app.go` baut ihn mit `access.NewCatalog(...)` und gibt ihn an `departments`, `auth`, `tenants` und `Reconcile` in `cmd/server/main.go`.
- [x] **Migration** von Hand mit festen Listen: Tabelle; Spalte `tenants.permissions_seeded`; Standard für alle Vereine; vier Rechte für bestehende eigene Ressorts; „Verwaltung“ je Verein mit allen Admins; „Mitarbeit“ nach „Entscheidungen“; `memberships.departments` um die neuen Schlüssel ergänzen und `memberships.version` der betroffenen Zeilen erhöhen; `permissions_seeded = true`. Down: Tabelle und Spalte entfernen, Ressorts bleiben.
- [x] **Neue Vereine:** `CreateStandard` in `auth` und `tenants`; das erste Admin-Konto bekommt „Verwaltung“ in `membership_departments` und in `memberships.departments`.
- [x] **Laden:** `LoadAccount` füllt `Membership.Grants`; `Account.In` reicht sie an den `Principal`. `me` gibt `grants` aus.
- [x] **Tests grün**, `make gen-check`.
- [x] **Commit** `feat: store permissions per department`.

### Task 2: Prüfungen im Kern

**Dateien:** `access/access.go`, `members/service.go`, `areas/service.go`, `channels/service.go`, `mail/service.go`, `mail/connect.go`, `audit/audit.go`, `users/service.go`, `store/queries/tenants.sql` (`ListMemberNames`), `app/permission_checks_test.go` (neu), betroffene Tests in `app/`

**Schnittstellen:**
- Nutzt: `Principal.Has`, `Principal.HasIn`, Katalog aus Aufgabe 1.
- Entstehen:

```go
func Require(p Principal, permissions ...string) error             // eines genügt; Meldung nennt das erste
func RequireIn(p Principal, d Department, permission string) error
func AssignedAreas(ctx context.Context, q *store.Queries, p Principal) ([]store.Area, error) // zugeordnet und aktiv, auch für Admins
func RequireArea(ctx context.Context, q *store.Queries, p Principal, areaID int64, everywhere string) (store.Area, error)
// everywhere: das Recht, das alle Bereiche öffnet, auch inaktive. Sonst nur zugeordnete aktive.
// users
func (c Colleague) Has(permission string) bool                     // false für deaktivierte Konten
func (c Colleague) CanAccess(area store.Area, everywhere string) bool
```

- `access.Require` kennt den Katalog nicht. Den Namen des Rechts für die Meldung liefert eine in `app.go` gesetzte Funktion `access.SetPermissionNames(func(key string) string)`; ohne sie steht der Schlüssel in der Meldung.
- `access.VisibleAreas` entfällt.

Regeln je Stelle:

| Stelle | Vorher | Nachher |
| --- | --- | --- |
| `members`: lesen | Admin oder ein Ressort | `Require(p, members.PermRead, members.PermManage)` |
| `members`: anlegen, importieren, ändern, (de)aktivieren | Admin oder Mitgliederverwaltung | `Require(p, members.PermManage)` |
| `areas.Readable` (Liste) | Admin: alle | Admin oder `areas.manage`: alle; sonst `AssignedAreas` |
| `areas`: Bereich anlegen, ändern, (de)aktivieren; Ämter anlegen, ändern, löschen | Admin | `Require(p, areas.PermManage)` |
| `areas.ListOffices` | `RequireArea` | `RequireArea(..., areas.PermManage)` |
| `areas.Overview` | `VisibleAreas` | `areas.manage`: alle aktiven; sonst `AssignedAreas` |
| `channels`: ändern | Admin | `Require(p, channels.PermManage)` |
| `mail`: alle sechs Stellen | Admin | `Require(p, mail.PermManage)` |
| `audit`: Protokoll des Vereins | Admin | `Require(p, audit.PermRead)` |
| `users`, `departments`, `tenantsetup` | Admin | unverändert |

- [x] **Tests schreiben** in `permission_checks_test.go`, je Zeile der Tabelle mit `memberWith`: ohne das Recht 403 mit dem Namen des Rechts in der Meldung, mit dem Recht Erfolg, im anderen Verein 403 bzw. wie heute. Dazu:
  - `TestAdminsWithoutDepartmentOnlyManageAccounts`: Admin ohne Ressort: Konten und Ressorts 200; Mitglieder, Protokoll, Kanäle ändern, Postfach, Bereich anlegen 403; Liste der Bereiche zeigt alle.
  - `TestDeactivatedDepartmentsGrantNothingAtOnce`: Konto angemeldet, Ressort wird deaktiviert, nächste Anfrage 403.
  - `TestManagingMembersIncludesReading`.
  - `TestOfficesOfOtherAreasNeedTheRight`: zugeordneter Bereich lesbar, fremder nur mit `areas.manage`, inaktiver nur mit `areas.manage`.
- [x] **Tests rot** (erwartet: 200 statt 403 bzw. 403 statt 200).
- [x] **`Require`, `RequireIn`, `AssignedAreas`, `RequireArea`** in `access`; `ListMemberNames` liefert je Konto die Rechte seiner aktiven Ressorts; `Colleague.Has`, `CanAccess`.
- [x] **Stellen der Tabelle umstellen.** Aufrufer von `RequireArea` und `CanAccess` im Modul Aufgaben vorerst mit `""` als `everywhere` übersetzen, sodass dort zugeordnete Bereiche gelten und Admins über „Verwaltung“ noch nichts Zusätzliches bekommen; Aufgabe 3 setzt das Recht ein. Schlagen dadurch Tests der Aufgaben fehl, die Admins alles erlauben, in Aufgabe 3 beheben und hier im Commit nennen.
- [x] **Unter „Konten“:** Bereiche auch für Admins speichern und zurückgeben (prüfen, ob `users` sie heute verwirft; wenn ja, Test `TestAdminsKeepAssignedAreas` zuerst).
- [x] **Bestehende Tests anpassen**, wo sie „Admin darf“ meinen: über den Helfer sind Admins in „Verwaltung“; Erwartungen an Meldungen aktualisieren.
- [x] **Tests grün.**
- [x] **Commit** `feat: check permissions in the core`.

### Task 3: Prüfungen im Modul Aufgaben

**Dateien:** `modules/tasks/service.go`, `modules/tasks/details.go`, `app/tasks_test.go`, `app/permission_checks_test.go`

**Schnittstellen:** nutzt `Require`, `RequireArea(..., tasks.PermManage)`, `AssignedAreas`, `Colleague.Has`, `Colleague.CanAccess(area, tasks.PermManage)`.

| Stelle | Nachher |
| --- | --- |
| Liste, einzelne Aufgabe, kommentieren | `Require(p, tasks.PermRead, tasks.PermManage)`; sichtbare Bereiche: mit `tasks.manage` alle, sonst zugeordnete aktive |
| `/api/my-tasks` | Vereine ohne eines der beiden Rechte werden übersprungen wie Vereine ohne Modul |
| Anlegen | `Require(p, tasks.PermCreate, tasks.PermManage)` und `RequireArea(..., tasks.PermManage)`; in inaktiven Bereichen weiter nicht |
| `CanEdit` | `p.Has(tasks.PermManage)` oder angelegt, verantwortlich, vertretend |
| Verantwortlich oder Vertretung sein | aktiv und Bereich zugeordnet, oder `tasks.manage` |
| Meldung beim Bearbeiten | „…und wer alle Aufgaben verwalten darf…“ statt „…und Admins…“ |

- [x] **Tests schreiben:** `TestTasksNeedTheRightToRead` (Konto mit Bereich, ohne Recht: 403; `my-tasks` leer), `TestTasksNeedTheRightToCreate`, `TestManagingTasksCoversAllAreas` (fremder und inaktiver Bereich lesen und bearbeiten; in inaktivem nicht anlegen), `TestAdminsWithoutTheRightSeeOnlyTheirAreas`, `TestPeopleWhoManageTasksCanBeResponsibleAnywhere`, `TestSwitchedOffTasksStayNotFound` (404 auch ohne Recht).
- [x] **Tests rot.**
- [x] **Umstellen** nach der Tabelle; die Übersetzung mit `""` aus Aufgabe 2 entfernen.
- [x] **Tests grün**, alle Tests der Aufgaben.
- [x] **Commit** `feat: check permissions for tasks`.

### Task 4: Umfragen und neue eigene Ressorts

**Dateien:** `modules/surveys/service.go`, `departments/service.go`, `app/surveys_test.go`, `app/department_admin_test.go`

**Schnittstellen:** nutzt `RequireIn(p, d, surveys.PermCreate)`, `Catalog.Collaboration()`.

- `surveys.requireDepartment(p, d)` wird `access.RequireIn(p, d, PermCreate)`, an denselben Stellen (anlegen, Ressort des Entwurfs ändern, starten). Meldung: „Umfragen kannst du nur für ein Ressort anlegen, das Umfragen anlegen darf.“ Lesen, Zugriff, Erinnerungen bleiben beim Eigentum.
- `departments.Service.Create` schreibt für das neue Ressort `Collaboration()` in `department_permissions`, in derselben Transaktion; der Protokolleintrag `department.created` nennt die Rechte in `details`.

- [x] **Tests schreiben:** `TestSurveysNeedTheRightInTheirDepartment` (Fall aus „Besonders prüfen“: Recht nur über A, Umfrage für B: 403 beim Anlegen und beim Starten), `TestSurveysStillBelongToTheirOwner` (Konto mit `surveys.create` im selben Ressort sieht fremde Umfrage nicht: 404), `TestNewDepartmentsStartWithCollaboration`.
- [x] **Tests rot.**
- [x] **Umstellen.**
- [x] **Tests grün**, alle Tests der Umfragen.
- [x] **Commit** `feat: check permissions for surveys`.

### Task 5: Jeder Endpunkt sagt, wer ihn darf

**Dateien:** `backend/api/openapi.yaml`, `app/access_declared_test.go` (neu)

- `x-access` an jeder Operation unter `/api/tenants/{tenantId}/` nach „Entscheidungen“. Operationen, die je nach Fall verschiedene Rechte verlangen, nennen das Recht für den Erfolg ohne Sonderfall (`listMembers`: `members.read`). `members: true` für: Ressorts lesen, Kanäle lesen, Bereiche auflisten, Ämter lesen, alle Operationen der Umfragen außer Anlegen, alle Operationen der Abläufe. Umfrage anlegen: `permission: surveys.create`.

- [x] **Tests schreiben**
  - `TestEveryTenantEndpointDeclaresAccess`: liest die Spezifikation; jede solche Operation hat genau eine der drei Angaben; jedes genannte Recht steht im Katalog; jedes Recht des Katalogs wird von mindestens einer Operation genannt.
  - `TestDeclaredPermissionsAreEnforced`: Tabelle `operationId → gültige Anfrage`; für jede Operation mit `permission` bekommt ein Mitglied ohne Rechte 403 und ein Mitglied mit genau diesem Recht kein 403. Der Test schlägt fehl, wenn eine solche Operation in der Tabelle fehlt.
  - `TestAdminEndpointsRejectOtherMembers`: dasselbe für `admin: true` mit einem Konto, das alle Rechte hat, aber nicht Admin ist.
- [x] **Tests rot** (erwartet: fehlende Angaben).
- [x] **Angaben eintragen**, `make gen`; generierter Code darf sich dadurch nicht im Verhalten ändern.
- [x] **Tests grün.**
- [x] **Commit** `test: require an access declaration for every tenant endpoint`.

### Task 6: Oberfläche blendet nach Rechten aus

**Dateien:** `frontend/src/shared/permissions.ts` (neu) mit Test, `features/members/access.ts`, `modules/surveys/access.ts`, `modules/tasks/access.ts`, `app/tenantPages.tsx`, `app/router.tsx`, `app/DashboardPage.tsx`, `features/areas/AreasPage.tsx`, `features/channels/UsedChannels.tsx` und die Seite der Kanäle, `features/users/UserDialog.tsx`, `modules/surveys/SurveyEditorPage.tsx`, Tests daneben

**Schnittstellen:**

```ts
export const can = (tenant: Tenant, ...permissions: PermissionKey[]) => boolean;      // eines genügt
export const canIn = (tenant: Tenant, department: Department, permission: PermissionKey) => boolean;
```

| Stelle | Nachher |
| --- | --- |
| `canSeeMembers` / `canEditMembers` | `can(t, "members.read", "members.manage")` / `can(t, "members.manage")` |
| `canSeeTasks` | Modul an und `can(t, "tasks.read", "tasks.manage")`; „Aufgabe anlegen“ nur mit `tasks.create` oder `tasks.manage` |
| `canCreateSurveys` / `canStartSurvey` | ein Ressort mit `surveys.create` / `canIn(t, survey.department, "surveys.create")`; der Editor bietet nur solche Ressorts an |
| Menü „Verwaltung“ | Ersteinrichtung, Konten, Ressorts: Admin. Kanäle: `channels.manage` oder `mailbox.manage`. Protokoll: `audit.read`. Die Gruppe erscheint, sobald ein Eintrag sichtbar ist. Routen ebenso. |
| Seite der Kanäle | Kanäle ändern mit `channels.manage`, Postfach mit `mailbox.manage`; ohne das jeweilige Recht ist der Teil nicht zu sehen |
| `AreasPage`, Ämter | Bearbeiten mit `areas.manage` |
| `DashboardPage` | unbesetzte Ämter mit `areas.manage`; letzte Änderungen mit `audit.read`; Hinweis zur Ersteinrichtung weiter für Admins |
| `UserDialog` | Bereiche auch für Admins wählbar. Hilfetext für alle: „Aufgaben und Ämter dieser Bereiche sind sichtbar.“ |

- [x] **Tests schreiben:** `permissions.test.ts` (`can`, `canIn`, leere `grants`); je geänderter Stelle ein Test „ohne Recht nicht zu sehen, mit Recht zu sehen“; `tenantPages`-Test für Admin ohne Rechte (nur Konten und Ressorts) und Zuarbeit mit `audit.read` (Protokoll im Menü).
- [x] **Tests rot.**
- [x] **Umstellen.** Kein `tenant.role === "admin"` mehr außer für Konten, Ressorts, Ersteinrichtung und die Anzeige der Rolle.
- [x] **Tests grün**, `pnpm lint`, `pnpm typecheck`.
- [x] **Commit** `feat: show what the permissions allow`.

### Task 7: Demodaten, Doku, Gesamtprüfung

**Dateien:** `backend/internal/devseed/*`, `docs/berechtigungen.md`, `docs/architektur.md`, `docs/lokale-entwicklung.md`, `docs/adr/0019-rechte-je-ressort.md`, `docs/adr/README.md`, `docs/offene-fragen.md`, dieser Plan

- [x] **Demodaten:** `admin@` bleibt in „Verwaltung“ (kommt mit dem Verein) und im Vorstand; Zugangstexte in `devseed.go` und `lokale-entwicklung.md` anpassen; Test in `devseed_test.go`, dass `admin@` Mitglieder lesen kann und `zuarbeit@` das Protokoll nicht.
- [x] **`berechtigungen.md`:** Abschnitt „Rollen“ und die Matrix auf Rechte umstellen (Spalten: Recht bzw. Admin bzw. alle Mitglieder), „Verwaltung“ und „Mitarbeit“ erklären, den Satz „noch nicht umgesetzt“ ersetzen durch: Rechte gelten, einstellbar ab Schritt 3. Die Abschnitte Umfragen, Aufgaben, Abläufe nur dort ändern, wo dieser Plan Verhalten ändert.
- [x] **`architektur.md`:** Katalog, `department_permissions` als Plattformtabelle, `x-access`, „Ein neues Fachpaket anlegen“ um „Rechte anmelden“ ergänzen.
- [x] **ADR-0019:** „Umgesetzt sind Punkte 1 und 2“; die bestätigten Festlegungen aus „Entscheidungen“ in die passenden Abschnitte übernehmen (einschließen von Lesen, `permissions_seeded`, keine Row-Level Security).
- [x] **`make check`**; Ergebnis im PR nennen. Oberfläche in Hell, Dunkel und bei 390 px nur auf Wunsch im Browser prüfen, sonst im PR als offen nennen.
- [x] **Commit** `docs: describe permissions per department`.
- [x] **Im PR nennen:** Fenster während des Deployments (ein von der vorherigen Version neu angelegter Admin ist nicht in „Verwaltung“ und ordnet sich unter „Konten“ selbst zu); Zuarbeit im Vorstand und in der Öffentlichkeitsarbeit bekommt mehr als bisher (ADR, „Übergang“); Anpassung der Notizen im Team-Gedächtnis nach dem Merge.
