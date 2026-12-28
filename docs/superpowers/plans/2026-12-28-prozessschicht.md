# Umsetzungsplan: Prozessschicht (Schritt 1 aus ADR-0017)

> **Für Agents:** Umsetzen mit superpowers:executing-plans oder superpowers:subagent-driven-development, Aufgabe für Aufgabe. Tests zuerst.

**Ziel:** Berechtigte starten einen fest beschriebenen Ablauf, die zuständigen Ressorts übernehmen und erledigen dessen Schritte, und alle Beteiligten sehen den Stand.

**Architektur:** `internal/processes` liegt über Kern und Modulen. Abläufe sind Go-Werte und werden beim Start als Schritte in den Durchgang kopiert. Danach reicht die Datenbank, um ihn zu zeigen und zu bearbeiten.

**Technik:** wie im Repository, keine neue Abhängigkeit.

**Vorgabe:** [ADR-0017](../../adr/0017-prozessschicht.md)

## Entscheidungen

| Thema | Festlegung |
| --- | --- |
| Umfang | Durchgänge, Schritte, Rechte, Seiten. Startseite, Kanäle, Aufträge und Mails folgen in eigenen PRs. |
| Angaben beim Start | Titel und Stichtag. Weitere Angaben und Ergebnisse an Schritten (JSON) entstehen mit S02, wenn klar ist, was dort gebraucht wird. |
| Bedingung | Ein Text am Schritt. Wer zuständig ist, entscheidet: „Erledigt“ oder „Trifft nicht zu“. Schritte ohne Bedingung lassen sich nicht überspringen. |
| Grüne Schritte | Werden von Hand erledigt, bis es die Funktion dafür gibt. |
| Übernehmen | Zeigt den anderen, wer sich kümmert. Es sperrt nichts: Jede Person im Ressort kann einen Schritt übernehmen, auch von einer anderen, und erledigen. |
| Reihenfolge | Ein Schritt lässt sich erst abschließen, wenn die Schritte davor erledigt sind oder entfallen. Übernehmen geht vorher. |
| Wieder öffnen | Für Versehen, durch dieselben Personen, solange kein davon abhängiger Schritt abgeschlossen ist und der Durchgang läuft. **Ergänzt ADR-0017.** |
| Abschluss | Durch die verantwortliche Person, wenn kein Schritt mehr offen ist. Abschluss und Abbruch sind endgültig. |
| Module in der Oberfläche | „Abläufe“ steht nur dann unter „Module“, wenn der Server mindestens einen Ablauf kennt. In Produktion ist das erst mit S02 so. |
| Beispielablauf | „Vereinsausflug (Beispiel)“, erfunden. Aktiv nur mit `SAMPLE_PROCESS=true`, gesetzt in `docker-compose.yml`, nie in `deploy/`. |
| Ausfall der verantwortlichen Person | Bleibt offen ([F11](../../offene-fragen.md)) und muss vor S02 geklärt sein. |

## Regeln für alle Aufgaben

- `make check` ohne Fehler. `make gen` nach Änderungen an Spezifikation, Queries oder Migration.
- Jeder Service-Aufruf beginnt mit `access.RequireModule(p, "processes")`. Fremde Durchgänge und fremde Vereine geben 404 bzw. 403 wie bei Aufgaben.
- Jede Änderung prüft und erhöht die `version` des Durchgangs, auch an Schritten, und schreibt genau einen Protokolleintrag. Darin stehen weder Titel noch Namen, nur IDs und Schrittschlüssel.
- Admins haben keine Sonderrechte.
- Bezeichner englisch, Texte deutsch. Farben nur aus dem Theme.

## Besonders prüfen

- Zwei Personen erledigen gleichzeitig denselben Schritt: Eine gewinnt, die andere bekommt `outdated`, im Protokoll steht ein Eintrag. → Aufgabe 4
- Eine Person hat beide Ressorts, prüft also ihren eigenen Schritt: abgelehnt mit verständlicher Meldung. → Aufgabe 4
- Der Stichtag wird verschoben, wenn schon Schritte erledigt sind: Nur offene Fristen rücken mit. → Aufgabe 4
- Eine Person verliert ihr Ressort bei laufendem Durchgang: Sie sieht ihn sofort nicht mehr, ihr übernommener Schritt kann von anderen übernommen werden. → Aufgabe 4
- Ein Ablauf ändert sich oder verschwindet aus dem Code: Laufende Durchgänge bleiben lesbar und bearbeitbar. → Aufgabe 3

## Dateien

| Datei | Aufgabe |
| --- | --- |
| `backend/internal/processes/definition.go` | Beschreibung eines Ablaufs und ihre Prüfung |
| `backend/internal/processes/service.go` | Starten, Lesen, Durchgang ändern |
| `backend/internal/processes/steps.go` | Aktionen an Schritten |
| `backend/internal/processes/handler.go` | Übersetzung in die API |
| `backend/internal/processes/sample/sample.go` | Beispielablauf |
| `backend/internal/store/queries/processes.sql`, Migration `000017_processes` | Datenbank |
| `frontend/src/processes/` | Seiten, Dialoge und Tests |

---

### Aufgabe 1: Grenzen der neuen Schicht

**Dateien:** `backend/internal/architecture/architecture_test.go`, `frontend/eslint.config.js`

**Ergebnis:** Besitzer `processes` neben `core` und den Modulen. Prozesse dürfen Kern und Module importieren, aber nur Queries aus `processes.sql` aufrufen und nur Tabellen aus dem Schema `processes` nennen.

- [ ] Fälle in `TestViolationsAreFound` ergänzen; `processes.sql` und Schema `processes` mit Tabelle `processes.runs` in das Testprojekt aufnehmen:

| Fall | Verstoß |
| --- | --- |
| `internal/processes/a.go` importiert `internal/modules/tasks` | nein |
| `internal/processes/a.go` importiert `internal/areas` | nein |
| `internal/areas/a.go` importiert `internal/processes` | ja |
| `internal/modules/tasks/a.go` importiert `internal/processes/sample` | ja |
| `processes.sql` liest `processes.runs` | nein |
| `processes.sql` liest `tasks.items` oder `areas` | ja |
| `tasks.sql` liest `processes.runs` | ja |
| `internal/processes/a.go` ruft `q.ListItems()` auf | ja |

- [ ] `cd backend && go test ./internal/architecture` → die neuen Fälle schlagen fehl.
- [ ] `moduleOf` durch `ownerOf(path string) string` ersetzen, das für `internal/processes/` den Wert `processes` liefert. Importregel: erlaubt sind der Kern, der eigene Besitzer und für `processes` jedes Modul.
- [ ] ESLint: `src/{api,features,shared}` und `src/modules` dürfen `/processes/` nicht importieren. Die Regel für den Kern hat schon ein Muster; beide Muster in **einen** Eintrag, weil ein zweiter den ersten überschreibt. Mit je einem absichtlich falschen Import prüfen und ihn wieder entfernen.
- [ ] Test grün, Commit `test: check the boundaries of the process layer`.

### Aufgabe 2: Beschreibung und Beispielablauf

**Dateien:** `definition.go`, `definition_test.go`, `sample/sample.go`, `sample/sample_test.go`

**Liefert:**

```go
type Light string // "red", "yellow", "green"

type Definition struct {
	Key, Name, Description string
	Version                int32
	Owner                  access.Department
	StartedBy              []access.Department
	Steps                  []Step
}

type Step struct {
	Key, Title, Instruction string
	Department access.Department // empty: the person responsible for the run
	Light      Light
	DueDays    *int     // relative to the event date
	Condition  string   // set: the step may be skipped
	After      []string // keys of earlier steps
	Checks     string   // key of the step that another person must have done
}

func (d Definition) Validate() error
```

- [ ] Tabellentest `TestInvalidDefinitionsAreFound`: Fehler bei leerem Schlüssel, Namen oder Titel, `Version` < 1, unbekanntem Ressort, leerem `StartedBy`, keinem Schritt, doppeltem Schrittschlüssel, unbekannter Ampel, `After` auf einen unbekannten, späteren oder den eigenen Schritt, `Checks` auf einen Schritt, der nicht in `After` steht oder eine Bedingung hat.
- [ ] Test rot, `Validate` umsetzen, Test grün.
- [ ] `sample.Definition` anlegen, Test `sample.Definition.Validate() == nil`. Schlüssel `sample`, Name „Vereinsausflug (Beispiel)“, verantwortlich `events`, starten dürfen `events` und `board`:

| Schlüssel | Titel | Zuständig | Ampel | Tage | Danach / prüft |
| --- | --- | --- | --- | --- | --- |
| `plan` | Ziel und Programm festlegen | `events` | rot | −42 | – |
| `costs` | Kosten schätzen | `events` | gelb | −35 | nach `plan` |
| `approval` | Kosten freigeben | `board` | gelb | −30 | nach und prüft `costs` |
| `bus` | Bus buchen | verantwortliche Person | rot | −28 | nach `approval`; Bedingung „Nur wenn ihr nicht mit eigenen Autos fahrt“ |
| `invitation` | Jugend einladen | `youth` | rot | −21 | nach `approval` |
| `accounting` | Ausflug abrechnen | `finance` | gelb | 7 | – |

- [ ] Commit `feat: describe processes in code`.

### Aufgabe 3: Durchgang starten und lesen

**Dateien:** Migration `000017_processes.{up,down}.sql`, `queries/processes.sql`, `queries/users.sql`, `users/service.go`, `openapi.yaml`, `service.go`, `handler.go`, `app/app.go`, `platform/config/config.go`, `cmd/server/main.go`, `docker-compose.yml`; Test `internal/app/processes_test.go`, `isolation_test.go`

**Datenbank** (Schema `processes`, beide Tabellen mit Row-Level Security wie in `000015_tasks`):

| Tabelle | Spalten |
| --- | --- |
| `runs` | `id uuid`, `tenant_id`, `process_key`, `process_version`, `process_name`, `owner_department`, `title`, `event_date date`, `responsible_id` (→ `memberships`), `state` (`running`, `completed`, `cancelled`), `closed_at` (genau dann gesetzt, wenn nicht `running`), `version`, `created_at`, `UNIQUE (tenant_id, id)` |
| `steps` | `id uuid`, `tenant_id`, `run_id`, `position`, `key`, `title`, `instruction`, `condition`, `department` (NULL = verantwortliche Person), `light`, `due_date`, `after_steps text[]`, `checks_step`, `state` (`open`, `done`, `skipped`), `claimed_by`, `closed_by` (beide → `memberships`), `closed_at` (genau dann gesetzt, wenn nicht `open`), `UNIQUE (run_id, key)`, `UNIQUE (run_id, position)` |

**API** (alle unter `/api/tenants/{tenantId}`):

| Endpunkt | operationId | Inhalt |
| --- | --- | --- |
| `GET /processes` | `listProcesses` | Abläufe, die ich starten darf: `key`, `name`, `description`, `unstaffedDepartments` (Ressorts mit Schritt, aber ohne aktive Person) |
| `GET /process-runs?includeClosed=` | `listProcessRuns` | `ProcessRun[]`: `id`, `version`, `processName`, `title`, `eventDate`, `state`, `responsible` (`UserRef`), `stepsClosed`, `stepsTotal`, `nextStep?` (`title`, `department?`, `dueDate?`) |
| `POST /process-runs` | `startProcessRun` | `{process, title, eventDate}` → 201 `ProcessRunDetail`; Titel 1–200 Zeichen |
| `GET /process-runs/{runId}` | `getProcessRun` | `ProcessRunDetail`: `run`, `canManage`, `steps[]` mit allen Schrittfeldern, `claimedBy?`, `closedBy?`, `closedAt?`, `canAct`, `waitingFor` (Titel offener Vorgänger), `checksOwnWork` |

`ModuleKey` bekommt den Wert `processes`.

**Liefert:**

```go
var Manifest = tenantmodules.Manifest{Key: "processes", Name: "Abläufe", Description: "Wiederkehrende Abläufe mit Schritten für die zuständigen Ressorts."}

func NewService(pool *pgxpool.Pool, definitions ...Definition) (*Service, error) // validates, rejects duplicate keys
func (s *Service) Startable(ctx context.Context, p access.Principal) ([]Startable, error)
func (s *Service) Start(ctx context.Context, p access.Principal, in StartInput) (Detail, error)
func (s *Service) List(ctx context.Context, p access.Principal, includeClosed bool) ([]Run, error)
func (s *Service) Get(ctx context.Context, p access.Principal, id uuid.UUID) (Detail, error)

// internal/users
func (c Colleague) HasDepartment(d access.Department) bool // false for inactive accounts
```

`app.Options` bekommt `Processes []processes.Definition`; `Manifest` wird nur angemeldet, wenn die Liste nicht leer ist. `config.Config` bekommt `SampleProcess bool` aus `SAMPLE_PROCESS`, Standard `false`.

- [ ] Tests schreiben. `newProcessEnv(t)` nutzt `newEnvWith` mit `sample.Definition` und legt an: `ada` (Admin ohne Ressort), `eva` und `emil` (`events`), `ben` (`board`), `jo` (`youth`), `max` (`sports`).

| Test | Prüft |
| --- | --- |
| `TestProcessesNeedTheModule` | ausgeschaltet: alle Endpunkte 404; ohne Abläufe im Server fehlt `processes` in der Modulliste |
| `TestStartingNeedsTheDepartment` | `eva`, `ben` 201; `ada`, `jo`, `max` 403; `listProcesses` ist für diese drei leer; unbekannter Ablauf 404; leerer Titel aus Leerzeichen 400 |
| `TestStartCopiesTheSteps` | sechs Schritte in Reihenfolge; Stichtag 2027-06-12 → `plan` fällig 2027-05-01, `accounting` 2027-06-19; verantwortlich ist, wer startet |
| `TestUnstaffedDepartmentsAreReported` | nur `finance`; nach Deaktivieren von `jo` auch `youth` |
| `TestRunsAreVisibleToInvolvedDepartments` | `eva`, `emil`, `ben`, `jo` sehen ihn in Liste und Detail; `ada` und `max` 404 und leere Liste; Konto eines anderen Vereins 403 |
| `TestRunOutlivesItsDefinition` | zweiter Handler auf derselben Datenbank mit einem anderen Ablauf statt `sample`: Durchgang lesbar, Name und Schritte unverändert |
| `TestDatabaseHidesOtherTenants` | um `processes.runs` und `processes.steps` erweitern |

- [ ] Tests rot, dann Migration, Queries, Spezifikation, `make gen`, Service und Handler. Sichtbarkeit steht in **einer** Query-Bedingung für Liste und Detail: verantwortlich oder `owner_department` oder ein Schritt in den eigenen Ressorts.
- [ ] Protokoll beim Start: `process.started`, „Ablauf gestartet“, Details `{process, version}`.
- [ ] Tests grün, `make gen-check`, Commit `feat: start and read process runs`.

### Aufgabe 4: Schritte erledigen, Durchgang ändern

**Dateien:** `steps.go`, `service.go`, `handler.go`, `queries/processes.sql`, `openapi.yaml`, `processes_test.go`, `audit_test.go`

| Endpunkt | operationId | Eingabe |
| --- | --- | --- |
| `PUT /process-runs/{runId}` | `updateProcessRun` | `{version, title, eventDate}` |
| `PUT /process-runs/{runId}/state` | `closeProcessRun` | `{version, state: completed \| cancelled}` |
| `POST /process-runs/{runId}/steps/{stepId}/actions` | `actOnProcessStep` | `{version, action: claim \| release \| complete \| skip \| reopen}` |

Alle antworten mit `ProcessRunDetail`.

```go
func (s *Service) Update(ctx context.Context, p access.Principal, id uuid.UUID, version int64, title string, eventDate time.Time) (Detail, error)
func (s *Service) Close(ctx context.Context, p access.Principal, id uuid.UUID, version int64, state State) (Detail, error)
func (s *Service) Act(ctx context.Context, p access.Principal, runID, stepID uuid.UUID, version int64, action Action) (Detail, error)
```

Reihenfolge der Prüfungen: Modul, sichtbar (404), Recht (403), `apperr.CheckVersion`, Zustand (409).

| Regel | Meldung |
| --- | --- |
| Schritt gehört nicht zum eigenen Ressort | „Diesen Schritt erledigt das zuständige Ressort.“ |
| Schritt gehört der verantwortlichen Person | „Diesen Schritt erledigt die verantwortliche Person.“ |
| Vorgänger offen (`complete`, `skip`) | „Vorher müssen andere Schritte abgeschlossen werden.“ |
| eigene Arbeit prüfen | „Das muss eine andere Person prüfen als die, die den Schritt davor erledigt hat.“ |
| `skip` ohne Bedingung | „Dieser Schritt kann nicht entfallen.“ |
| `reopen`, obwohl ein abhängiger Schritt abgeschlossen ist | „Ein späterer Schritt baut darauf auf und ist schon abgeschlossen.“ |
| `release`, ohne den Schritt übernommen zu haben | „Du hast diesen Schritt nicht übernommen.“ |
| Durchgang ändern ohne verantwortlich zu sein | „Das kann nur die verantwortliche Person.“ |
| Durchgang läuft nicht mehr | „Der Ablauf ist beendet.“ |
| Abschluss mit offenen Schritten | „Es sind noch Schritte offen.“ |

- [ ] Tests schreiben:

| Test | Prüft |
| --- | --- |
| `TestStepsBelongToTheirDepartment` | jede Aktion als `jo` an `plan` 403; als `max` und `ada` 404; `bus` nur für die Person, die gestartet hat |
| `TestStepsFollowTheirOrder` | `costs` vor `plan` 409, `claim` geht; nach `plan` 200 |
| `TestApprovalNeedsAnotherPerson` | `ben` bekommt zusätzlich `events`, erledigt `costs`, `approval` 403 und `checksOwnWork` ist wahr; `board` an `eva`, sie gibt frei: 200 |
| `TestOnlyConditionalStepsAreSkipped` | `bus` 200, `plan` 409 |
| `TestClaimsAreVisibleAndCanChangeHands` | `eva` übernimmt, `emil` übernimmt von ihr, `eva` kann nicht zurückgeben, aber erledigen |
| `TestReopening` | `plan` nach `costs` 409; `costs` zuerst, dann `plan` 200; nach Abbruch 409 |
| `TestMovingTheEventDate` | `plan` erledigt, Stichtag +7 Tage: `plan` behält seine Frist, alle anderen +7 |
| `TestClosingARun` | Abschluss mit offenen Schritten 409; Abbruch setzt offene auf `skipped`, erledigte bleiben; `emil` 403; danach jede Änderung 409 |
| `TestParallelCompletionIsRecordedOnce` | zwei gleichzeitige `complete` mit gleicher Version: einmal 200, einmal 409 `outdated`, ein Eintrag |
| `TestLosingTheDepartmentHidesTheRun` | `emil` übernimmt `plan`, verliert `events`: 404; `eva` übernimmt |
| `TestAuditLogStoresNoPersonNames` | um einen kompletten Durchgang erweitern; der Titel kommt nicht vor |

- [ ] Tests rot, umsetzen, Tests grün. `LockRun … FOR UPDATE` serialisiert Änderungen; jede Änderung endet mit derselben Query, die die `version` erhöht. Unveränderte Eingaben bei `Update` schreiben nichts.
- [ ] Protokoll: `process.updated`, `process.completed`, `process.cancelled`, `process.step_claimed`, `…_released`, `…_completed`, `…_skipped`, `…_reopened`; Details der Schritte `{step: <Schlüssel>}`.
- [ ] Commit `feat: work on the steps of a process run`.

### Aufgabe 5: Seite „Abläufe“

**Dateien:** `frontend/src/processes/{access.ts,queries.ts,labels.ts,ProcessRunsPage.tsx,StartRunDialog.tsx,ProcessPages.test.tsx}`, `app/router.tsx`, `app/tenantPages.tsx`

Route `/vereine/$tenantId/ablaeufe`, `?beendet=1` zeigt auch Beendete. Navigation „Abläufe“ nach „Aufgaben“, nur mit Modul.

```
Abläufe                                    [Ablauf starten]
Was läuft gerade, und wer ist dran?        ☐ Beendete zeigen
------------------------------------------------------------
Sommerausflug                     12.06.2027       2 von 6
Vereinsausflug (Beispiel) · Eva Beispiel
Als Nächstes: Kosten freigeben · Vorstand · bis 13.05.2027
------------------------------------------------------------
                                              1–1 von 1
```

- [ ] Tests: Liste zeigt Titel, Stand und nächsten Schritt; ohne startbare Abläufe fehlt der Knopf; Dialog nennt Ressorts ohne Person („Für Finanzen ist noch niemand eingetragen. Der Ablauf bleibt bei diesem Schritt stehen.“) und lässt den Start trotzdem zu; nach dem Start öffnet sich der Durchgang; ohne Modul leitet die Route auf `/` um.
- [ ] Umsetzen mit `ListPage`, `PagedList`, `usePages`, `EmptyState`, `DialogHeader`, `departmentLabel`. `useRunUpdates()` folgt `useTaskUpdates`: Antwort nur übernehmen, wenn ihre Version neuer ist, bei `outdated` neu laden.
- [ ] Tests grün, Commit `feat: list and start process runs`.

### Aufgabe 6: Seite eines Durchgangs

**Dateien:** `ProcessRunPage.tsx`, `StepCard.tsx`, `EditRunDialog.tsx`, `CloseRunDialog.tsx`, `ProcessPages.test.tsx`, `app/router.tsx` (`/ablaeufe/$runId`)

```
Sommerausflug                      [Bearbeiten] [Abbrechen] [Abschließen]
Vereinsausflug (Beispiel) · Stichtag 12.06.2027 · Eva Beispiel · 2 von 6

✓ Ziel und Programm festlegen     Veranstaltungen   erledigt von Eva, 02.05.
✓ Kosten schätzen                 Veranstaltungen   erledigt von Emil, 04.05.
○ Kosten freigeben                Vorstand          bis 13.05.2027
  Anleitung …                     [Übernehmen] [Erledigt]
○ Bus buchen                      Eva Beispiel      bis 15.05.2027
  Nur wenn ihr nicht mit eigenen Autos fahrt
  Wartet auf: Kosten freigeben
```

- [ ] Tests: Knöpfe nur bei `canAct`; wartende Schritte zeigen worauf und haben „Erledigt“ deaktiviert; „Trifft nicht zu“ nur mit Bedingung; bei `checksOwnWork` steht der Grund statt des Knopfs; „Wieder öffnen“ bei abgeschlossenen Schritten; „Abschließen“ erst ohne offene Schritte; Abbrechen fragt nach und sagt, dass es endgültig ist; `canManage` falsch: keine Knöpfe im Kopf; überfällige Schritte sind mit Text gekennzeichnet, nicht nur mit Farbe.
- [ ] Umsetzen mit `PageHeader`, `Panel`, `DueDate`-Logik über `useToday`. Ampel als Text: rot „Von Hand“, gelb „Prüfen oder entscheiden“, grün „Später automatisch“; keine Ampelfarben.
- [ ] In Hell und Dunkel und bei 390 px Breite ansehen.
- [ ] Commit `feat: show a process run with its steps`.

### Aufgabe 7: Demodaten und Doku

**Dateien:** `devseed/devseed.go`, `devseed/processes.go`, `devseed/devseed_test.go`, `cmd/seed/main.go`, `docs/architektur.md`, `docs/berechtigungen.md`, `docs/lokale-entwicklung.md`, `docs/adr/0014-…`, `docs/adr/0017-…`, `docs/adr/README.md`, `docs/offene-fragen.md`

- [ ] `devseed.Run(ctx, pool, accounts, definitions ...processes.Definition)`. `cmd/seed` übergibt `sample.Definition`, `/server seed` nichts. Test: mit Beispiel ein laufender Durchgang (Stichtag in 40 Tagen, von `bezirk@` gestartet, `plan` und `costs` erledigt); ohne Beispiel kein Durchgang und Modul aus.
- [ ] Doku: Schicht, Tabellen, Konfiguration (`SAMPLE_PROCESS`), Seiten, Rechte samt Matrix. ADR-0017 auf „angenommen, Umsetzung schrittweise“, „Wieder öffnen“ ergänzen, F10 beantworten.
- [ ] `make ci`, Ergebnis im PR nennen. Commit `docs: describe the process layer`.
- [ ] Nach dem Merge: Team-Gedächtnis („VereinXeins-App“, „Technischer Aufbau der App“) anpassen.
