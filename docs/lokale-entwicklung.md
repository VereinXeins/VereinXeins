# Lokale Entwicklung

## Voraussetzungen

- Docker mit Compose v2 (Docker Desktop oder OrbStack)
- Für Tests, Linting und Codegenerierung außerhalb von Docker: Go (Version aus `backend/go.mod`), Node.js 24 und pnpm 11 (`npm install -g pnpm@11`)

## Starten

```bash
make up          # oder ohne Make: docker compose up --build
```

| Dienst | URL auf dem Host | Im Compose-Netz |
| --- | --- | --- |
| Frontend | http://localhost:15173 | `frontend:5173` |
| Backend | http://localhost:18080/api/health | `backend:8080` |
| Mails (Mailpit) | http://localhost:18025 | `mail:1025` |
| Nachgebautes Microsoft | http://localhost:18027 | `microsoft:8080` |
| PostgreSQL | `localhost:55432` (User/Passwort/DB: `ehrenamt`) | `db:5432` |

Die Ports sind nur auf `127.0.0.1` gebunden, also nicht aus dem Netzwerk erreichbar. Sie sind bewusst ungewöhnlich gewählt, damit sie nicht mit anderen lokalen Projekten (5432, 8080, 5173) kollidieren. Wer andere Ports möchte: `cp .env.example .env` und dort anpassen.

**Erste Anmeldung:** Bei leerer Datenbank öffnet die App die **Ersteinrichtung**. Dort legst du den ersten Verein und sein Admin-Konto an. Danach unter „Bereiche & Ämter“ Abteilungen anlegen und unter „Konten“ weitere Personen. Neue Konten bekommen ein vorläufiges Passwort, das bei der ersten Anmeldung geändert werden muss.

**Demodaten:** `make seed` legt in einer leeren Datenbank den Verein „Sportverein Beispieldorf“ an: Bereiche und Ämter (auch unbesetzte), 30 Mitglieder aller Zielgruppen, drei genutzte Kanäle, Umfragen als Entwurf und laufend mit Antworten, Aufgaben in jedem Status (auch überfällige und eine Idee ohne Zuständige, zwei nur über ihr Amt besetzt, ein Teilschritt mit eigener Person) mit drei Labels, einen laufenden Durchgang des Beispielprozesses mit Angaben und ersten Ergebnissen sowie drei Konten. Die App-Funktionen Umfragen, Aufgaben und Prozesse sind eingeschaltet, die Ersteinrichtung gilt als abgeschlossen. `admin@example.org` ist Betreiber und Admin in den Ressorts „Verwaltung“ und „Vorstandschaft“, `zuarbeit@example.org` (Jugend) und `bezirk@example.org` (Sport) sind keine Admins und haben verschiedene Ressorts und Bereiche, `bezirk@` hat dazu das eigene Ressort „Kassenprüfung“ des Vereins; das Passwort ist jeweils `admin-passwort`, `zuarbeit-passwort`, `bezirk-passwort`. Weitere Vereine legt der Betreiber in der App an. Der Seed läuft über die regulären Services, die Einträge erscheinen also auch im Protokoll. Ist die Datenbank nicht leer, bricht er ab; vorher `make reset` und `make up`. Auf einem Testserver entstehen dieselben Daten ohne den Beispielprozess und mit eigenem Passwort, siehe [deployment.md](deployment.md#testkonten).

Der Code liegt in `backend/internal/devseed`: Konten und Ablauf in `devseed.go`, Bereiche, Ämter und Mitglieder in `club.go`, Umfragen in `surveys.go`, Aufgaben in `tasks.go`, Prozesse in `processes.go`. Eine neue App-Funktion bekommt eine eigene Datei und einen Schritt vor `finished setup` in der Liste in `Run`; `principals` liefert die Konten mit ihren echten Rechten.

**Mails:** Alles, was die App lokal verschickt, landet in Mailpit und verlässt den Rechner nicht, egal welcher Mailserver beim Verein eingetragen ist. Anmeldung und Verschlüsselung werden dabei übersprungen, ein erfundenes Passwort genügt. Ohne Docker gilt das nur mit `MAIL_KEY` und `MAIL_SANDBOX`.

**Mit Microsoft verbinden:** Lokal antwortet ein nachgebautes Microsoft (`backend/cmd/fakemicrosoft`). Auf der Anmeldeseite sind Adresse und Name frei wählbar, die Mails landen ebenfalls in Mailpit. `docker compose restart microsoft` vergisst alle Anmeldungen; die nächste Testmail zeigt dann, was Admins sehen, wenn der Zugriff verloren geht. Gegen das echte Microsoft: in `.env` `MICROSOFT_SANDBOX=` leer setzen, `MICROSOFT_CLIENT_ID` und `MICROSOFT_CLIENT_SECRET` eintragen und in der Registrierung `http://localhost/postfach/microsoft` ergänzen. Diese Mails gehen wirklich hinaus.

**Vorausgefüllte Anmeldung:** Wer sich lokal nicht jedes Mal neu eintippen möchte, setzt in `.env` die Werte `DEV_LOGIN_USERNAME` und `DEV_LOGIN_PASSWORD` (Beispiel in `.env.example`) und startet das Frontend neu (`docker compose up -d frontend`). Das Anmeldeformular ist dann vorausgefüllt, die Anmeldung selbst bleibt ein Klick. Das greift nur im Vite-Entwicklungsserver und nur unter `localhost` bzw. `127.0.0.1`; Produktions-Builds enthalten die Werte nicht. Ohne Docker heißen die Variablen `VITE_DEV_LOGIN_USERNAME` und `VITE_DEV_LOGIN_PASSWORD` (z. B. in `frontend/.env.local`).

Beide Anwendungen laden Codeänderungen automatisch neu:

- **Backend:** `air` baut und startet neu, sobald sich eine `.go`- oder `.sql`-Datei ändert. Neue Migrationen werden dabei direkt angewendet.
- **Frontend:** Vite Hot Module Replacement.

Ändern sich Abhängigkeiten (`go.mod`, `package.json`), reicht ein Neustart des Dienstes: `docker compose restart backend` bzw. `frontend`. Das Frontend führt beim Start `pnpm install` aus.

## Befehle

| Befehl | Zweck |
| --- | --- |
| `make up` | Alles bauen und starten (Vordergrund, Logs im Terminal) |
| `make down` | Stoppen, Daten bleiben erhalten |
| `make logs` | Logs aller Dienste verfolgen |
| `make psql` | psql in der laufenden Datenbank |
| `make reset` | Stoppen und **alle lokalen Daten löschen** (Datenbank-Volume) |
| `make seed` | Demoverein mit Konten, Mitgliedern, Umfragen und Aufgaben in eine leere Datenbank schreiben (nur Entwicklung) |
| `make gen` | Code aus OpenAPI und SQL neu erzeugen |
| `make test` | Backend-Tests (gegen Postgres) und Frontend-Tests |
| `make lint` | `go vet`, `gofmt`, ESLint, TypeScript |
| `make check` | Lint, Typecheck, Tests, Builds |
| `make ci` | `check` plus Prüfung auf veralteten generierten Code und Produktions-Images, wie die CI |

## Codegenerierung

Drei Dinge werden generiert und eingecheckt. Nie von Hand ändern:

| Quelle | Werkzeug | Ergebnis |
| --- | --- | --- |
| `backend/api/openapi.yaml` | `oapi-codegen` (als `go tool`) | `backend/internal/api/api.gen.go` |
| `backend/internal/store/queries/*.sql` + Migrationen | `sqlc` (Docker-Image) | `backend/internal/store/*.gen.go` |
| `backend/api/openapi.yaml` | `@hey-api/openapi-ts` | `frontend/src/api/gen/` |

Nach jeder Änderung an Spezifikation, Queries oder Migrationen: `make gen`. Die CI schlägt fehl, wenn generierter Code nicht zum Stand der Quellen passt.

## Tests

- **Backend:** Die Tests laufen gegen echtes PostgreSQL. Jeder Test bekommt eine eigene, frisch migrierte Datenbank, die danach gelöscht wird. `make test-backend` startet dafür den `db`-Container und setzt `TEST_DATABASE_URL`. Ohne diese Variable werden Datenbanktests übersprungen.
- **Frontend:** Vitest mit Testing Library, ohne Backend (`fetch` wird gemockt). `src/app/router.test.tsx` rendert die echte App mit dem echten Router.

## Ohne Docker entwickeln

Nur die Datenbank in Docker, Backend und Frontend nativ:

```bash
docker compose up -d db
cd backend && DATABASE_URL='postgres://ehrenamt:ehrenamt@localhost:55432/ehrenamt?sslmode=disable' \
  LOG_FORMAT=text COOKIE_SECURE=false go run ./cmd/server
cd frontend && pnpm install && pnpm dev     # http://localhost:5173, /api → localhost:8080
```

## Neue Migration anlegen

Dateien in `backend/internal/platform/database/migrations/` mit der nächsten fortlaufenden Nummer:

```
000003_create_tasks.up.sql
000003_create_tasks.down.sql
```

Danach `make gen`, damit sqlc das neue Schema kennt. Das Backend wendet Migrationen beim nächsten Start bzw. Hot Reload an. Bereits gemergte Migrationen nie ändern.

## Fehlersuche

- **`port is already allocated`** – ein anderer Prozess nutzt den Host-Port. Port in `.env` ändern.
- **Backend startet nicht, `apply migrations: … Dirty database`** – eine Migration ist halb fehlgeschlagen. Lokal am einfachsten `make reset` und neu starten.
- **Frontend zeigt „Backend: nicht erreichbar“** – `docker compose logs backend` prüfen; meist ein Kompilierfehler, den `air` im Log ausgibt.
- **Admin-Passwort vergessen (lokal)** – `make reset`, `make up`, dann `make seed` oder Ersteinrichtung neu durchlaufen.
