# Hinweise für Coding-Agents

## Einstieg

Ehrenamts-App: Aufgaben, Prozesse und Ablage für Ehrenamtliche in Vereinen und Bezirk. Monorepo mit `backend/` (Go), `frontend/` (React + MUI), `docs/`.

Vor Änderungen lesen: [docs/README.md](docs/README.md) und die dort verlinkte Seite für den betroffenen Bereich, insbesondere [docs/architektur.md](docs/architektur.md) („Ein neues Fachpaket anlegen“) und [docs/berechtigungen.md](docs/berechtigungen.md). Technologieentscheidungen stehen in [docs/adr/](docs/adr/README.md) und sind verbindlich; Abweichungen nur über einen neuen ADR. ADRs mit Status `vorgeschlagen` beschreiben ein Ziel und sind noch nicht umgesetzt: nichts bauen, was ihnen widerspricht, aber auch nicht unaufgefordert umsetzen. Versionen kommen aus `backend/go.mod`, `frontend/package.json` und den Dockerfiles – nicht aus der Doku.

Code, Tests und Spezifikation bestimmen das tatsächliche Verhalten. Widerspricht die Doku, Doku im selben Change korrigieren.

## Starten und prüfen

```bash
make up       # db + backend + frontend mit Hot Reload (Docker)
make seed     # leere lokale DB: Konten admin@, zuarbeit@, bezirk@example.org (Passwort <name>-passwort)
make gen      # nach Änderungen an openapi.yaml, queries/*.sql oder Migrationen
make check    # Lint, Typecheck, Tests (inkl. Postgres), Builds – vor jedem Push
```

Frontend: http://localhost:15173 · Backend: http://localhost:18080/api/health · Postgres: `localhost:55432`. Details in [docs/lokale-entwicklung.md](docs/lokale-entwicklung.md).

Vor „fertig“: `make check` ausführen und das Ergebnis berichten. Was nicht lokal laufen konnte, ausdrücklich nennen.

## Konventionen

- **Kommentare:** Code soll ohne Kommentar verständlich sein. Kommentare nur für das *Warum* an nicht offensichtlichen Stellen. Keine Was-Kommentare, keine Ticketnummern, keine Änderungsgeschichte. Zusammenhänge gehören in `docs/` ([ADR-0007](docs/adr/0007-doku-statt-kommentare.md)).
- **Sprache:** Bezeichner, Commits und PRs auf Englisch. Doku, UI-Texte und Fehlermeldungen (`apperr`) auf Deutsch.
- **Doku pflegen:** Ändert sich Verhalten, API, Konfiguration, Berechtigungen oder Datenmodell, im selben Change die betroffene Seite aktualisieren. Doku beschreibt den aktuellen Stand – Veraltetes ersetzen, nicht mit „UPDATE“ ergänzen. Neue Architekturentscheidung → neuer ADR.
- **Team-Gedächtnis pflegen:** Ändert sich, was die App kann oder wie sie gebaut ist, nach dem Merge auch die Notizen „VereinXeins-App“ und „Technischer Aufbau der App“ im Repository `VereinXeins/VereinXeins-Gedaechtnis` anpassen. Sie beschreiben nur den aktuellen Stand, ohne Entscheidungen; es gelten die Regeln in dessen `AGENTS.md`. Ohne Zugriff darauf: im PR nennen, was dort anzupassen ist.
- **Generierter Code** (`backend/internal/api`, `backend/internal/store/*.gen.go`, `frontend/src/api/gen`) wird nie von Hand geändert.

### Backend

- API-Änderungen beginnen in `backend/api/openapi.yaml`. Formale Validierung (Pflichtfelder, Längen, Enums) gehört dorthin.
- Ein Fachgebiet = ein Paket `internal/<fachgebiet>/` mit `service.go` (Regeln) und `handler.go` (API-Übersetzung). SQL in `internal/store/queries/<fachgebiet>.sql`.
- Jeder Service-Aufruf bekommt den `access.Principal` und prüft Berechtigung und Bereich selbst (`access.RequireAdmin`, `access.RequireArea`). Nie nur im Frontend.
- Jeder Zugriff auf Vereinsdaten, auch lesend, läuft in `database.InTenant` und filtert nach `tenant_id` ([docs/architektur.md](docs/architektur.md#mandanten)). `database.InTx` nur für Plattformdaten.
- Jede Änderung läuft in einer Transaktion und schreibt dort `audit.Record`. Kein Protokolleintrag ohne Änderung, keine Änderung ohne Protokolleintrag.
- Bearbeitbare Objekte haben eine `version`. Jede Änderung erhöht sie, jedes Update prüft sie mit `apperr.CheckVersion` ([docs/architektur.md](docs/architektur.md)).
- Der Kern (`internal/<fachgebiet>/`) importiert keine App-Funktion (`internal/appfunctions/<funktion>/`), App-Funktionen importieren einander nicht und nutzen nur eigene Tabellen ([docs/architektur.md](docs/architektur.md#kern-und-app-funktionen)).
- Fehler für Nutzer über `apperr` (stabiler Code, deutsche Meldung); alles andere mit `fmt.Errorf("...: %w", err)` umhüllen. Cleanup-Fehler explizit behandeln (`defer func() { _ = x.Close() }()`).
- Merges auf `main` gehen automatisch live ([docs/deployment.md](docs/deployment.md)). Migrationen müssen auch mit der vorherigen Version funktionieren.
- Schema nur über neue Migrationen. Gemergte Migrationen nie ändern. Keine Geschäftslogik in Triggern oder Stored Procedures.
- Neue Endpunkte brauchen Integrationstests gegen Postgres, inklusive der Fälle „falsche Rolle“, „fremder Bereich“ und „fremder Verein“.

### Frontend

- Komponenten aus MUI, Styling über das Theme (`src/app/theme.ts`) und die `sx`-Prop. Keine eigenen Basiskomponenten, wenn MUI eine hat.
- **Farben:** in der ganzen App nur die drei Logofarben Navy `#14203a`, Weiß `#ffffff` und Gold (`#b8934f` auf hell, `#cbab6c` auf dunkel) sowie Mischungen daraus. Keine weiteren Farben, auch nicht für Fehler oder Erfolg. Hexwerte nur in `src/app/theme.ts`, sonst Theme-Tokens. Alles muss in Hell und Dunkel funktionieren.
- **Listen:** Kopf, Filter, Spaltenköpfe und Seitenwechsel bleiben stehen, nur die Einträge scrollen. Immer über `ListPage` und `PagedList` ([docs/gestaltung.md](docs/gestaltung.md#listen)).
- **Logo:** immer über `BrandMark` aus `src/shared/`, nie nachbauen, umfärben oder durch ein anderes Icon ersetzen. Regeln und Dateien: [docs/gestaltung.md](docs/gestaltung.md).
- API-Zugriffe nur über die generierten Optionen aus `src/api/gen/@tanstack/react-query.gen` bzw. das SDK. Nach Mutationen die betroffenen Query-Keys invalidieren.
- Neue Seiten in `src/features/<feature>/`, Route in `src/app/router.tsx`, Navigation in `src/app/tenantPages.tsx`. Tests daneben (`*.test.tsx`).
- TypeScript strict; kein `any`, kein `@ts-ignore` ohne Begründung.

## Grenzen

- **Prozess-Schablonen gelten genau.** Die Vorgaben in [docs/superpowers/specs/](docs/superpowers/specs/) (Markdown aus der Prozess-Schablone) strikt umsetzen: Rollen, Eingaben, Schritte, Fristen, Kanäle und Ergebnisse so, wie sie dort stehen. Nichts dazuerfinden, weglassen oder umdeuten. Fehlt etwas oder ist es mehrdeutig: nachfragen und die Antwort im Plan unter „Entscheidungen“ festhalten. Eigene Ideen nur als Vorschlag nennen, nicht bauen.
- Keine Secrets ins Repository; `.env` ist ignoriert, `.env.example` enthält nur lokale Platzhalter.
- Keine neuen Top-Level-Werkzeuge (Taskrunner, Workspace-Tools, ORMs, State-Libraries) ohne ADR.
- Fachlicher Rahmen und Grundsätze aus dem Pilot: [docs/fachlicher-umfang.md](docs/fachlicher-umfang.md). Insbesondere: Zahlungen und Bankvorgänge werden nie automatisiert, Mails entstehen nur als Entwurf. Ausnahme: Einladungen und Erinnerungen zu Umfragen, die jemand beim Start bestätigt hat.
