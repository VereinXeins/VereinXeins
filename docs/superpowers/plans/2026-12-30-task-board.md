# Umsetzungsplan: Aufgaben-Board für Verein und Privat

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Ziel:** Ein Board je Verein ersetzt den Bereich „Aufgaben“; dazu kommen „Meine Vereinsaufgaben“, „Privat“ und „Jetzt dran“ auf der Startseite.

**Architektur:** Die App-Funktion „Aufgaben“ wird erweitert, nicht verdoppelt. Wer zuständig ist, ermittelt genau eine Stelle im Backend beim Lesen. Der private Raum ist ein Mandant, der im Code getrennt neben den Mitgliedschaften steht; nur die Endpunkte der Aufgaben sprechen ihn an.

**Technik:** wie im Repository, keine neue Abhängigkeit. Vier Migrationen (000037 bis 000040).

**Vorgabe:** [Entwurf Aufgaben-Board](../specs/2026-12-30-task-board-design.md) (freigegeben am 30.12.2026) und [ADR-0020](../../adr/0020-privater-raum.md). Der Entwurf beschreibt das Verhalten, dieser Plan nur, wo und wie es entsteht. Beide lesen.

## Entscheidungen

Der Entwurf beantwortet diese Punkte nicht. Es sind Festlegungen dieses Plans; beim Durchsehen bitte widersprechen.

| Thema | Festlegung |
| --- | --- |
| Erledigtes auf der persönlichen Seite | „Erledigt“ zeigt 30 Tage lang auch Aufgaben, die über ein Amt laufen, das man heute hat. Sonst verschwände eine Karte in dem Moment, in dem man sie dorthin zieht. |
| Teilschritt ohne Zuständige | Ist das Amt eines Teilschritts unbesetzt oder hat die Person keinen Zugang mehr, fällt der Schritt an die Zuständigen der Aufgabe. |
| Bereich wechseln | Gehört ein offener Teilschritt zu einem Amt des alten Bereichs, wird der Wechsel mit einer Erklärung abgelehnt. Nichts geht still verloren. |
| Häkchen in persönlichen Listen | Wer für die Aufgabe zuständig ist, sieht dort nur die Aufgabe. Vertretungen und Schrittzuständige sehen zusätzlich ihre Schritte zum Abhaken. |
| Haken entfernen | Schrittzuständige entfernen nur Haken, die sie selbst gesetzt haben, und nur solange die Aufgabe offen ist. |
| Schnell angelegt | In „Offen“ und „In Arbeit“ ist man selbst zuständig, wie heute im Formular. Eine Idee hat zunächst niemanden. |
| Schnell anlegen, wo | Im Vereinsboard und in „Privat“. Auf „Meine Vereinsaufgaben“ öffnet „+ Aufgabe“ das Formular und fragt nach dem Verein, wenn es mehrere gibt. |
| Liste | Board und Liste gibt es im Verein und in „Privat“. „Meine Vereinsaufgaben“ hat nur das Board. |
| Labels verwalten | Ein Dialog, geöffnet über den Knopf „Labels“ auf dem Board. Keine eigene Seite. Name 1 bis 40 Zeichen, höchstens 20 Labels je Aufgabe. |
| Mögliche Zuständige | Der vorhandene Endpunkt gilt künftig auch mit `tasks.read` in den eigenen Bereichen. Wer Aufgaben liest, sieht damit auch die Namen der Personen, die dort zuständig sein können. |
| Verschieben | Die Karte wechselt die Spalte, sobald der Server zugestimmt hat; bis dahin ist sie abgeblendet. |
| „Niemand zuständig“ auf der Übersicht | Zählt Offen, In Arbeit und Wartet auf, nicht Ideen. Alle sehen den Hinweis für die Bereiche, die sie sehen dürfen. |
| Alte Felder der API | `MyTask` behält seine bisherigen Felder für Browserfenster, die beim Deployment noch offen sind. Entfernen in einem späteren PR. |

## Global Constraints

- Branch `feat/task-board`, ein Pull Request. Kein Merge ohne Freigabe des Auftraggebers; ADR-0020 gilt erst als angenommen, wenn das Team zustimmt; live geht es nach Entscheidung des Auftraggebers vom 31.12.2026 schon vorher.
- Das Repository ist öffentlich: nur erfundene Namen in Code, Tests, Commits und PR.
- Bezeichner, Commits und PR englisch; Oberfläche, Fehlermeldungen und Doku deutsch.
- API zuerst in `backend/api/openapi.yaml`, dann `make gen`. Generierten Code nie von Hand ändern.
- Jeder Vereinszugriff in `database.InTenant` oder `InTenantSnapshot`; jede Änderung prüft und erhöht die `version` und schreibt genau einen `audit.Record` ohne Titel, Labelnamen oder Texte.
- Migrationen laufen auch mit der vorherigen Version. Vorhandene Migrationen nie ändern.
- `appfunctions/tasks` importiert keine andere App-Funktion und fragt keine Kerntabellen ab; Ämter und Personen kommen über `areas` und `users`.
- Jede neue Vereinsoperation trägt `x-access` und bekommt eine Zeile in `sampleRequests` (`app/access_declared_test.go`).
- Farben nur Navy, Weiß, Gold über das Theme, Hell und Dunkel. Labels ohne eigene Farbe.
- Alles mit Tastatur und bei 360 px Breite bedienbar. Keine Drag-and-drop-Bibliothek.
- Verhalten, Rechte und Datenmodell in derselben Aufgabe in `docs/` nachziehen.

## Review Focus

- Zwei Personen verschieben dieselbe Karte: Die zweite bekommt eine Meldung, und die Karte steht dort, wo die erste sie abgelegt hat. → Aufgabe 7
- Ein altes, noch offenes Browserfenster hakt einen Teilschritt ab: Zuständige und Frist des Schritts bleiben erhalten. → Aufgabe 3
- Ein Amt wird frei, während Aufgaben und Teilschritte daran hängen: Sie tauchen unter „Niemand zuständig“ oder bei den Zuständigen der Aufgabe auf. → Aufgaben 1 und 3
- Ein Link enthält ein inzwischen gelöschtes Label oder einen unbekannten Wert: Die Seite öffnet sich, der Filter wird ignoriert. → Aufgabe 6
- Der private Raum entsteht, aber das Speichern der ersten Aufgabe scheitert: Ein zweiter Versuch klappt, die Eingabe ist noch da, es gibt nur einen Raum. → Aufgaben 8 und 9

## Dateien

| Datei | Aufgabe |
| --- | --- |
| `backend/internal/appfunctions/tasks/incharge.go` (neu) | Einzige Stelle, die Zuständige von Aufgaben und Teilschritten ermittelt |
| `backend/internal/appfunctions/tasks/mine.go` (neu) | Eigene Aufgaben über alle Vereine, bisher in `service.go` |
| `backend/internal/appfunctions/tasks/labels.go` (neu) | Labels pflegen und zuordnen |
| `backend/internal/privatespace/{service,handler}.go` (neu) | Privaten Raum anlegen, Kern |
| `frontend/src/appfunctions/tasks/space.tsx` (neu) | In welchem Raum (Verein oder Privat) eine Komponente arbeitet |
| `frontend/src/appfunctions/tasks/{Board,TaskCard,QuickAdd,LabelsDialog,AssigneeSelect}.tsx`, `useMoveTask.tsx`, `columns.ts` (neu) | Board und Bausteine |
| `frontend/src/appfunctions/tasks/PrivatePage.tsx` (neu) | Seite „Privat“ |
| `frontend/src/app/{MyWorkPage,NextUpPanel}.tsx` (neu) | „Meine Vereinsaufgaben“ und „Jetzt dran“; in `app/`, weil sie Aufgaben und Prozesse zusammenführen |
| entfallen | `app/MyTasksPage.tsx`, `app/TodoPanel.tsx`, `TasksFrame` in `TasksPage.tsx` |

---

### Task 0: Arbeitsumgebung

- [ ] Go (Version aus `backend/go.mod`) und pnpm 11.5.0 installieren: `brew install go`, `npm install -g pnpm@11.5.0`, dann `cd frontend && pnpm install --frozen-lockfile`
- [ ] `make check` auf dem unveränderten Branch. Erwartet: ohne Fehler. Schlägt etwas fehl, zuerst klären, damit später klar ist, was von uns kommt.

### Task 1: Zuständigkeit über Ämter und Status „Idee“ (Backend)

**Dateien:** Migration `000037_task_ideas`, `openapi.yaml`, `store/queries/{tasks,areas}.sql`, `areas/service.go`, `appfunctions/tasks/{incharge,mine,service,details,handler}.go`, Tests `app/task_offices_test.go` (neu), `app/tasks_test.go`, `app/module_permissions_test.go`, `devseed/devseed_test.go` (Aufruf von `Mine`)

**Schnittstellen (entstehen hier):**

- `areas.Offices(ctx, q, p) ([]store.ListTenantOfficesRow, error)` ersetzt `OfficeNames`; Zeile: `ID, AreaID, Name, HolderID, DeputyID`
- `func canTakeTasks(c users.Colleague, area store.Area) bool`: `CanAccess(area, PermManage)` **und** `Has(PermRead)` oder `Has(PermManage)`. Ersetzt `CanAccess` in `Assignees`, `checkReferences` und `directory.person`
- `func (d directory) inCharge(officeID, responsibleID, deputyID *int64) inCharge` mit `type inCharge struct { responsible, deputy *int64; viaOffice bool }`
- `Mine(ctx, a access.Account, opts MineOptions) ([]OwnTask, error)`, `type MineOptions struct { DueFrom, DueTo, ClosedSince *time.Time }`, `OwnTask` bekommt `Role`
- API: `TaskStatus` + `idea`; `TaskInput.status?: NewTaskStatus` (`idea|open|in_progress`, ohne Angabe `open`); `Task.officeInCharge: boolean` (Pflicht); `closedSince?: date` an `listTasks` und `listMyTasks`; `MyTask` + `task: Task`, `role: responsible|deputy`

Regel für `inCharge`, die einzige im Code:

```go
// The person of a task counts before its office, because older tasks carry both.
out := inCharge{responsible: responsibleID, deputy: deputyID}
if o, ok := d.offices[value(officeID)]; ok && responsibleID == nil {
	out.responsible, out.viaOffice = o.HolderID, true
	if deputyID == nil {
		out.deputy = o.DeputyID
	}
	if equal(out.responsible, out.deputy) {
		out.deputy = nil
	}
}
```

Bei abgeschlossenen Aufgaben mit `viaOffice` bleiben `Responsible` und `Deputy` in der Antwort leer; `CanEdit` und `Mine` rechnen weiter mit `inCharge`. `Mine` filtert in Go über `inCharge` (Quelle: `ListTasks`), `ListOpenTasksOfPerson` entfällt, damit die Regel nicht ein zweites Mal in SQL steht.

- [ ] **Tests schreiben** (`task_offices_test.go`, Grundlage `newTaskEnv`):
  - `TestTasksFollowTheOffice`: Amt mit Inhaber zoe, Vertretung max; Aufgabe nur mit `officeId`. `myTasks(zoe)` hat sie mit `role=responsible`, `myTasks(max)` mit `role=deputy`, beide `canEdit`. Amt auf Inhaber max umstellen: bei zoe weg, bei max `responsible`; Version der Aufgabe unverändert.
  - `TestPersonCountsBeforeOffice`: Amt (zoe) und `responsibleId` max: nur max hat sie, `officeInCharge=false`.
  - `TestVacantOffice`: Amt ohne Personen: `responsible` und `deputy` fehlen, `officeInCharge=true`.
  - `TestClosedTasksNameOnlyTheOffice`: erledigt: `office` da, `responsible` fehlt; der Inhaber kann sie wieder öffnen; `/api/my-tasks` ohne `closedSince` liefert sie nicht, mit gestrigem Datum schon.
  - `TestPeopleInChargeNeedTheRightToRead`: Konto im Bereich ohne `tasks.read`: fehlt in `task-assignees`, als `responsibleId` 400 `invalid`, als Amtsinhaber `hasAccess=false`.
  - `TestReadersMayChooseAssignees`: mit `tasks.read` im eigenen Bereich 200, im fremden 403.
  - `TestIdeas`: anlegen mit `status=idea`; nach `open` und zurück; ohne `status` entsteht `open`; `status=done` beim Anlegen 400; `listTasks?closedSince=` liefert offene und seit dem Tag abgeschlossene.
- [ ] Laufen lassen: `docker compose up -d --wait db`, dann `cd backend && TEST_DATABASE_URL='postgres://ehrenamt:ehrenamt@localhost:55432/postgres?sslmode=disable' go test ./internal/app -run 'Office|Idea|Assignees|InCharge'`. Erwartet: Fehler beim Übersetzen (Felder fehlen). In den folgenden Aufgaben ebenso, `-run` mit den dort genannten Testnamen.
- [ ] Migration 000037: `tasks_status_check` neu mit `'idea'`; down setzt `idea` auf `open` zurück und stellt die alte Liste her
- [ ] Spezifikation, Queries (`ListTenantOffices`, `ListTasks` mit `closed_since`, `CreateTask` mit `status`), `make gen`
- [ ] `incharge.go`, `mine.go`, Service und Handler umsetzen. `listTaskAssignees`: `x-access: [tasks.read, tasks.create, tasks.manage]`; die Zeile für den Endpunkt in `TestTasksNeedTheRightToCreate` entfällt.
- [ ] Alle Backend-Tests grün: `make test-backend`
- [ ] Doku: `architektur.md` (Abschnitt „Aufgaben“, API-Tabelle), `berechtigungen.md` (Abschnitt „Aufgaben“, Matrix)
- [ ] Commit `feat: assign tasks to offices and collect ideas`

### Task 2: Zuständigkeit und Idee in der Oberfläche

**Dateien:** `appfunctions/tasks/{TaskDialog,AssigneeSelect,TaskPage,TaskList,StatusChip}.tsx`, `labels.ts`, `filters.ts`, `access.ts`, Tests `TaskPages.test.tsx`, `labels.test.ts`

**Schnittstellen (entstehen hier):**

- `type Assignee = { kind: "office" | "person"; id: number } | undefined`
- `AssigneeSelect({ label, value: Assignee, offices: Office[], people: UserRef[], none: string, onChange, helperText? })`: eine Auswahl mit den Gruppen „Ämter“ und „Personen“
- `isUnassigned(task: Task): boolean` in `access.ts`: weder `responsible` noch `deputy` mit `hasAccess`
- `inChargeLabel(task: Task): string` in `labels.ts`: „Jugendleitung · Kim“, „Jugendleitung · Amt unbesetzt“, „Kim“, „Kim (Vertretung)“, „Kim (kein Zugang)“, „Niemand zuständig“; bei abgeschlossenen nur „Jugendleitung“

- [ ] **Tests schreiben:** Auswahl eines Amts schickt `officeId` ohne `responsibleId` und `deputyId`, und das Feld „Vertretung“ verschwindet; Auswahl einer Person schickt keine `officeId`; Aufgabe mit Amt **und** Person zeigt „Zuständig ist Kim, nicht das Amt. Bei einem Amtswechsel bleibt die Aufgabe bei Kim.“ mit Knopf „Auf das Amt umstellen“, und Speichern ohne Umstellung lässt beides unverändert; Filter `person=niemand` nutzt `isUnassigned`; alle Texte von `inChargeLabel`; Status heißen „Idee“ und „Wartet auf“
- [ ] Laufen lassen: `cd frontend && pnpm test TaskPages labels`. Erwartet: neue Tests rot.
- [ ] Umsetzen. `statusLabel`: `idea: "Idee"` an erster Stelle, `waiting: "Wartet auf"`.
- [ ] `pnpm lint && pnpm typecheck && pnpm test` grün
- [ ] Commit `feat: choose an office or a person for a task`

### Task 3: Teilschritte mit Zuständigen und Frist (Backend)

**Dateien:** Migration `000038_step_assignment`, `openapi.yaml`, `tasks.sql`, `appfunctions/tasks/{steps,incharge,mine,details,handler,service}.go`, `devseed/tasks.go`, Test `app/task_steps_test.go` (neu)

**Schnittstellen:** nutzt `inCharge` und `canTakeTasks`. Entstehen hier:

- Spalten `tasks.steps`: `office_id bigint`, `responsible_id bigint`, `due_date date`; Fremdschlüssel wie bei `tasks.tasks`; `CHECK (office_id IS NULL OR responsible_id IS NULL)`; Index `(tenant_id, office_id)`
- Go: `type StepInput struct { Title string; Done bool; Assignment *Assignment }`, `type Assignment struct { OfficeID, ResponsibleID *int64; DueDate *time.Time }`; `AddStep(ctx, p, id, version, StepInput)`, `UpdateStep(ctx, p, id, stepID, version, StepInput)`
- API: `TaskStepAssignment {officeId?, responsibleId?, dueDate?}` als optionales `assignment` in `AddTaskStepRequest` und `UpdateTaskStepRequest`. **Fehlt es, bleibt alles, wie es ist.** `TaskStep` + `office?`, `responsible?: TaskPerson`, `deputy?: TaskPerson`, `dueDate?`, `canCheck: boolean`
- `MyTask`: `role` + `step`; `ownSteps: TaskStep[]`; `nextDue?: date`. Sortiert wird nach `nextDue`, dann Priorität.

`ownSteps` enthält offene Schritte, die (a) eigene Zuständige haben und dem Konto gehören oder (b) keine wirksamen eigenen Zuständigen, aber eine Frist haben, wenn das Konto für die Aufgabe zuständig ist oder vertritt. `role` ist die stärkste zutreffende Rolle in der Reihenfolge `responsible`, `deputy`, `step`. `nextDue` ist die früheste Frist aus `ownSteps` und, außer bei `step`, der Aufgabe. `dueFrom` und `dueTo` prüfen `nextDue`.

- [ ] **Tests schreiben:**
  - `TestStepsBelongToPeople`: Schritt für max in einer Aufgabe von zoe: max hat einen Eintrag mit `role=step` und genau diesem Schritt; hakt ab (200, `doneBy` max, Aufgabe „In Arbeit“) und entfernt den eigenen Haken; 403 beim Umbenennen, bei anderer `assignment`, bei fremdem Schritt, bei einem Haken von zoe und bei erledigter Aufgabe.
  - `TestStepsFollowTheOffice`: wie `TestTasksFollowTheOffice`; wird das Amt frei, erscheint der Schritt mit Frist bei zoe.
  - `TestOneEntryPerTask`: drei Schritte für max ergeben einen Eintrag mit drei `ownSteps` und der frühesten Frist als `nextDue`; ist max zugleich Vertretung der Aufgabe, bleibt es ein Eintrag mit `role=deputy`.
  - `TestStepDatesCountWithoutPerson`: Schritt nur mit Frist: steht bei zoe in `ownSteps`.
  - `TestOldClientsKeepStepAssignments`: `UpdateTaskStepRequest` ohne `assignment` ändert `done`, Person und Frist bleiben.
  - `TestStepOfficesBlockMoving`: Bereichswechsel mit offenem Schritt eines alten Amts: 400 „Der Teilschritt „…“ gehört zu einem Amt eines anderen Bereichs. Bitte ordne ihn zuerst neu zu.“; mit erledigtem Schritt 200.
  - Amt mit Teilschritt löschen: 409. Amt aus fremdem Bereich, Person ohne Zugang, Amt und Person zugleich: 400.
- [ ] Rot sehen, dann Migration, Spezifikation, `make gen`, Umsetzung. `UpdateStep` läuft über `locked` statt `change` und prüft die Befugnis selbst.
- [ ] `make test-backend` grün, auch `TestTaskAuditHasNoTexts`
- [ ] Doku wie in Task 1, dazu `tasks.steps` im Datenmodell
- [ ] Commit `feat: give steps their own person and due date`

### Task 4: Teilschritte in der Oberfläche

**Dateien:** `appfunctions/tasks/{StepsPanel,StepEditor}.tsx` (`StepEditor` wird eine eigene Datei), `TaskPages.test.tsx`

- [ ] **Tests schreiben:** „Teilschritte ändern“ zeigt je Schritt „Zuständig“ (`AssigneeSelect`, leer = „wie die Aufgabe“) und „Fällig am“; Speichern schickt `assignment`; Abhaken schickt **kein** `assignment`; ohne `canEdit`, aber mit `canCheck` ist nur dieses Häkchen aktiv; Zeile zeigt Zuständige und Frist; sind alle Schritte erledigt und die Aufgabe offen, steht dort „Alle Teilschritte sind erledigt.“ mit Knopf „Aufgabe abschließen“
- [ ] Rot sehen, umsetzen, `pnpm lint && pnpm typecheck && pnpm test` grün
- [ ] Commit `feat: assign steps and check off own ones`

### Task 5: Labels (Backend)

**Dateien:** Migration `000039_task_labels`, `openapi.yaml`, `store/queries/task_labels.sql` (neu), `appfunctions/tasks/{labels,permissions,service,details,handler}.go`, Tests `app/task_labels_test.go` (neu), `app/{permissions,isolation,access_declared}_test.go`

**Schnittstellen (entstehen hier):**

- `tasks.labels (id uuid PK, tenant_id, name CHECK (length(name) BETWEEN 1 AND 40), version, created_at)`, `UNIQUE (tenant_id, id)`, eindeutig `(tenant_id, lower(name))`; `tasks.task_labels (tenant_id, task_id, label_id, PRIMARY KEY (task_id, label_id))` mit Fremdschlüsseln über `(tenant_id, …)` und Index `(tenant_id, label_id)`. Beide mit `tenant_isolation`.
- Recht `PermLabels = "tasks.labels"`, Name „Labels pflegen“, Standard nur `access.DepartmentBoard`, weder `Administration` noch `Collaboration`. Die Migration gibt es jedem Standardressort `board` und erhöht dessen `version`.
- API: `listTaskLabels` `GET …/task-labels` (`tasks.read`, `tasks.manage`, `tasks.labels`) → `TaskLabel[]` `{id, version, name, tasks?}`; `tasks` (Anzahl im ganzen Verein) nur mit `tasks.labels`. Nur mit `tasks.labels`: `createTaskLabel` `POST`, `updateTaskLabel` `PUT …/{labelId}` `{version, name}`, `mergeTaskLabel` `POST …/{labelId}/merge` `{version, intoId}`, `deleteTaskLabel` `DELETE …/{labelId}`
- `Task.labels: TaskLabelRef[]` `{id, name}` nach Name; `labelIds?: uuid[]` (höchstens 20) in `TaskInput` und `UpdateTaskRequest`. Fehlt es, bleiben die Labels.

- [ ] **Tests schreiben:**
  - `TestLabelsAreManagedByFew`: Vorstandschaft legt an, benennt um (auch nur Großschreibung), Jugend bekommt 403, sieht die Liste ohne `tasks`; gleicher Name in anderer Schreibweise 409; Leerzeichen 400; veraltete `version` 409.
  - `TestLabelsOfTasks`: setzen über `labelIds`, ohne Feld unverändert, leere Liste entfernt alle, unbekanntes oder fremdes Label 400, nur mit `canEdit`; Protokoll nennt `labelIds` in `changedFields`, keinen Namen.
  - `TestMergingLabels`: Aufgaben A (alt), B (alt und neu), C (keins), eine davon in einem für die Person unsichtbaren Bereich: danach haben A und B nur „neu“, ihre `version` ist um eins höher, C unverändert, ein Eintrag `task_label.merged` mit Anzahl 2. Mit sich selbst: 400.
  - `TestDeletingLabels`: Label weg, Aufgaben bleiben, `version` erhöht.
  - `TestMigrationGivesTheBoardLabels`: Stand 38 herstellen, migrieren: `board` hat `tasks.labels`, andere nicht.
- [ ] `TestCatalogMatchesTheDecision` ergänzen. `expectStandard` bekommt `except ...string`; `TestMigrationGivesEveryTenantTheStandard` ruft es für Stand 28 mit `"tasks.labels"` auf. Beide Tabellen in die Liste von `TestDatabaseHidesOtherTenants`, fünf Zeilen in `sampleRequests`.
- [ ] Rot sehen, umsetzen, `make test-backend` grün
- [ ] Doku: `berechtigungen.md` (Rechteliste, Matrix), `architektur.md` (Datenmodell, API-Tabelle)
- [ ] Commit `feat: add task labels`

### Task 6: Labels in der Oberfläche

**Dateien:** `appfunctions/tasks/{LabelsDialog,TaskDialog,TaskList,TaskPage,TasksPage}.tsx`, `filters.ts`, `access.ts`, Tests `LabelsDialog.test.tsx` (neu), `TaskPages.test.tsx`

**Schnittstellen (entstehen hier):** `canManageLabels(tenant)`; `TaskFilters.label?: string[]` (Adresse `label`, eine Kennung oder eine Liste); `knownLabels(filters, labels: TaskLabel[]): TaskFilters` entfernt unbekannte Kennungen

- [ ] **Tests schreiben:** Formular setzt Labels über eine Mehrfachauswahl (MUI `Autocomplete`) und schickt `labelIds`; Filter mit zwei Labels zeigt nur Aufgaben mit beiden; gelöschtes Label oder `label=42` in der Adresse wird ignoriert; Knopf „Labels“ nur mit Recht; Dialog: anlegen, umbenennen, Zusammenführen fragt „„Turniere“ in „Turnier“ überführen? Das betrifft 7 Aufgaben im ganzen Verein.“, Löschen fragt mit Anzahl
- [ ] Rot sehen, umsetzen (nach jeder Änderung Labels **und** Aufgabenlisten neu laden), Prüfungen grün
- [ ] Commit `feat: label tasks and filter by labels`

### Task 7: Board, Liste und Navigation im Verein

**Dateien:** `appfunctions/tasks/{columns.ts,Board,TaskCard,QuickAdd,TasksPage,StatusPanel,StatusDialog,TaskPage}.tsx`, `useMoveTask.tsx`, `space.tsx`, `queries.ts`, `app/{router,tenantPages,Navigation}.tsx`; Tests `Board.test.tsx` (neu), `TaskPages.test.tsx`, `tenantPages.test.tsx`, `router.test.tsx`

**Schnittstellen (entstehen hier):**

- `columns = ["idea", "open", "in_progress", "waiting", "done"] as const`, `type Column = (typeof columns)[number]`
- `type BoardItem = { key: string; title: string; column: Column; card: ReactNode; onMove?: (to: Column) => void }`; ohne `onMove` weder Ziehen noch Menü
- `Board({ items, column, onColumn, quickAdd? }: { items: BoardItem[]; column: Column; onColumn: (c: Column) => void; quickAdd?: (c: Column) => ReactNode })`; kennt keine Aufgaben
- `useMoveTask(): { move: (task: Task, tenantId: string, to: TaskStatus) => void; pendingId?: string; error: unknown; dialog: ReactNode }`; öffnet `StatusDialog`, wenn `asksFirst(task, to)` zutrifft (Wartet auf, Verworfen, Erledigt mit offenen Schritten). `StatusPanel` nutzt dieselbe Funktion.
- `type TaskSpace = { tenantId?: string; isPrivate: boolean; canCreate: boolean; canManageLabels: boolean; taskPath: (id: string) => string; ensure: () => Promise<string> }`, `TaskSpaceProvider`, `useTaskSpace()`, `useClubSpace(tenant: Tenant): TaskSpace`. Alle Komponenten der App-Funktion nutzen `useTaskSpace()` statt `useTenant()`.
- `TaskFilters` + `ansicht?: "liste"`, `spalte?: Column`; `person` = eigene Kennung ist „Nur meine“

- [ ] **Tests schreiben** (`Board.test.tsx`):
  - Fünf Spalten in fester Reihenfolge mit Anzahl; „Verworfen“ fehlt; die Abfrage nutzt `closedSince` = heute minus 30 Tage.
  - Ziehen von „Offen“ nach „In Arbeit“ schickt `{status: "in_progress", version: 3}`; Ablegen in derselben Spalte schickt nichts.
  - Ziehen nach „Wartet auf“ öffnet den Dialog; „Abbrechen“ schickt nichts, die Karte bleibt.
  - Menü der Karte, nur mit Tastatur: „Verschieben nach In Arbeit“, dazu „Verwerfen“. Ohne `canEdit` kein Menü und nicht ziehbar.
  - „Nur meine“ setzt `person` auf die eigene Kennung und findet auch Aufgaben über ein eigenes Amt.
  - Antwort 409: Meldung sichtbar, Liste neu geladen, Karte in der Spalte aus der neuen Antwort.
  - Schmal (`matchMedia` liefert `true`): Reiter mit Anzahl, nur eine Spalte im Dokument, Start bei „Offen“, Reiter steht als `spalte` in der Adresse.
  - Schnell anlegen: Titel und Eingabetaste in „Offen“ schickt `status: "open"`, eigene Kennung und den Bereich aus dem Filter; in „Idee“ ohne `responsibleId`; bei mehreren Bereichen ohne Filter fragt die Zeile nach dem Bereich; bei einem Fehler bleibt der Titel stehen. „Wartet auf“ und „Erledigt“ haben die Zeile nicht.
- [ ] **Tests schreiben** (Navigation): `/vereine/t1/aufgaben/alle?status=done` landet auf `/vereine/t1/aufgaben?ansicht=liste&status=done`; „Aufgaben“ ist ein direkter Link ohne Unterpunkte; „Meine Aufgaben“ und „Alle Aufgaben“ fehlen im Menü
- [ ] Rot sehen: `pnpm test Board TaskPages tenantPages router`
- [ ] Umsetzen: Ziehen mit den HTML5-Ereignissen des Browsers; Rahmen `ListPage`, jede Spalte scrollt für sich; schmal heißt unter dem Umbruch `md`. Enthält ein Menüpunkt genau eine Seite mit gleichem Namen, zeigt `Navigation` einen `TopItem`. `useTaskUpdates().onError` lädt auch die Listen neu.
- [ ] Prüfungen grün
- [ ] Mit `make up` und `make seed` bei 360, 768 und 1280 px, hell und dunkel ansehen; Bildschirmfotos für den PR
- [ ] Doku: `gestaltung.md` (Board als Ausnahme von „Listen“), Routentabelle in `architektur.md`
- [ ] Commit `feat: replace the task area with a board`

### Task 8: Privater Raum (Backend)

**Dateien:** Migration `000040_private_space`, `openapi.yaml`, `store/queries/{tenants,sessions}.sql`, `privatespace/{service,handler}.go`, `access/{access,convert}.go`, `auth/handler.go`, `app/app.go`, `appfunctions/tasks/{service,mine,handler}.go`, Tests `app/private_space_test.go` (neu)

**Schnittstellen (entstehen hier):**

- `tenants`: `kind` + `'private'`, `owner_id bigint UNIQUE REFERENCES users (id)`, `CHECK ((kind = 'private') = (owner_id IS NOT NULL))`; `tenants_name_key` neu mit `WHERE kind <> 'private'`. Die down-Migration löscht nichts und scheitert, solange es private Räume gibt.
- `privatespace.NewService(pool, catalog access.Catalog, appFunctions ...string)`, `Ensure(ctx, a access.Account) (uuid.UUID, error)`. In einer Transaktion: Mandant „Privat“ (`ON CONFLICT (owner_id) DO NOTHING`, dann lesen), `SetTenant`, Ressort `private` mit allen Rechten der genannten App-Funktionen, Mitgliedschaft ohne Admin, Bereich „Privat“, App-Funktion einschalten, ein Eintrag `private_space.created` im privaten Raum. Kein Eintrag beim Betrieb.
- `access.Account.Private *Membership`: `LoadAccount` legt die Zeile mit `kind = 'private'` hier ab, **nie** in `Memberships`. `Account.In` bleibt unverändert und kennt ihn nicht.
- `access.MustPrincipalWithPrivate(ctx, tenantID) (Principal, error)`; `Principal.Private bool`. Nur `appfunctions/tasks/handler.go` ruft es auf.
- API: `createPrivateSpace` `POST /api/private-space` → `PrivateSpace {tenantId}`, beliebig oft aufrufbar; `Me.privateTenantId?`; `includePrivate?: boolean` an `listMyTasks`; `MyTask.private: boolean`; `areaId` in `TaskInput` und `UpdateTaskRequest` optional („nur im privaten Raum weglassen“), im Verein ohne Angabe 400
- Im privaten Raum setzt der Service Bereich und Zuständige selbst und verwirft Amt, Vertretung und Schrittzuständige. Fristen bleiben.

Diese Abfragen schließen `kind = 'private'` aus: `ListTenants`, `GetTenant`, `LockTenant`, `in_other_tenants` in `ListMembers` und `GetMember`, `DeleteSessionsWithoutAccess`. Die übrigen im Entwurf genannten Stellen arbeiten nur innerhalb eines schon geprüften Mandanten; das im PR so festhalten.

- [ ] **Tests schreiben:**
  - `TestPrivateSpaceIsCreatedOnce`: zehn gleichzeitige Aufrufe, eine Kennung, eine Zeile, ein Protokolleintrag. Ohne Anmeldung 401.
  - `TestPrivateSpaceIsOnlyForItsOwner`: für **jede** Operation aus `declaredAccesses` (dort `tags` ergänzen) mit der Kennung des privaten Raums: anderes Mitglied, Vereins-Admin und Betreiber bekommen 403; der Eigentümer bekommt 403 bei allen außer denen mit dem Tag `tasks`.
  - `TestPrivateSpaceAppearsNowhere`: fehlt in `GET /api/platform/tenants` und `me.tenants`; `PUT` und App-Funktionen beim Betrieb 404; `User.shared` bleibt `false`; Protokoll von Verein und Betrieb unverändert; Anlegen mit `kind=private` in Betrieb und Ersteinrichtung 400; ein Verein darf „Privat“ heißen.
  - `TestPrivateSpaceDoesNotLetAnyoneIn`: Mitgliedschaft beenden: Sitzung weg, Anmelden 403; ebenso bei gesperrtem Verein; nach Wiederaufnahme sind die privaten Aufgaben da. Betreiber ohne Verein kommt hinein.
  - `TestPasswordResetStaysAsItWas`: Vereins-Admin setzt das Passwort eines Mitglieds mit privatem Raum zurück: 200; bei Mitgliedschaft in zwei Vereinen weiter 403.
  - `TestPrivateTasks`: anlegen ohne `areaId`, Eigentümer zuständig, mitgeschicktes Amt verworfen; Labels pflegen; `my-tasks` enthält sie nur mit `includePrivate=true` und `private=true`.
- [ ] Rot sehen, umsetzen, `make test-backend` grün
- [ ] Doku: `berechtigungen.md` (eigener Abschnitt „Privater Raum“), `architektur.md` (Mandanten, Datenmodell, API), Absatz im ADR nur, falls die Umsetzung abweicht
- [ ] **Eigene Sicherheitsprüfung** durch einen frischen Prüfer mit Entwurf, ADR und Diff dieser Aufgabe; Befunde vor Task 9 beheben
- [ ] Commit `feat: add a private space for tasks`

### Task 9: Seite „Privat“

**Dateien:** `appfunctions/tasks/{PrivatePage,TaskDialog,TaskPage,StepsPanel,TaskList,TaskCard}.tsx`, `space.tsx`, `app/{router,Navigation}.tsx`, Test `PrivatePage.test.tsx` (neu)

**Schnittstellen:** nutzt `TaskSpace` und `createPrivateSpace`. Entsteht hier: `usePrivateSpace(): TaskSpace`; `ensure()` ruft den Endpunkt nur ohne `me.privateTenantId` auf und trägt die Kennung in den Cache von `me` ein. Routen `/privat` und `/privat/$taskId`; ohne Raum führt die zweite zur ersten.

- [ ] **Tests schreiben:** Seite ohne Raum zeigt leere Spalten und fragt keine Aufgaben ab; erstes Speichern ruft erst `private-space`, dann `tasks`, ohne `areaId`; scheitert `tasks`, bleibt der Titel stehen, der zweite Versuch ruft `private-space` nicht noch einmal; auch das erste private Label legt den Raum an; Bereich, Amt, Zuständige, Vertretung und „Nur meine“ fehlen in Board, Formular, Teilschritten und Aufgabenseite, „Fällig am“ am Schritt bleibt; Menüpunkt „Privat“ mit Schloss auch ohne Vereinsaufgaben; der Raum fehlt im Vereinswechsel; Hinweistext wörtlich aus dem Entwurf, Hilfetext nennt „Admins deines Vereins und Betreiber der App“
- [ ] Rot sehen, umsetzen, Prüfungen grün, bei 360 px ansehen
- [ ] Commit `feat: add the page for private tasks`

### Task 10: „Meine Vereinsaufgaben“ und Übersicht

**Dateien:** `app/{MyWorkPage,MyTasksPanel,useOwnWork,DashboardPage,Navigation,router}.tsx`, `MyTasksPage.tsx` entfällt; Tests `MyTasks.test.tsx`, `DashboardPage.test.tsx`

**Schnittstellen:** nutzt `Board`, `TaskCard`, `useMoveTask`, `MyTask`. Route `/meine-aufgaben` mit `verein?`, `label?`, `frist?`, `spalte?`. `useOwnWork` liest `/api/my-tasks` und filtert auf den Verein, damit eigene Teilschritte dabei sind.

- [ ] **Tests schreiben:**
  - Karten aus zwei Vereinen mit Vereinsnamen; `role=step` steht unabhängig vom Status der Aufgabe in „Offen“, nennt die Aufgabe, lässt sich abhaken, aber nicht ziehen; Prozessschritt ebenso mit Link zum Durchgang; Privates fehlt.
  - Eine eigene Karte lässt sich verschieben; die Anfrage geht an den Verein der Karte.
  - Vereinsfilter in der Adresse; Labelfilter zeigt „Heimspiel · TTV“ und „Heimspiel · Bezirk Nord“ getrennt; Verein, den man verlassen hat, wird ignoriert.
  - „+ Aufgabe“ fragt nach dem Verein, wenn man in mehreren anlegen darf; bei einem nicht; ohne Recht fehlt der Knopf.
  - Übersicht: „Alle“ führt zu `/meine-aufgaben?verein=t1`; „2 Aufgaben ohne Zuständige“ führt zu `/vereine/t1/aufgaben?person=niemand`, zählt keine Ideen und fehlt bei null.
  - Menüpunkt „Meine Vereinsaufgaben“ nur, wenn ein Verein Aufgaben oder Prozesse zeigt.
- [ ] Rot sehen, umsetzen, Prüfungen grün
- [ ] Commit `feat: show own work across all clubs on one board`

### Task 11: „Jetzt dran“ und Kalender

**Dateien:** `app/{HomePage,NextUpPanel}.tsx`, `appfunctions/tasks/{todos,calendar}.ts`, `shared/{todo.ts,MonthCalendar.tsx}`, `TodoPanel.tsx` entfällt; Tests `HomePage.test.tsx`

**Schnittstellen (entstehen hier):** `Todo` + `isPrivate?: boolean`, `steps?: { id: string; title: string; dueDate?: string }[]`; `CalendarEntry` + `isPrivate?: boolean`; `taskTodos(tasks: MyTask[], showClub: boolean, today: string): { now: Todo[]; waiting: Todo[] }`

- [ ] **Tests schreiben** (Uhr wie bisher auf 28.12.2026):
  - Überschrift „Jetzt dran“; Reihenfolge Halle (25.12.), privat (27.12., mit Schloss und Namen „Privat“ für Vorleseprogramme), Flyer (1.2.), ohne Frist zuletzt; bei gleicher Frist „Sehr wichtig“ zuerst.
  - Idee fehlt, auch mit eigenen Schritten. „Wartet auf“ mit Frist morgen oder ohne Frist steht in der Gruppe „Wartet auf andere“ mit „wartet auf Gemeinde“; mit Frist heute oder früher oben mit „nachhaken bei Gemeinde“.
  - `role=responsible` mit Teilschritten: nur die Aufgabe, ohne Häkchen, sortiert nach `nextDue`.
  - `role=step`: ein Eintrag mit zwei Häkchen; `role=deputy`: Zusatz „Vertretung“ und die eigenen Schritte; Abhaken schickt den Schritt und lädt die Liste neu; das Häkchen liegt neben dem Link, nicht darin.
  - Ohne Verein mit Aufgaben erscheinen „Jetzt dran“ und Kalender trotzdem; die Anfrage enthält `includePrivate=true`.
  - Kalender: Frist eines eigenen Teilschritts als eigener Eintrag; Privates mit Schloss.
  - `onlyTenant` bleibt bei einem Verein plus privatem Raum erhalten: „Zu meinem Verein“ ist da.
  - `leaves out tasks and calendar without the app functions` entsprechend ersetzen.
- [ ] Rot sehen, umsetzen, Prüfungen grün
- [ ] Doku: Abschnitt „Startseite“ in `architektur.md`
- [ ] Commit `feat: show what is next from clubs and private tasks`

### Task 13: Reihenfolge und Spaltennamen (Backend)

Nachtrag des Auftraggebers vom 30.12.2026, siehe Entwurf „Board im Verein“.

**Dateien:** Migration `000041_task_order_and_columns`, `openapi.yaml`, `queries/tasks.sql`, `appfunctions/tasks/{service,columns,handler}.go`, Tests in `internal/app`, `docs/{architektur,berechtigungen}.md`

**Schema:**

- `tasks.tasks.position numeric NOT NULL DEFAULT extract(epoch FROM clock_timestamp())`: Eine neue Karte steht damit am Ende, auch wenn die vorherige Version der App sie anlegt. Vorhandene Aufgaben bekommen je Verein und Status 1, 2, 3 … nach Frist, Priorität, Anlagezeit. Index `(tenant_id, status, position)`.
- `tasks.columns (tenant_id, status, name, position, version)`, Schlüssel `(tenant_id, status)`, `status` nur `idea, open, in_progress, waiting, done`, Name 1 bis 40 Zeichen oder leer für den Standardnamen, Position leer für die Standardreihenfolge, RLS wie bei `tasks.labels`.

**API:**

- `GET …/tasks?order=due|position`, ohne Angabe `due` wie bisher. `position` sortiert nach Position, dann `id`. Die Zahl selbst verlässt den Server nicht.
- `PUT …/tasks/{taskId}/status` bekommt `place?: { after?: uuid }`. Mit `place` ohne `after` an den Anfang der Zielspalte, mit `after` direkt unter diese Karte. Steht `after` nicht mehr in der Zielspalte, ans Ende. Ohne `place` und mit neuem Status an den Anfang; ohne `place` und ohne neuen Status bleibt die Stelle.
- Zwischen zwei Karten liegt `(a + b) * 0.5`, als `numeric` exakt, darum muss nie neu nummeriert werden. Alles in SQL, nicht in Go.
- Nur umsortieren (gleicher Status und gleiche Angaben zu „Wartet auf“): prüft und erhöht die `version` **nicht**, wie Kommentare, damit es niemandem beim Bearbeiten dazwischenkommt; ein Protokolleintrag `task.reordered` ohne Titel. Liegt die Karte schon dort, passiert nichts. Mit Statuswechsel gilt die Versionsprüfung wie bisher, ein Eintrag.
- `GET …/task-columns` liefert immer alle fünf Spalten in der Reihenfolge des Boards `{status, name?, version}`, `version: 0` für noch nie geändert (Recht wie `listTasks`). `PUT …/task-columns` `{columns: [{status, version}]}` setzt die Reihenfolge: genau die fünf Spalten, jede Version geprüft und erhöht, ein Eintrag `task_columns.reordered`. `PUT …/task-columns/{status}` `{name, version}`, `version: 0` für noch nicht umbenannt; Recht `tasks.labels`; Protokoll `task_column.renamed` ohne Namen. Dasselbe Recht gilt für die Reihenfolge. Im privaten Raum darf es der Inhaber.

- [ ] **Tests schreiben:** Reihenfolge der vorhandenen Aufgaben nach der Migration; neue Karte am Ende; an den Anfang, in die Mitte, ans Ende, in eine andere Spalte; 200-mal nacheinander in dieselbe Lücke; `after` aus anderer Spalte, fremdem Bereich, fremdem Verein und die Karte selbst; Umsortieren mit alter `version` klappt und lässt sie stehen; falsche Rolle, fremder Bereich, fremder Verein, eigener privater Raum; Spaltenname setzen, ändern, veraltete Version, unbekannter Status, nur Leerzeichen; `requestLog` und Protokoll ohne Namen
- [ ] Rot sehen, umsetzen, Prüfungen grün, vorherige Version (`origin/main`) gegen das neue Schema
- [ ] Commit `feat: keep the order of cards and names of columns`

### Task 14: Karte als Fenster, direkt bearbeitbar

Nachtrag des Auftraggebers vom 30.12.2026, siehe Entwurf „Karte öffnen“.

**Dateien:** `appfunctions/tasks/{TaskWindow,TaskFields}.tsx` (neu), `TaskPage.tsx` entfällt, `TaskDialog.tsx` nur noch zum Anlegen, `space.ts`, `app/{router,AppShell}.tsx`, Links auf Aufgaben in `app/` und `features/`, Tests, `docs/{architektur,gestaltung}.md`

**Schnittstellen:** Suchparameter `karte=<tenantId>.<taskId>` an der Wurzelroute, gültig auf jeder angemeldeten Seite; unbekannte oder kaputte Werte werden ignoriert. Das Fenster hängt an einer Stelle (`AppShell`), die Seite dahinter bleibt stehen. `/vereine/$tenantId/aufgaben/$taskId` und `/privat/$taskId` leiten auf Board plus Fenster um.

**Fenster:** MUI `Dialog`, unter `md` bildschirmfüllend. Links Titel, Labels, Beschreibung, Teilschritte, Kommentare; rechts Status, Zuständig, Vertretung, Frist, Priorität, Bereich, Angelegt. Unter `md` untereinander, Status, Zuständig und Frist vor der Beschreibung.

**Speichern:** Jedes Feld schickt den zuletzt gespeicherten Stand mit nur seiner Änderung, nacheinander, nie zwei Anfragen zugleich. Bei 409 den neuen Stand laden: Ist das Feld dort noch wie zu Beginn der Änderung, sofort noch einmal senden; sonst beide Stände zeigen und fragen. Schlägt das Speichern fehl, bleibt die Eingabe stehen.

- [ ] **Tests schreiben:** Klick auf eine Karte lässt das Board stehen und öffnet das Fenster, Zurück und Escape schließen es, der Fokus kehrt zur Karte zurück; Aufruf über alten Link; Fenster über Start, „Meine Vereinsaufgaben“, „Privat“, Übersicht; kaputter Wert; Aufgabe weg oder verboten; Titel mit Enter, beim Verlassen, leer, Escape; jedes Feld sendet genau seine Änderung; zwei Änderungen schnell nacheinander; 409 an einem anderen und am selben Feld; ungespeicherte Beschreibung beim Schließen; Bereich wechseln, wenn Zuständige dort nicht gelten; Aufgabe mit Amt und Person behält beides, bis jemand wählt; ohne Bearbeitungsrecht keine Felder, Kommentar möglich; private Aufgabe ohne Bereich und Personen
- [ ] Rot sehen, umsetzen, Prüfungen grün, bei 360 und 1280 px ansehen
- [ ] Commit `feat: open cards in a window and edit them in place`

### Task 15: Karten frei sortieren und Spalten umbenennen (Oberfläche)

**Dateien:** `appfunctions/tasks/{Board,TaskCard,TasksPage,QuickAdd,useMoveTask,columns,labels,queries,StatusChip,StatusPanel,FilterBar}`, Tests, `docs/{gestaltung,architektur}.md`

**Schnittstellen:** `Board` bekommt je Ablage die Karte darüber (`onMove(column, after?)`), außer auf „Meine Vereinsaufgaben“; dort nimmt die Spalte Karten nur als Ganzes an. Das Board liest `order=position`. Ein Hook liefert Namen und Reihenfolge der Spalten des Vereins oder die Standardwerte. Spalten lassen sich am Kopf ziehen und über ein Menü im Kopf umbenennen und verschieben.

- [ ] **Tests schreiben:** Ablegen über, zwischen und unter Karten, in derselben und einer anderen Spalte, in leerer Spalte; mit aktivem Filter unter die sichtbare Karte; Lücke zeigt die Stelle; Karte liegt nach der Antwort sofort dort, bei Fehler wieder am alten Platz mit Meldung; „Wartet auf“ behält beim Umsortieren die Angaben und fragt nicht; Menü „Nach oben“ und „Nach unten“ mit Fokus und Ansage, oben und unten gesperrt; „Meine Vereinsaufgaben“ bleibt nach Frist; Name anklicken, Enter, Escape, leer setzt den Standardnamen, Konflikt; ohne Recht kein Knopf; der neue Name in Reiter, Menü, Liste, Filter und Fenster, aber nicht auf „Meine Vereinsaufgaben“; privat ohne Raum legt ihn an; Spalte an den Anfang, in die Mitte und ans Ende ziehen, per Menü nach links und rechts, Konflikt, Karte und Spalte beim Ziehen nicht verwechselt
- [ ] Rot sehen, umsetzen, Prüfungen grün, echtes Ziehen im Browser, 360 und 1280 px
- [ ] Commit `feat: sort cards freely and rename columns`

### Task 12: Abschluss (zuletzt, nach 13 bis 15)

- [ ] Demodaten (`devseed/tasks.go`): zwei Aufgaben nur über ein Amt, eine Idee, ein Teilschritt für `zuarbeit@`, drei Labels; erwartete Zahlen in `devseed_test.go` anpassen. Kein privater Raum in den Demodaten.
- [ ] `fachlicher-umfang.md` (Zeile „Aufgaben“, Ideenspeicher umgesetzt), `docs/README.md`, falls dort Seiten aufgezählt sind
- [ ] `git fetch` und `origin/main` einarbeiten; Nummern der Migrationen und des ADR prüfen
- [ ] `make ci`. Erwartet: ohne Fehler und ohne Unterschiede im generierten Code.
- [ ] Rückwärtsverträglichkeit prüfen: Datenbank mit diesem Stand migrieren, Backend von `origin/main` dagegen starten, Anmelden, Aufgabe anlegen und abhaken
- [ ] Durchgang bei 360 px mit den drei Demokonten: Aufgabe anlegen, verschieben, unter „Jetzt dran“ finden; Amt wechseln und beim neuen Inhaber nachsehen; privat anlegen und mit dem Betreiberkonto vergeblich suchen
- [ ] Frischer Prüfer ohne Vorwissen bekommt Entwurf, Plan und Diff; Befunde beheben, `make ci` wiederholen
- [ ] Branch pushen und PR öffnen: was sich ändert, Bildschirmfotos, die Tabelle „Entscheidungen“, die Einschränkung beim Zurückrollen, offene Zustimmung zu ADR-0020, nötige Änderungen im Team-Gedächtnis. **Nicht mergen.**
