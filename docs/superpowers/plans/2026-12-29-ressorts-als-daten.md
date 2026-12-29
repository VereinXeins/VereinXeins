# Umsetzungsplan: Ressorts als Daten des Vereins (Schritt 1 aus ADR-0019)

> **Für Agents:** Umsetzen mit superpowers:executing-plans oder superpowers:subagent-driven-development, Aufgabe für Aufgabe. Tests zuerst.

**Ziel:** Jeder Verein hat seine Ressorts als Daten, kann eigene anlegen, umbenennen und deaktivieren und sie Konten zuordnen. Was jemand darf, ändert sich noch nicht.

**Architektur:** Neues Kernpaket `internal/departments` mit den Tabellen `departments` und `membership_departments`. Die zehn Standardressorts bleiben als Konstanten in `access`, weil Prozesse sie nennen; alles andere liest die Ressorts des Vereins. In der API wird `Department` vom Enum zum Schlüssel.

**Technik:** wie im Repository, keine neue Abhängigkeit.

**Vorgabe:** [ADR-0019](../../adr/0019-rechte-je-ressort.md), Abschnitte „Ressorts je Verein“ und „Umsetzung“ Punkt 1. Rechte, „Verwaltung“ und „Mitarbeit“, Ersteinrichtung und das Entfernen der Rolle Zuarbeit folgen in eigenen Plänen.

## Entscheidungen

| Thema | Festlegung |
| --- | --- |
| Schlüssel | Standardressorts behalten ihre Schlüssel (`board`, …). Eigene bekommen eine UUID v7 als Text. `surveys.surveys.department`, `processes.*` und das Protokoll speichern weiter den Schlüssel. |
| Namen | `departments.name` für alle. Standardressorts tragen den festen deutschen Namen aus `access` und lassen sich nicht umbenennen. Namen sind je Verein eindeutig, ohne Groß-/Kleinschreibung, 1 bis 60 Zeichen. |
| Zuordnung | `membership_departments` ist ab jetzt die Quelle. Die Spalte `memberships.departments` wird in dieser Version weiter mitgeschrieben, damit die vorherige Version lauffähig bleibt; ihr `CHECK` entfällt. Entfernt wird sie mit Punkt 5 des ADR. |
| Deaktiviert | Ein deaktiviertes Ressort bleibt zugeordnet, zählt aber nicht: `Principal.Departments` enthält nur aktive. Unter „Konten“ ist es als inaktiv sichtbar und nicht neu wählbar. |
| Lesen | Alle Mitglieder des Vereins lesen die Liste der Ressorts (Schlüssel, Name, Standard, aktiv), weil Umfragen, Abläufe und Konten die Namen zeigen. Ändern nur Admins. |
| Löschen | Gibt es nicht. |
| Prozesse | `processes.Definition.Validate` prüft weiter gegen die zehn Standardressorts. |
| Bestehende Vereine | Die Migration legt für jeden Verein die zehn Standardressorts an und überträgt die Zuordnungen. |
| Row-Level Security | Bei der Umsetzung geändert: `departments` und `membership_departments` sind Plattformtabellen ohne Row-Level Security wie `memberships`, weil die Anmeldung die Ressorts aller Vereine eines Kontos liest, bevor ein Mandant gesetzt ist. Die Regel unten gilt für sie nicht. |
| Vorherige Version | Bei der Umsetzung ergänzt: `departments.Reconcile` gleicht bei jedem Start ab, was die vorherige Version nach der Migration noch geschrieben hat. Damit entfällt die Lücke während des Deployments. |

## Regeln für alle Aufgaben

- `make check` ohne Fehler. `make gen` nach Änderungen an Spezifikation, Queries oder Migration.
- Zugriffe in `database.InTenant` mit Filter auf `tenant_id`. Neue Tabellen bekommen Row-Level Security wie die übrigen Mandantentabellen; `TestEveryTenantTableHasRowLevelSecurity` muss sie erfassen.
- Jede Änderung prüft und erhöht die `version`, schreibt genau einen Protokolleintrag; unveränderte Eingaben schreiben nichts.
- Bezeichner englisch, Texte deutsch. Farben nur aus dem Theme. Listen über `ListPage` und `PagedList`.

## Besonders prüfen

- Ein Admin deaktiviert ein Ressort, während jemand damit eine Umfrage startet: Der Start scheitert mit der Meldung für ein fehlendes Ressort, nicht mit 500. → Aufgabe 4
- Zwei Admins legen gleichzeitig ein Ressort mit demselben Namen an: Eines entsteht, das andere bekommt `conflict`. → Aufgabe 2
- Ein eigenes Ressort heißt wie ein Standardressort („vorstand“): abgelehnt. → Aufgabe 2
- Die vorherige Version ändert während des Deployments Ressorts eines Kontos: Nach dem Wechsel gilt die neue Tabelle. Das Fenster wird hingenommen und im PR genannt; kein Test.
- Ein Konto hat nur noch deaktivierte Ressorts: Es verhält sich überall wie ohne Ressort (Mitglieder, Umfragen, Abläufe). → Aufgabe 3

---

### Task 1: Tabellen, Standardressorts, neue Vereine

**Dateien:** `migrations/000027_departments_as_data.{up,down}.sql`, `store/queries/departments.sql`, `internal/departments/service.go`, `internal/access/department.go`, `auth/service.go`, `tenants/service.go`, `app/isolation_test.go`, `app/departments_test.go`

**Schnittstellen:**
- `access.StandardDepartments() []access.Department`, `access.StandardName(d access.Department) string`; `Department.Valid()` heißt künftig `IsStandard()`.
- `departments.CreateStandard(ctx context.Context, q *store.Queries, tenantID uuid.UUID) error`
- Tabelle `departments (tenant_id uuid, key text, name text, standard boolean, active boolean default true, version bigint default 1, created_at)`, Primärschlüssel `(tenant_id, key)`, eindeutig `(tenant_id, lower(name))`.
- Tabelle `membership_departments (tenant_id, user_id, department_key)`, Primärschlüssel alle drei, Fremdschlüssel auf `memberships (tenant_id, user_id)` und `departments (tenant_id, key)`.

- [ ] Tests: `TestNewTenantsGetTheStandardDepartments` (Ersteinrichtung und `POST /api/platform/tenants` ergeben je zehn Zeilen, `standard`, aktiv, Namen wie in `shared/format.ts` heute); `TestMigrationKeepsAssignments` (vor der Migration ein Konto mit `{board,youth}` anlegen, danach zwei Zeilen in `membership_departments`; nach dem Muster vorhandener Migrationstests, sonst über `testsupport` bis 000026 migrieren und dann weiter); Tabellen in `TestDatabaseHidesOtherTenants` und `TestDatabaseRejectsReferencesAcrossTenants` aufnehmen.
- [ ] Tests rot.
- [ ] Migration: Tabellen mit Policies wie `user_areas`; Standardressorts für alle Vereine einfügen; Zuordnungen aus `memberships.departments` übertragen; `CHECK` an `memberships.departments` entfernen. Down: Tabellen entfernen, `CHECK` nur wiederherstellen, wenn keine fremden Schlüssel in der Spalte stehen.
- [ ] `CreateStandard` in beiden Stellen aufrufen, die `q.CreateTenant` nutzen, in derselben Transaktion.
- [ ] Tests grün, `make gen-check`, Commit `feat: store departments per tenant`.

### Task 2: Ressorts lesen und verwalten

**Dateien:** `backend/api/openapi.yaml`, `internal/departments/{service,handler}.go`, `app/app.go`, `app/departments_test.go`

**Schnittstellen (API):**

| Endpunkt | operationId | Inhalt |
| --- | --- | --- |
| `GET /api/tenants/{tenantId}/departments` | `listDepartments` | `DepartmentInfo[]`: `key`, `version`, `name`, `standard`, `active`; Standard zuerst in fester Reihenfolge, dann eigene nach Name |
| `POST …/departments` | `createDepartment` | `{name}` → 201 `DepartmentInfo` |
| `PUT …/departments/{key}` | `updateDepartment` | `{version, name, active}` → `DepartmentInfo` |

- Schema `Department` wird `type: string, minLength: 1, maxLength: 40` ohne Enum. `DepartmentName`: 1 bis 60 Zeichen.
- Protokoll: `department.created`, `department.updated` mit `before`/`after` (`name`, `active`), `EntityType: "department"`.

| Fehler | Meldung |
| --- | --- |
| Name vergeben, auch gegen Standardnamen | 409 „Ein Ressort mit diesem Namen gibt es schon.“ |
| Standardressort umbenennen oder deaktivieren | 409 „Standardressorts lassen sich nicht ändern.“ |
| unbekannter Schlüssel | 404 „Ressort nicht gefunden.“ |

- [ ] Tests: `TestDepartmentsAreManagedByAdmins` (anlegen, umbenennen, deaktivieren, reaktivieren, je ein Protokolleintrag; unveränderte Eingabe schreibt nichts; alte `version` → `outdated`); `TestDepartmentsCanBeReadByAllMembers` (Zuarbeit liest, ändert nicht: 403); `TestStandardDepartmentsCannotBeChanged`; `TestDepartmentNamesAreUnique` (auch „vorstand“ und parallel zwei gleiche: einmal 201, einmal 409); fremder Verein 403, ohne Anmeldung 401.
- [ ] Tests rot, dann Spezifikation, `make gen`, Queries, Service, Handler. Eindeutigkeit über den Index; den Verstoß in `conflict` übersetzen.
- [ ] Tests grün, Commit `feat: manage the departments of a tenant`.

### Task 3: Zuordnung über die neue Tabelle

**Dateien:** `store/queries/tenants.sql`, `internal/access/access.go`, `internal/users/service.go`, `internal/devseed/*`, `app/departments_test.go`, `app/members_test.go`

**Schnittstellen:**
- `ListAccessibleTenants` liefert `departments` als aktive Schlüssel aus `membership_departments`.
- `store.SetMembershipDepartments(tenant_id, user_id, keys text[])` ersetzt die Zeilen; `users` ruft es bei Anlegen, Aufnehmen und Ändern auf und schreibt dieselben Schlüssel weiter in `memberships.departments`.
- `users.User.Departments` enthält alle zugeordneten Schlüssel, auch inaktive.

- [ ] Tests: `TestCustomDepartmentsCanBeAssigned` (eigenes Ressort zuordnen, erscheint in `me` und unter Konten); `TestUnknownDepartmentsAreRejected` (unbekannter Schlüssel und Schlüssel eines anderen Vereins: 400 „Unbekanntes Ressort.“); `TestInactiveDepartmentsDoNotCount` (zugeordnet und deaktiviert: fehlt in `me.tenants[].departments`, Mitglieder lesen gibt 403, ein Konto mit nur diesem Ressort kann es behalten, aber niemand kann es neu zuordnen: 400). Vorhandene Tests in `departments_test.go` bleiben grün.
- [ ] Tests rot, umsetzen. Die Reihenfolge der Schlüssel folgt der Liste aus Aufgabe 2; `access.SortDepartments` entfällt, wo die Abfrage sortiert.
- [ ] Tests grün, Commit `feat: assign departments from the list of the tenant`.

### Task 4: Umfragen und Abläufe mit Ressorts des Vereins

**Dateien:** `modules/surveys/{service,handler}.go`, `processes/{service,handler}.go`, `app/surveys_test.go`, `app/processes_test.go`

- Umfragen laufen für jedes aktive Ressort, das die Person hat, auch eigene. Die Prüfung bleibt `p.HasDepartment`, weil der Principal nur aktive Ressorts trägt.
- Abläufe nennen nur Standardressorts; an ihnen ändert sich nichts außer den Typen aus der API.

- [ ] Tests: `TestSurveysRunForCustomDepartments` (anlegen und starten mit eigenem Ressort); `TestSurveysOfInactiveDepartmentsCannotStart` (Entwurf anlegen, Ressort deaktivieren: Start 403 mit der heutigen Meldung, Lesen geht weiter; eine laufende Umfrage nimmt weiter Antworten an); in `processes_test.go` ein Konto mit eigenem Ressort: sieht und startet nichts.
- [ ] Tests rot, umsetzen, grün. Commit `feat: run surveys for own departments`.

### Task 5: Oberfläche

**Dateien:** `frontend/src/features/departments/{DepartmentsPage,DepartmentDialog,useDepartments}.tsx` mit Tests, `app/router.tsx`, `app/tenantPages.tsx`, `shared/format.ts`, `features/users/UserDialog.tsx`, `features/users/UsersPage.tsx`, `features/profile/OwnTenants.tsx`, `modules/surveys/*`, `processes/*`

**Schnittstellen:**
- `useDepartments(tenantId)` liefert die Liste aus `listDepartmentsOptions` und `nameOf(key): string`; unbekannte Schlüssel ergeben „Unbekanntes Ressort“. `departmentLabel` in `shared/format.ts` entfällt; kein Aufrufer bleibt.
- Route `/ressorts`, nur für Admins, Menüpunkt „Ressorts“ bei den Verwaltungsseiten in `tenantPages.tsx`.

- [ ] Tests: Liste zeigt Standardressorts mit Kennzeichen „Standard“ ohne Knöpfe und eigene mit „Umbenennen“ und „Deaktivieren“; Anlegen über Dialog, 409 zeigt die Meldung am Feld; inaktive stehen mit Text „inaktiv“ in der Liste, nicht nur blasser; `UserDialog` bietet aktive Ressorts an und zeigt ein zugeordnetes inaktives als abwählbar mit Hinweis; Nicht-Admins werden von `/ressorts` auf `/` geleitet.
- [ ] Umsetzen mit `ListPage`, `PagedList`, `usePages`, `EmptyState`, `DialogHeader`. Nach Mutationen `listDepartments`, `listUsers` und `me` invalidieren.
- [ ] In Hell und Dunkel und bei 390 px Breite ansehen.
- [ ] Tests grün, Commit `feat: manage departments in the app`.

### Task 6: Demodaten und Doku

**Dateien:** `devseed/club.go`, `devseed/devseed_test.go`, `docs/architektur.md`, `docs/berechtigungen.md`, `docs/adr/0019-rechte-je-ressort.md`, `docs/adr/README.md`

- [ ] Demodaten: ein eigenes Ressort „Festausschuss“, einem Konto zugeordnet; Test dafür.
- [ ] Doku: Tabellen und Paket in `architektur.md` (Datenmodell, Schichten, Seiten); „Ressorts“ in `berechtigungen.md` samt Matrixzeilen „Ressorts lesen“ und „Ressorts anlegen, umbenennen, (de)aktivieren“. ADR-0019 auf „angenommen, Umsetzung schrittweise“ mit dem Satz „Umgesetzt ist Punkt 1.“
- [ ] `make ci`, Ergebnis im PR nennen. Commit `docs: describe departments per tenant`.
- [ ] Nach dem Merge: Team-Gedächtnis („VereinXeins-App“, „Technischer Aufbau der App“) anpassen.
