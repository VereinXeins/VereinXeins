# Architektur

Stand: Fundament – Mandanten, Konten, Anmeldung, Bereiche, Ämter, Berechtigungen und Protokoll. Fachfunktionen (Aufgaben, Prozesse, Ablage …) bauen darauf auf.

## Überblick

```mermaid
flowchart LR
    user([Ehrenamtliche im Browser])

    subgraph app[Ehrenamt-App]
        fe[Frontend<br/>React · TypeScript · MUI]
        be[Backend<br/>Go · Echo]
        db[(PostgreSQL)]
    end

    user -->|HTTPS| fe
    fe -->|"/api/* (JSON, Session-Cookie)"| be
    be -->|pgx / sqlc| db
```

- **Frontend** – Single-Page-App. Spricht ausschließlich über `/api/*` mit dem Backend. Zugriffsregeln im Frontend dienen nur der Bedienbarkeit.
- **Backend** – ein Go-Binary, ein „modularer Monolith“: jedes Fachgebiet ist ein eigenes Paket. Hält alle Geschäftsregeln, Berechtigungen und Validierung. Migriert die Datenbank lokal beim Start, im Deployment in einem eigenen Schritt.
- **PostgreSQL** – einzige Datenhaltung. Schema nur über Migrationen.
- **API-Vertrag** – [`backend/api/openapi.yaml`](../backend/api/openapi.yaml). Backend-Interfaces und Frontend-Client werden daraus generiert ([ADR-0009](adr/0009-openapi-spec-first.md)).

Frontend und Backend erscheinen dem Browser unter **einem Origin**: lokal leitet Vite `/api` an das Backend weiter, in Produktion Caddy. Dadurch kein CORS, und das Session-Cookie kann `SameSite=Strict` sein.

## Produktion

```mermaid
flowchart TB
    user(["Ehrenamtliche<br/>im Browser"])
    dev(["Entwickler"])

    subgraph github["GitHub"]
        direction LR
        repo["Repository<br/>main"]
        ci["CI<br/>Lint · Tests · Builds"]
        deploy["Deploy-Workflow"]
        ghcr[("Container Registry<br/>Images je Commit")]
        repo --> ci -->|grün| deploy -->|baut| ghcr
    end

    subgraph vm["Azure-VM · Docker"]
        subgraph web["Netz web"]
            caddy["Caddy<br/>HTTPS · Zertifikate · Header"]
            fe["Frontend<br/>nginx · React + MUI"]
            be["Backend<br/>Go · Echo"]
        end
        subgraph data["Netz data · ohne Internet"]
            migrate["migrate<br/>nur beim Deployment"]
            db[("PostgreSQL 17")]
        end
        backups[/"Sicherungen<br/>letzte 14, nur auf der VM"/]
    end

    user ==>|"HTTPS 443"| caddy
    caddy -->|"Seiten"| fe
    caddy -->|"/api/*"| be
    be -->|"Rolle app"| db
    migrate -->|"Rolle owner"| db
    db -.->|"vor jedem Deployment"| backups

    dev -->|"Merge"| repo
    deploy -->|"SSH 22, nur während des Laufs offen: deploy.sh"| vm
    ghcr -.->|"Images laden"| vm

    classDef navy fill:#14203a,stroke:#cbab6c,color:#ffffff
    classDef gold fill:#cbab6c,stroke:#14203a,color:#14203a
    classDef light fill:#ffffff,stroke:#14203a,color:#14203a
    class caddy,fe,be,db navy
    class user,dev gold
    class repo,ci,deploy,ghcr,migrate,backups light
```

Einrichtung, Ablauf und Betrieb: [deployment.md](deployment.md).

## Lokale Laufzeit

```mermaid
flowchart LR
    browser([Browser]) -->|localhost:15173| vite
    subgraph compose[docker compose]
        vite[frontend<br/>Vite Dev-Server<br/>Hot Reload]
        api[backend<br/>air<br/>Hot Reload]
        pg[(db<br/>postgres:17)]
    end
    vite -->|"/api → backend:8080"| api
    api -->|db:5432| pg
    dev([Code im Repo]) -.Bind-Mount.-> vite
    dev -.Bind-Mount.-> api
```

Details: [lokale-entwicklung.md](lokale-entwicklung.md).

## Frontend und Backend

Der API-Vertrag ist die gemeinsame Quelle: Aus ihm entstehen der Client im Frontend und die Schnittstellen im Backend. Passt eine Seite nicht mehr zum Vertrag, schlagen Typprüfung oder CI fehl.

```mermaid
flowchart LR
    subgraph fe["Frontend"]
        page["Seite<br/>features/*"]
        cache["TanStack Query<br/>Cache"]
        client["API-Client<br/>api/gen"]
        page <-->|"useQuery · useMutation"| cache
        cache <--> client
    end

    spec[/"openapi.yaml<br/>API-Vertrag"/]

    subgraph be["Backend"]
        validator["Validator<br/>Schema · Anmeldung"]
        handler["Handler<br/>internal/*"]
        service["Service<br/>Regeln · Rechte"]
        validator --> handler --> service
    end

    db[("PostgreSQL")]

    client <==>|"JSON über /api/*<br/>Session-Cookie"| validator
    service <--> db
    spec -.->|"generiert"| client
    spec -.->|"generiert"| handler
    spec -.->|"prüft gegen"| validator

    classDef navy fill:#14203a,stroke:#cbab6c,color:#ffffff
    classDef gold fill:#cbab6c,stroke:#14203a,color:#14203a
    classDef light fill:#ffffff,stroke:#14203a,color:#14203a
    class page,cache,validator,handler,service,db navy
    class spec gold
    class client light
```

Nach einer Änderung verwirft die Seite die betroffenen Einträge im Cache, die Daten werden neu geladen. Welche Seite welche Endpunkte und Tabellen nutzt:

| Seite | Endpunkte | Paket | Tabellen (ohne Protokoll) |
| --- | --- | --- | --- |
| Ersteinrichtung der App | `/api/setup` | `auth` | `tenants`, `users`, `memberships`, `sessions` |
| Anmelden, Abmelden, Passwort | `/api/auth/*` | `auth` | `users`, `sessions`, `login_failures` |
| Mein Profil | `/api/auth/me`, `/api/auth/display-name`, `/api/auth/picture`, `/api/auth/password`, `/api/overview` | `auth`, `areas` | `users`, `user_pictures`, `memberships`, `sessions`, `login_failures`, `areas`, `user_areas`, `offices` |
| Start | `/api/overview`; mit eingeschalteter App-Funktion `/api/my-tasks` und je Verein `…/surveys` | `areas`, `appfunctions/tasks`, `appfunctions/surveys` | `areas`, `user_areas`, `offices`, `tasks.*`, `surveys.*`, über alle eigenen Mandanten |
| Ersteinrichtung eines Vereins | `…/setup`, dazu die Endpunkte von Bereiche & Ämter, Konten, Mitglieder, Kanäle und Ressorts & Rechte | `tenantsetup`, `areas`, `users`, `members`, `channels`, `departments` | `tenants` und die Tabellen dieser Seiten |
| Bereiche & Ämter | `…/areas`, `…/areas/{id}/offices`, `…/offices/{id}`; zum Besetzen zusätzlich `…/office-holders` und, bei eingeschalteten Aufgaben, `…/task-assignees` für den Hinweis auf fehlenden Zugang | `areas` | `areas`, `offices`, `user_areas`, `memberships`, `users` |
| Konten | `…/users`, `…/assignable-areas`, `…/departments` | `users`, `areas`, `departments` | `users`, `memberships`, `membership_departments`, `departments`, `user_areas`, `areas`, `sessions` |
| Ressorts und Rechte | `…/departments`, `…/departments/{department}`, `…/departments/{department}/permissions`, `…/department-permissions`, `…/permissions` | `departments` | `departments`, `department_permissions`, `membership_departments` |
| Mitglieder | `…/members`, `…/members/{id}`, `…/members/import` | `members` | `members` |
| Kanäle | `…/channels`, `…/channels/{channel}` | `channels` | `tenant_channels` |
| Postfach des Vereins | `…/mailbox`, `…/mailbox/test`, `…/mailbox/microsoft/login`, `…/mailbox/microsoft` | `mail` | `tenant_mailboxes` |
| Umfragen | `…/surveys`, `…/surveys/{id}`, `…/surveys/{id}/invitation`, `…/surveys/{id}/start`, `…/surveys/{id}/mails/repeat`, `…/surveys/{id}/viewers`, `…/surveys/{id}/viewer-candidates`, `…/surveys/{id}/distribution`, `…/surveys/{id}/reminders`, `…/surveys/{id}/automatic-reminders`, `…/surveys/{id}/results`, `…/surveys/{id}/answers/{answerId}/member` | `appfunctions/surveys`, `users`, `members`, `mail` | `surveys.*`, `mail_messages`, `memberships`, `users`, `members` |
| Prozesse | `/api/my-process-steps`, `…/processes`, `…/process-runs`, `…/process-runs/{id}`, `…/process-runs/{id}/responsible`, `…/process-runs/{id}/state`, `…/process-runs/{id}/steps/{stepId}/actions` | `processes`, `users` | `processes.*`, `memberships`, `users` |
| Aufgaben | `…/tasks`, `…/tasks/{id}`, `…/tasks/{id}/status`, `…/tasks/{id}/steps`, `…/tasks/{id}/steps/{stepId}`, `…/tasks/{id}/step-order`, `…/tasks/{id}/comments`, `…/task-assignees`, `…/task-offices`, `…/task-labels`, `…/task-labels/{id}`, `…/task-labels/{id}/merge`, `…/task-columns`, `…/task-columns/{status}`, `…/areas` | `appfunctions/tasks`, `areas`, `users` | `tasks.*`, `areas`, `offices`, `user_areas`, `memberships`, `users` |
| Privater Raum, Seite „Privat“ | `/api/private-space`, dazu die Endpunkte von Aufgaben | `privatespace`, `appfunctions/tasks` | `tenants`, `memberships`, `departments`, `membership_departments`, `department_permissions`, `areas`, `tenant_app_functions`, `tasks.*` |
| Umfrage beantworten (ohne Anmeldung) | `/api/public/tenants/{tenantId}/survey`, `…/survey/response` | `appfunctions/surveys`, `tenantfunctions` | `surveys.*`, `tenant_app_functions`, `tenants` |
| Protokoll | `…/audit` | `audit` | `audit_log`, `users`, `members` |
| Betrieb: Vereine | `/api/platform/tenants`, `/api/platform/password-reset` | `tenants`, `users` | `tenants`, `memberships`, `users`, `sessions` |
| Betrieb: App-Funktionen je Verein | `/api/platform/tenants/{tenantId}/app-functions`, `/api/platform/tenants/{tenantId}/app-functions/{appFunctionKey}` | `tenantfunctions` | `tenant_app_functions`, `tenants` |
| Betrieb: Betriebsprotokoll | `/api/platform/audit` | `audit` | `audit_log`, nur Einträge ohne Mandant |
| Betrieb: Systemstatus | `/api/health` | `system` | – |

`…` steht für `/api/tenants/{tenantId}`. Jede Anfrage mit Anmeldung liest außerdem `sessions`, `users`, `memberships`, `membership_departments`, `departments`, `department_permissions`, `tenant_app_functions` und `tenants`; jede fachliche Änderung schreibt `audit_log`.

## Ablauf einer Anfrage

```mermaid
sequenceDiagram
    participant B as Browser
    participant M as Middleware
    participant V as OpenAPI-Validator
    participant H as Handler (Fachpaket)
    participant S as Service (Fachpaket)
    participant D as PostgreSQL
    B->>M: PUT /api/tenants/…/areas/7 (Cookie)
    M->>M: Anfragen fremder Webseiten ablehnen (403)
    M->>D: Session-Token-Hash → Konto + Mitgliedschaften
    M->>M: Konto in den Kontext,<br/>Pflicht-Passwortwechsel prüfen
    M->>V: weiter
    V->>V: Schema + security prüfen<br/>(400 / 401)
    V->>H: gültige, typisierte Anfrage
    H->>H: Konto + tenantId → Principal,<br/>ohne Mitgliedschaft 403
    H->>S: Update(principal, id, input)
    S->>S: Recht prüfen (403)
    S->>D: BEGIN · Mandant setzen · UPDATE areas · INSERT audit_log · COMMIT
    S-->>H: Ergebnis
    H-->>B: 200 JSON
```

Fehler aus allen Schichten landen im zentralen Error-Handler und werden zu `{"code","message"}` mit passendem Status (`invalid` 400, `unauthenticated` 401, `forbidden`/`password_change_required` 403, `not_found` 404, `conflict`, `outdated` und `account_changed` 409, `rate_limited` 429).

Alle Antworten der API tragen `Cache-Control: no-store`.

**Dauer einer Anmeldung:** Eine Sitzung endet nach `SESSION_TTL`, und schon vorher, wenn sie `SESSION_IDLE_TTL` lang nicht benutzt wurde. Dass sie benutzt wird, vermerkt die App höchstens einmal je Stunde (`sessions.last_seen_at`). Ein vorläufiges Passwort gilt sieben Tage (`users.password_set_at`); danach muss ein Admin oder Betreiber es neu setzen.

**Spur der Anmeldungen:** Gelungene, gescheiterte und gesperrte Anmeldungen stehen mit Konto-ID und Adresse im Log des Backends, nicht im Protokoll. Der eingegebene Name steht nicht dabei, weil dort auch Passwörter landen.

**Öffentliche Routen:** `/api/public/*` braucht kein Konto. Je Adresse sind 30 Anfragen auf einmal erlaubt, danach eine alle zwei Sekunden (`httpapi.limitPublic`, Zähler im Speicher des Backends). Eine Umfrage nimmt höchstens 5000 Antworten an.

**Kontowechsel in einem anderen Tab:** Alle Tabs teilen sich das Session-Cookie. Meldet sich in einem zweiten Tab ein anderes Konto an, gehört der erste noch zum alten. Deshalb nennt das Frontend, sobald das eigene Konto geladen ist, bei jeder Anfrage über den API-Client mit `X-Expected-Account` das Konto, für das die Seite geladen wurde (`features/auth/accountGuard.ts`). Passt es nicht zur Sitzung, lehnt `auth.Middleware` jede Anfrage mit `account_changed` ab, auch lesende. Die Seite zeigt dann einen Dialog, der mit dem neuen Konto neu lädt. Beim Zurückkehren in einen Tab wird das eigene Konto immer neu geladen, damit der Hinweis sofort kommt. Abmelden lädt die Seite neu, damit nichts mehr für das alte Konto weiterläuft. Ohne den Header gilt wie bisher das Konto der Sitzung.

**Anmeldung unter Last:** Ein Anmeldeversuch zählt schon vor der Passwortprüfung als Fehlversuch und wird bei Erfolg wieder gelöscht, damit parallele Versuche das Limit nicht umgehen. Innerhalb von 15 Minuten gelten drei Grenzen: 8 Fehlversuche je Anmeldename von derselben Adresse, 30 je Adresse und 100 je Anmeldename insgesamt. Die erste trifft nur, wer rät; so kann niemand ein fremdes Konto mit wenigen Anfragen aussperren. Die dritte bremst Raten von vielen Adressen. Dasselbe Limit gilt für das bisherige Passwort beim Passwortwechsel. IPv6-Adressen zählen je /64-Netz (`platform/clientip`). Höchstens zwei Passwörter werden gleichzeitig gehasht, weil jeder Vorgang 19 MiB Speicher braucht; weitere warten.

## Mandanten

Jeder Verein und jeder Bezirk ist ein Mandant ([ADR-0013](adr/0013-mandantenfaehigkeit.md)). Eine Person hat ein Konto und je Mandant eine Mitgliedschaft mit eigenen Ressorts und Rechten.

- **Der Mandant steht in der URL**, in der API (`/api/tenants/{tenantId}/…`) und im Browser (`/vereine/{tenantId}/…`). So arbeitet jeder Browser-Tab in seinem Verein, und der Query-Cache ist je Verein getrennt.
- `access.Account` ist die angemeldete Person mit ihren Mitgliedschaften, `access.Principal` diese Person in einem Mandanten. `access.MustPrincipal(ctx, req.TenantId)` lehnt fremde und unbekannte Mandanten gleich ab (403).
- Jeder Zugriff auf Mandantendaten, auch lesend, läuft in `database.InTenant` und filtert zusätzlich selbst nach `tenant_id`. Lesen mit mehreren Abfragen, die denselben Stand sehen müssen, etwa Rechteprüfung und Daten, läuft in `database.InTenantSnapshot`.
- **Row-Level Security** ist die zweite Schutzschicht: Vergisst eine Abfrage den Filter, liefert die Datenbank trotzdem nur Zeilen des gesetzten Mandanten, ohne Mandant gar keine. Fremdschlüssel zwischen Mandantentabellen enthalten `tenant_id`, Verweise über Mandanten hinweg lehnt die Datenbank ab.
- Row-Level Security gilt nicht für den Eigentümer der Tabellen und Superuser. Auf dem Server und in den Integrationstests verbindet sich die Anwendung mit einer eingeschränkten Rolle; lokal mit `make up` ist sie Superuser, dort greift nur der Filter im Code.
- **Neue Tabelle mit Mandantendaten:** `tenant_id uuid NOT NULL`, `UNIQUE (tenant_id, id)`, falls andere darauf verweisen, Row-Level Security mit `USING (tenant_id = current_tenant())`. Fehlt sie, schlägt `TestEveryTenantTableHasRowLevelSecurity` fehl. Eine Migration, die Daten ändert, läuft als Eigentümer und sieht alle Mandanten.
- **Gesperrter Mandant** (`tenants.active = false`): Niemand kann ihn öffnen, auch seine Admins nicht. Die Daten bleiben erhalten.
- Eine Transaktion sieht nur einen Mandanten. Was mehrere umfasst (`/api/overview`, `/api/my-tasks`), fragt je Mitgliedschaft einzeln ab.
- **Privater Raum** ([ADR-0020](adr/0020-privater-raum.md)): ein Mandant der Art `private` mit dem Konto in `owner_id` als einzigem Mitglied. Er steht in `access.Account.Private`, nie in `Memberships`: Wer ihn vergisst, zeigt Privates nicht an, statt es preiszugeben. `access.MustPrincipal` lehnt ihn auch für den Eigentümer ab; hinein kommt nur, wer `access.MustPrincipalWithPrivate` aufruft, zurzeit allein `appfunctions/tasks`. `access.Principal.Private` sagt dem Service, wo er ist.
- `privatespace.Ensure` legt ihn in einer Transaktion an: Mandant, Ressort `private` mit allen Rechten der App-Funktionen, die `app.go` nennt, Mitgliedschaft ohne Admin, ein Bereich, eingeschaltete App-Funktionen und ein Eintrag im Protokoll dieses Mandanten. Gleichzeitige Aufrufe ergeben denselben Raum. Das Betriebsprotokoll erfährt nichts davon.
- **Keine Spur in fremden Nummern:** Lücken zwischen fortlaufenden Nummern verrieten sonst, wie viel in privaten Räumen geschieht. Protokolleinträge privater Räume zählen deshalb in einer eigenen Folge abwärts ab -1, und ihr Bereich trägt die Kontonummer des Eigentümers mit Minus. Was dort sonst entsteht, hat eine UUID. `TestPrivateActivityLeavesNoGapsInIDs` vergleicht alle Folgen der Datenbank vor und nach privater Nutzung; was im privaten Raum neu möglich wird, dort ergänzen. Das Protokoll eines privaten Raums ist über die API nicht lesbar; wer das ändert, muss anders sortieren, denn die neuesten Einträge haben dort die kleinste Nummer.
- **Neue Abfrage auf `tenants` oder `memberships`:** entscheiden, ob private Räume dazugehören; fast immer nicht (`kind <> 'private'`). `ListTenants`, `GetTenant` und `LockTenant` kennen sie nicht, Hintergrundaufträge und Betreiber sehen sie dadurch nie. `private_space_test.go` prüft jede Operation der API mit der Kennung eines privaten Raums.
- **Plattformdaten** ohne Mandant: `tenants`, `users`, `user_pictures`, `memberships`, `departments`, `membership_departments`, `department_permissions`, `tenant_app_functions`, `sessions`, `login_failures`. `departments`, `membership_departments` und `department_permissions` nennen zwar einen Mandanten, haben aber wie `memberships` keine Row-Level Security: Die Anmeldung liest Ressorts und Rechte aller Vereine eines Kontos, bevor ein Mandant gesetzt ist. Jede Abfrage filtert trotzdem nach `tenant_id`, und ein zusammengesetzter Fremdschlüssel verhindert Rechte für Ressorts eines anderen Mandanten. Gelesen und geschrieben werden `memberships.admin` und `membership_departments`. Gespeicherte Ressorts und Rechte fasst der Start nicht an. Protokolleinträge ohne `tenant_id` sind Plattformereignisse, etwa ein angelegter Mandant, eine für einen Mandanten eingeschaltete App-Funktion oder eine Änderung am eigenen Profil (Name, Bild, Passwort). Nur Betreiber sehen sie.

## Backend (`backend/`)

```
backend/
  api/openapi.yaml          API-Vertrag (Quelle der Wahrheit)
  cmd/server/               Einstieg: Konfiguration, Migration, Pool, HTTP-Server
  cmd/fakemicrosoft/        nachgebautes Microsoft 365 für die lokale Entwicklung
  cmd/seed/                 Demodaten für die lokale Entwicklung (make seed)
  internal/
    app/                    Verdrahtung: Services + Handler → ein http.Handler
    api/                    generiert (oapi-codegen): Modelle, Strict-Server-Interface
    store/                  generiert (sqlc): typisierte Queries; queries/*.sql von Hand
    platform/
      config/               Umgebungsvariablen
      database/             Pool, Migrationen (go:embed), InTx, InTenant, InTenantSnapshot
      jobs/                 Hintergrundaufträge mit River; kein anderes Paket kennt River
      httpapi/              Echo, Middleware-Kette, Validator, Fehlerformat
    apperr/                 Fehler mit stabilem Code und deutscher Meldung
    access/                 Principal, Rechte, Bereichssichtbarkeit
    audit/                  Protokoll schreiben (in der Transaktion) und lesen
    auth/                   Passwörter, Sessions, Login, Ersteinrichtung, Middleware
    users/                  Kontoverwaltung (Admins)
    tenants/                Mandanten anlegen und sperren (Betreiber)
    privatespace/           privater Raum eines Kontos
    areas/                  Bereiche und Ämter
    members/                Mitglieder und ihre Zielgruppen
    channels/               Kanäle, über die ein Verein Menschen erreicht
    departments/            Ressorts eines Vereins: die zehn aus den Prozessen und eigene
    mail/                   Postfach des Vereins und Versand darüber
    tenantfunctions/          App-Funktionen je Verein ein- und ausschalten
    tenantsetup/            Stand der Ersteinrichtung eines Vereins
    appfunctions/surveys/        App-Funktion „Umfragen“ für den Prozess S01 (Prozessmodul M-07)
    appfunctions/tasks/          App-Funktion „Aufgaben“
    processes/              Prozesse: Beschreibung, Durchgänge und Schritte; sample/ ist ein erfundener Prozess
    architecture/           Test für die Grenzen zwischen Kern, App-Funktionen und Prozessen
    system/                 Health-Check
    devseed/                Demoverein und -konten über die regulären Services
    testsupport/            frische Testdatenbank je Test
```

**Schichten und Abhängigkeiten.** Ein Pfeil bedeutet „nutzt“. Der Übersicht halber fehlen `apperr` und `api`, die Hilfspakete `config`, `devseed` und `testsupport` sowie die direkten Zugriffe der Fachpakete auf `store`.

```mermaid
flowchart TB
    subgraph entry["Einstieg"]
        cmd["cmd/server<br/>serve · migrate · seed"]
        app["app<br/>Verdrahtung"]
        http["platform/httpapi<br/>Middleware · Fehlerformat"]
        cmd --> app --> http
    end

    subgraph domain["Fachpakete: Handler + Service"]
        tenants["tenants<br/>Mandanten"]
        privatespace["privatespace<br/>Privater Raum"]
        users["users<br/>Konten"]
        auth["auth<br/>Anmeldung · Sessions"]
        areas["areas<br/>Bereiche · Ämter"]
        members["members<br/>Mitglieder"]
        channels["channels<br/>Kanäle"]
        mail["mail<br/>Postfach"]
        tenantfunctions["tenantfunctions<br/>Freischaltung der App-Funktionen"]
        tenantsetup["tenantsetup<br/>Stand der Ersteinrichtung"]
        system["system<br/>Health-Check"]
        tenants --> users --> auth --> areas
    end

    subgraph modules["App-Funktionen"]
        surveys["appfunctions/surveys<br/>Umfragen"]
        tasks["appfunctions/tasks<br/>Aufgaben"]
    end

    processes["processes<br/>Prozesse"]

    subgraph core["Gemeinsamer Kern"]
        audit["audit<br/>Protokoll"]
        access["access<br/>Principal · Rechte · Bereiche"]
        audit --> access
    end

    subgraph persistence["Datenzugriff"]
        database["platform/database<br/>Transaktion · Migrationen"]
        store["store<br/>sqlc, generiert"]
        jobs["platform/jobs<br/>Hintergrundaufträge"]
        database --> store
    end

    pg[("PostgreSQL")]

    app --> domain
    app --> modules
    app --> processes
    cmd --> jobs
    jobs --> pg
    processes --> users & tenantfunctions
    surveys --> members & users & tenantfunctions & mail
    tasks --> areas & users & tenantfunctions
    tenants & privatespace & users & auth & areas & members & channels & tenantfunctions & tenantsetup & surveys & tasks & processes --> core
    tenants & privatespace & users & auth & areas & members & channels & tenantfunctions & tenantsetup & surveys & tasks & processes --> database
    core --> store
    store --> pg
    system -->|"Ping"| pg

    classDef navy fill:#14203a,stroke:#cbab6c,color:#ffffff
    classDef gold fill:#cbab6c,stroke:#14203a,color:#14203a
    classDef light fill:#ffffff,stroke:#14203a,color:#14203a
    class cmd,app,http light
    class tenants,privatespace,users,auth,areas,members,channels,tenantfunctions,tenantsetup,surveys,tasks,processes,system navy
    class audit,access gold
    class database,store,pg navy
```

**Aufbau eines Fachpakets** (z. B. `areas`):

- `service.go` – Fachlogik. Erhält den `access.Principal`, prüft Berechtigungen, validiert fachlich, schreibt über `database.InTenant` und `audit.Record`.
- `handler.go` – implementiert die generierten Operationen, übersetzt zwischen API-Typen und Service.
- SQL liegt in `internal/store/queries/<fachgebiet>.sql`.

**Keine Namen im Protokoll:** `Summary` und `Details` enthalten für Personen nur die ID, nie Name oder Anmeldename ([ADR-0016](adr/0016-lebenszyklus-und-loeschung.md)). Die Anzeige löst handelnde und betroffene Person auf. Einträge von vor dieser Regel enthalten noch Namen.

**Gleichzeitige Änderungen:** Wer ein Objekt ändert oder löscht, sperrt zuerst dessen Zeile (`LockArea`, `LockOffice`, …) und liest danach den bisherigen Stand. Nur so stimmt `before` im Protokoll, und nur so entsteht bei zwei gleichzeitigen Löschungen ein einziger Eintrag. Konten werden immer vor Ämtern gesperrt, sonst drohen Deadlocks. Eine Eingabe, die nichts ändert, wird nicht protokolliert.

**Überholte Eingaben:** Mandanten, Mitgliedschaften, Bereiche, Ämter, Mitglieder, Umfragen, Aufgaben, Labels, Spalten des Aufgaben-Boards und Durchgänge von Prozessen tragen eine `version`, die jede Änderung erhöht, auch eine indirekte wie das Freiwerden eines Amts. Wer ändert, schickt die Version mit, die er gelesen hat; `apperr.CheckVersion` lehnt eine überholte mit `outdated` ab. Eine Eingabe, die dem gespeicherten Stand schon entspricht, ist kein Konflikt. Löschen prüft die Version nicht. Auch `users` trägt eine `version`; sie zählt nur Änderungen am Namen und schützt das Ändern des eigenen Namens. Dabei erhöht sich auch die Version aller Mitgliedschaften, weil Admins den Namen dort bearbeiten. Das Profilbild hat keine Version: Nur die Person selbst ändert es, und es wird immer als Ganzes ersetzt. Im Frontend behält der Dialog die Eingaben, zeigt den jetzt gespeicherten Stand und bietet „Trotzdem speichern“ an (`useEditBase`, `LatestState`). Im [Fenster einer Aufgabe](#aufgaben) speichert jedes Feld für sich und fragt nur, wenn jemand anderes dasselbe Feld geändert hat.

**Ersteinrichtung eines Vereins:** Ob ein Schritt erledigt ist, ergibt sich aus den Daten: ein aktiver Bereich, ein besetztes Amt, ein aktives Mitglied, ein genutzter Kanal, ein Standardressort, dessen Rechte vom Standard abweichen. Wem der Standard passt, bestätigt ihn im letzten Schritt mit „Standard übernehmen“; das steht als `permissions` bei den übersprungenen Schritten und zählt dort als erledigt. Gespeichert wird nur, was sich daraus nicht ablesen lässt: übersprungene Schritte und der Abschluss. Beides liegt in `tenants` und kommt mit `/api/auth/me` (`Tenant.setup`, nur für Admins), weil Navigation und Routen es vor der ersten Seite brauchen. Die eigene `setup_version` verhindert, dass die Einrichtung offene Eingaben der Betreiber überholt. Ein leerer Verein öffnet beim ersten Aufruf der Übersicht die Ersteinrichtung, je Konto und Browser nur einmal (`localStorage`). Leer heißt: keine Bereiche, keine Mitglieder und nur ein Konto. Vereine, die bei Einführung schon Bereiche, Mitglieder, Umfragen oder mehrere Konten hatten, gelten als eingerichtet.

**Kontakt zu Mitgliedern:** Ist eine E-Mail-Adresse hinterlegt, darf der Verein dorthin schreiben, solange `email_allowed` nicht abgeschaltet ist. Das gilt auch für importierte Mitglieder. `preferred_channel` ist ein Wunsch und bleibt leer, wenn keiner bekannt ist; E-Mail geht nur mit erlaubter Adresse. Bei Mitgliedern mit Elternteil gilt beides für das Elternteil. Einladungen zu Umfragen gehen an jede erlaubte Adresse, auch wenn jemand einen anderen Kanal bevorzugt. Der Wunsch steht dann neben dem Namen.

**Postfach eines Vereins:** Die App hat keinen eigenen Mailversand, `internal/mail` verschickt über das Postfach des Vereins: am Mailserver mit Passwort (über `go-mail`) oder bei Microsoft 365 mit einer Anmeldung bei Microsoft.

- Angaben und Testmail brauchen das Recht `mailbox.manage`. Eine Testmail geht an den Anmeldenamen der Person, die testet. `tested_at` heißt nur, dass der Mailserver sie angenommen hat. Jede Änderung der Angaben setzt es zurück.
- Das Passwort liegt mit AES-256-GCM verschlüsselt in der Datenbank und gehört fest zum Verein. Die API gibt es nie zurück. Ändern sich Server, Port oder Benutzername, muss es neu eingegeben werden, sonst ließe es sich an einen fremden Server schicken.
- Port 465 ist von Anfang an verschlüsselt, auf 587 ist STARTTLS Pflicht. Das Zertifikat wird geprüft.
- Adressen im eigenen Netz und auf dem Server selbst sind gesperrt. Geprüft wird die Adresse, zu der die Verbindung wirklich geht, nicht der eingegebene Name.
- Gesendet wird außerhalb einer Transaktion, höchstens 20 Sekunden je Mail. Fehler werden in vier Arten übersetzt (nicht erreichbar, nicht sicher, Anmeldung abgelehnt, Mail abgelehnt); die Antwort des Servers steht nicht im Log, weil sie Adressen enthalten kann.

**Mails an Mitglieder:** `internal/mail` führt eine Liste (`mail_messages`) mit einer Zeile je Mitglied und Anlass. Bisher nutzen sie die Einladungen und Erinnerungen zu Umfragen.

- Eine App-Funktion meldet mit `WrittenBy` an, wer die Mails eines Anlasses schreibt, und legt sie mit `Send` in derselben Transaktion an wie die Änderung, die sie auslöst. Dort entsteht auch der Protokolleintrag. `Mails` liest den Stand, `Repeat` verschickt fehlgeschlagene und entfallene erneut.
- Text und Adresse werden nicht gespeichert, sondern erst beim Versand gelesen. Dabei entfällt eine Mail, wenn das Mitglied inaktiv ist, keine Adresse hat oder keine Mails möchte, der Kanal E-Mail aus ist oder die App-Funktion sie nicht mehr braucht.
- Ein Auftrag je Verein verschickt nacheinander mit zwei Sekunden Abstand und macht nach 30 Sekunden anderen Vereinen Platz. `not_before` sorgt dafür, dass zwei Aufträge nie dieselbe Mail nehmen; nach einem Absturz ist sie nach fünf Minuten wieder frei.
- Lehnt der Mailserver eine Adresse ab, schlägt nur diese Mail fehl. Ist er nicht erreichbar oder lässt das Postfach nicht senden, wartet der ganze Verein und versucht es mit wachsenden Pausen erneut. Nach 22 Stunden ohne Erfolg gilt eine Mail als fehlgeschlagen.
- Nimmt er die Anmeldung nicht mehr an, hält der Versand des Vereins an (`login_refused` oder leeres `login_renewed_at`, dazu leeres `tested_at`). Die nächste erfolgreiche Testmail setzt ihn fort; die Pause zählt nicht als Zeit ohne Erfolg. Ein zurückgesicherter Stand hat keine Aufträge mehr, auch dort bringt eine Testmail wartende Mails wieder in Gang.
- Im Protokoll stehen abgelehnte und aufgegebene Mails sowie eine verlorene Anmeldung. Verschickte und entfallene stehen nur in `mail_messages`, sonst ginge das Protokoll in ihnen unter.
- Solange `MAIL_ALL_RECIPIENTS` aus ist, gehen Mails nur an Adressen, die im selben Verein ein aktives Konto haben. Alle anderen entfallen.

**Einladungen zu Umfragen:** Vor dem Start zeigt `…/invitation` den Text an einem Beispiel, wie viele Personen eine Mail bekommen und warum die anderen keine. Verschickt wird nur mit `sendMails` beim Start; ohne bereites Postfach lehnt der Server das ab. Jedes Mitglied bekommt eine eigene Mail, bei Kindern geht sie an das Elternteil und nennt das Kind. Auch wer nicht erreichbar ist, bekommt eine Zeile, damit der Grund sichtbar bleibt; die Seite weist darauf hin, diese Personen selbst einzuladen oder zu erinnern. Hat jemand schon geantwortet oder ist die Frist vorbei, entfällt die Mail. „Verschickt“ heißt: vom Mailserver angenommen, nicht zugestellt.

**Erinnerungen an Umfragen:** Startet eine Umfrage mit Mails, erinnert die App selbst (`automatic_reminders`). Alle 15 Minuten sucht ein Auftrag in allen Vereinen, was fällig ist: Tag 3 und Tag 6 nach dem Start, ab 8 Uhr. Dann bekommen alle ohne zugeordnete Antwort eine Mail, bei anonymen Umfragen alle.

- Versäumtes holt er am selben Tag bis 20 Uhr oder an einem der nächsten nach. Er wartet, solange das Postfach nicht bereit ist oder frühere Mails der Umfrage noch warten. Am Tag einer verschickten Mail folgt keine Erinnerung.
- Die verantwortliche Person kann die Erinnerungen anhalten und fortsetzen. Wartende entfallen dann. Angehalten oder ohne Mails gestartet, zeigt die App fällige Erinnerungen zum Verteilen von Hand.
- Eine Erinnerung, die nicht mehr vor das Ende der Frist passt, entfällt.

**Postfach mit Microsoft verbinden:** Der Admin meldet sich im Browser bei Microsoft an (OAuth 2.0, Authorization Code mit PKCE). Die App bekommt nie das Passwort, sondern ein Refresh Token, das wie ein Passwort verschlüsselt in `password` liegt. Das geht nur, wenn die App bei Microsoft registriert ist ([deployment.md](deployment.md#anmeldung-bei-microsoft)); sonst fehlt der Knopf.

```mermaid
sequenceDiagram
    actor A as Admin
    participant F as Frontend
    participant B as Backend
    participant M as Microsoft
    A->>F: Mit Microsoft verbinden
    F->>B: POST …/mailbox/microsoft/login
    B-->>F: Adresse mit versiegeltem state
    F->>M: Browser wechselt zu Microsoft
    A->>M: anmelden, zustimmen
    M->>F: zurück auf /postfach/microsoft mit code und state
    F->>B: POST …/mailbox/microsoft
    B->>M: code gegen Tokens tauschen, Adresse und Namen lesen
    B-->>F: verbundenes Postfach, Testmail als nächster Schritt
```

- Microsoft leitet auf eine Seite des Frontends zurück, nicht auf die API: Das Sitzungs-Cookie ist `SameSite=Strict` und käme bei einem Aufruf von außen nicht mit.
- `state` ist mit `MAIL_KEY` für den Verein versiegelt und enthält Konto, PKCE-Prüfwert, Ablauf (eine Stunde) und die Version des Postfachs. Nur wer die Anmeldung begonnen hat, kann sie abschließen, und wer inzwischen etwas anderes gespeichert hat, wird nicht überschrieben. In der Datenbank steht dazu nichts.
- Die App darf nur Mails verschicken und das eigene Profil lesen (`Mail.Send`, `User.Read`), keine Mails lesen. Adresse und Absendername kommen von Microsoft.
- Verschickt wird über Microsoft Graph (`/me/sendMail`). „Authentifiziertes SMTP“ muss dafür nicht eingeschaltet sein, und die Mail liegt unter „Gesendete Elemente“.
- Ein Refresh Token gilt 90 Tage und wird bei jeder Benutzung durch ein neues ersetzt. Ein täglicher Hintergrundauftrag erneuert Anmeldungen, die älter als 30 Tage sind. Das erhöht weder die Version noch steht es im Protokoll.
- Nimmt Microsoft die Anmeldung nicht mehr an, etwa weil jemand den Zugriff entzogen hat, wird `login_renewed_at` leer, die Testmail zählt nicht mehr und das Protokoll bekommt einen Eintrag. Wer das Postfach verwaltet, sieht beim Kanal E-Mail, dass neu zu verbinden ist. Ein Ausfall bei Microsoft oder ein abgelaufenes Geheimnis der App ändert daran nichts.
- Freigegebene Postfächer ohne eigene Anmeldung gehen nicht, nur das Postfach des angemeldeten Kontos.

**Kanäle eines Vereins:** Die sechs Kanäle (E-Mail, WhatsApp, Signal, Website, Aushang, persönlich) stehen in `internal/channels`, gespeichert wird nur, was der Verein daran ändert. Fehlt die Zeile, gilt der Kanal als nicht genutzt mit Version 1; deshalb sperrt eine Änderung die Zeile des Vereins in `tenants`. Umfragen nennen beim Verteilen die genutzten Kanäle mit ihrem Hinweis. Der Hinweis ist Freitext für alle Konten des Vereins und steht nicht im Protokoll, dort steht nur, dass er geändert wurde. Verschickt wird nur über E-Mail, siehe „Mails an Mitglieder“.

**Profilbild:** Der Browser schneidet das gewählte Foto quadratisch zu und verkleinert es auf 256 × 256 Pixel; dabei entfallen auch die Metadaten des Fotos, etwa der Aufnahmeort. Der Server nimmt höchstens 200 KiB an, erkennt JPEG, PNG und WebP am Inhalt und lehnt alles andere ab, auch SVG. Ausgeliefert wird es mit dem erkannten Typ und `X-Content-Type-Options: nosniff`. Das Frontend lädt es über den API-Client und zeigt es als `data:`-URL, weil die Content Security Policy keine `blob:`-URLs erlaubt. Ob es ein Bild gibt, sagt `pictureUpdatedAt` in `/api/auth/me`.

### Kern und App-Funktionen

App-Funktionen sind die Teile der App, die der Betreiber je Verein einschaltet; in Code, API und Tabellen heißen sie `appFunctions` bzw. `app_functions`. Das ist nicht das Prozessmodul der Prozess-Schablone: Prozessmodul „Umfrage“ (M-07), Prozess „Umfrage durchführen“ (S01), App-Funktion „Umfragen“.

Zuschaltbare App-Funktionen liegen unter `internal/appfunctions/<funktion>/` und `frontend/src/appfunctions/<funktion>/` ([ADR-0014](adr/0014-modularer-monolith.md)), bisher `surveys` und `tasks`. Darüber liegen die [Prozesse](#prozesse) in `internal/processes/` und `frontend/src/processes/` ([ADR-0017](adr/0017-prozessschicht.md)). Alles andere ist Kern.

- **Steckbrief:** Jede App-Funktion hat ein `tenantfunctions.Manifest` (Schlüssel, Name, Beschreibung) und wird in `internal/app/app.go` angemeldet. Der Schlüssel steht auch als `AppFunctionKey` in der OpenAPI-Spezifikation.
- **Freischaltung:** Nur Betreiber schalten App-Funktionen je Verein ein und aus (Admin-Bereich, „App-Funktionen“), Standard ist aus. Der Eintrag steht wie jede Änderung durch Betreiber im Betriebsprotokoll, nicht im Protokoll des Vereins. Die eingeschalteten stehen in `access.Principal.Modules` und in der API in `Tenant.modules`; danach richten sich Navigation und Routen.
- **Prüfung:** Jeder Service-Aufruf einer App-Funktion beginnt mit `access.RequireAppFunction`, erst danach kommen die [Rechte](#rechte). Ausgeschaltet antwortet er mit 404, die Daten bleiben erhalten.
- **Kerndaten in derselben Transaktion:** Funktionen wie `members.InTargetGroups`, `areas.All` und `users.Directory` nehmen die `*store.Queries` der App-Funktion entgegen.

Diese Regeln prüft `make check`:

| Regel | Prüfung |
| --- | --- |
| Der Kern importiert keine App-Funktion, App-Funktionen importieren einander nicht. Prozesse dürfen beide importieren, werden aber von keinem importiert. Ausnahme: `app`, `devseed` und `cmd` verdrahten beides | `internal/architecture`, ESLint |
| `queries/<funktion>.sql` nennt nur Tabellen aus dem Schema der App-Funktion, `processes.sql` nur die aus `processes`, Kern-Queries keine davon | `internal/architecture` |
| Nur `internal/platform/jobs` importiert River | `internal/architecture` |
| Eine App-Funktion oder ein Prozess ruft nur Queries aus der eigenen Datei auf und öffnet den `store` nicht selbst. Kerndaten bekommen sie über die Services des Kerns | `internal/architecture` |

**Hintergrundaufträge** ([ADR-0018](adr/0018-hintergrundauftraege-und-mails.md)): `internal/platform/jobs` führt Aufträge im Backend-Prozess aus, PostgreSQL ist die Warteschlange. Bisher legt noch kein Fachpaket Aufträge an; ohne angemeldeten Ausführenden startet sie nicht.

- `Queue.Enqueue` speichert einen Auftrag in der Transaktion der Änderung, die ihn auslöst. `jobs.Handle` meldet an, wer ihn ausführt, `Queue.Every` legt regelmäßig einen an, solange kein gleicher offen ist, erstmals bei jedem Start.
- Aufträge stehen im Schema `jobs` ohne Row-Level Security. Ihre Angaben dürfen deshalb nur Kennungen sein (`uuid.UUID`, `int64`), `jobs.Handle` lehnt alles andere ab. Was bei einem Fehler genau passiert ist, steht nur im Serverlog.
- Ein Auftrag kann in seltenen Fällen zweimal laufen und prüft deshalb zuerst, ob noch etwas zu tun ist.
- **Wiederholung:** bis zu 14 Versuche mit wachsenden Pausen, zusammen etwa ein Tag. `jobs.Permanent` markiert Fehler, bei denen ein weiterer Versuch nichts bringt. Ein Versuch dauert höchstens eine Minute, höchstens zwei Aufträge laufen gleichzeitig.
- **Neustart:** Laufende Aufträge haben 8 Sekunden, um fertig zu werden, danach bricht die App sie ab und setzt sie nach dem Start ohne Verlust eines Versuchs fort. Nach einem Absturz geht es spätestens nach einigen Minuten weiter.
- River ändert das Schema nie selbst. Verlangt eine neue Version andere Tabellen, schlägt `TestSchemaMatchesRiver` fehl und es braucht eine eigene Migration.

### Rechte

Was jemand darf, hängt an den Ressorts ([ADR-0019](adr/0019-rechte-je-ressort.md), [berechtigungen.md](berechtigungen.md)).

- **Katalog im Code:** Jedes Fachpaket nennt in `permissions.go` seine Rechte als `access.Permission` (Schlüssel, Name, Beschreibung, Gruppe, App-Funktion, Standardressorts, ob „Verwaltung“ und neue eigene Ressorts es bekommen). `app.Catalog()` fügt sie zusammen; doppelte Schlüssel lehnt der Start ab.
- **Gespeichert je Verein:** `department_permissions` hält, welches Ressort welches Recht hat. Ein neuer Verein bekommt eine Kopie des Standards (`departments.CreateStandard`), danach gilt nur noch die Tabelle. Ein neues Recht vergibt eine von Hand geschriebene Migration an die Standardressorts und, wenn es zu „Aufgaben“ gehört, an das Ressort `private` der vorhandenen privaten Räume (`TestMigrationsKeepPrivateSpacesComplete`); `TestMigrationGivesEveryTenantTheStandard` prüft, dass ein frisch migrierter Verein genau den Standard aus dem Katalog hat.
- **Eingestellt von Admins:** `departments.Service.SetPermissions` ersetzt die Rechte eines Ressorts, prüft und erhöht dessen `version` und protokolliert Vorher und Nachher. `…/permissions` liefert den Katalog, damit die Oberfläche Namen, Erklärungen, Standard und Vorschläge nicht selbst kennen muss. Rechte ausgeschalteter App-Funktionen lässt `access.Catalog.For` weg; gespeicherte bleiben unberührt.
- **Geladen mit der Mitgliedschaft:** `access.Principal.Grants` trägt je aktivem Ressort die Rechte. `/api/auth/me` liefert sie als `Tenant.grants`, das Frontend fragt sie mit `can` und `canIn` aus `shared/permissions.ts` ab.
- **Geprüft im Service:** `access.Require(p, rechte...)` verlangt eines der genannten Rechte, `access.RequireIn(p, ressort, recht)` das Recht in genau diesem Ressort, `access.RequireArea(ctx, q, p, bereich, recht)` den zugeordneten aktiven Bereich oder das Recht, das alle Bereiche öffnet. `access.RequireAdmin` bleibt für Konten, Ressorts und die Ersteinrichtung des Vereins. Die Fehlermeldung nennt das fehlende Recht beim Namen.
- **Angemeldet in der API:** Jede Operation unter `/api/tenants/{tenantId}` trägt in `openapi.yaml` genau eine Angabe `x-access`: `{ permissions: [...] }`, `{ admin: true }` oder `{ members: true }` (jedes Mitglied; feinere Regeln wie Eigentum prüft der Service). `TestEveryTenantEndpointDeclaresAccess` verlangt die Angabe und dass jedes Recht des Katalogs vorkommt, `TestDeclaredPermissionsAreEnforced` und `TestAdminEndpointsRejectOtherMembers` prüfen, dass der Server sich daran hält.

**Ein neues Fachpaket anlegen:**

1. Endpunkte in `api/openapi.yaml` beschreiben, je Operation mit `x-access`.
2. Migration in `internal/platform/database/migrations/` und Queries in `internal/store/queries/` ergänzen. Neue Rechte vergibt die Migration an die Standardressorts aller Vereine.
3. `make gen`.
4. Paket `internal/<fachgebiet>/` (Kern) oder `internal/appfunctions/<funktion>/` mit `service.go` und `handler.go`; Handler in `internal/app/app.go` einbetten. Bearbeitbare Objekte bekommen eine `version`.
5. Rechte anmelden: `permissions.go` im Paket, in `app.Catalog()` aufnehmen, in `sampleRequests` (`internal/app/access_declared_test.go`) je Operation eine Beispielanfrage ergänzen.
6. Integrationstest in `internal/app/app_test.go` (oder im Paket) gegen die echte Datenbank, inklusive Berechtigungsfällen.
7. Diese Seite und [berechtigungen.md](berechtigungen.md) aktualisieren.

### Konfiguration

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `DATABASE_URL` | – (Pflicht) | `postgres://user:pass@host:5432/db?sslmode=disable` |
| `PORT` | `8080` | HTTP-Port |
| `LOG_FORMAT` | `json` | `json` (Produktion) oder `text` (lokal) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `SESSION_TTL` | `720h` | Gültigkeit einer Anmeldung |
| `SESSION_IDLE_TTL` | `336h` | So lange darf eine Anmeldung unbenutzt bleiben |
| `SETUP_CODE` | leer | Code, den die Ersteinrichtung verlangt; leer nur lokal, sonst kann jeder das erste Admin-Konto anlegen |
| `MAIL_KEY` | leer | Verschlüsselt die Passwörter der Postfächer, mindestens 32 Zeichen. Leer: Vereine können kein Postfach einrichten |
| `MAIL_SANDBOX` | leer | `host:port` eines Test-Mailservers, der alle Mails statt der echten Mailserver bekommt, ohne Anmeldung und Verschlüsselung; nur lokal, gesetzt in `docker-compose.yml`. Mit `COOKIE_SECURE=true` oder einer `PUBLIC_URL` mit https startet das Backend damit nicht |
| `MAIL_ALL_RECIPIENTS` | `false` | `true` verschickt an alle Mitglieder. Sonst gehen Mails nur an Konten des Vereins, damit mit Testdaten nichts bei Fremden ankommt |
| `PUBLIC_URL` | leer | Adresse der App im Browser, steht im Link der Einladungen, und dorthin leitet Microsoft nach der Anmeldung zurück. Fehlt sie, verschickt die App keine Einladungen |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | leer | Registrierung der App bei Microsoft. Fehlt eines davon, `PUBLIC_URL` oder `MAIL_KEY`, gibt es kein „Mit Microsoft verbinden“ |
| `MICROSOFT_SANDBOX`, `MICROSOFT_SANDBOX_LOGIN` | leer | Adressen des nachgebauten Microsoft für den Server und den Browser; nur lokal, gesetzt in `docker-compose.yml`. Auf einem öffentlichen Server startet das Backend damit nicht, wie bei `MAIL_SANDBOX` |
| `COOKIE_SECURE` | `true` | `false` nur lokal ohne HTTPS |
| `MIGRATE_ON_START` | `true` | `false` im Deployment, dort läuft `/server migrate` als eigener Schritt |
| `TRUSTED_PROXIES` | leer | Netze (CIDR, mit Komma getrennt), deren `X-Forwarded-For` gilt; sonst zählt die direkte Verbindungs-IP |
| `SAMPLE_PROCESS` | `false` | `true` bietet einen erfundenen Prozess zum Ausprobieren an; nur lokal, gesetzt in `docker-compose.yml` |
| `SEED_PASSWORD` | – | nur für `/server seed`: Passwort der Demokonten auf einem Testserver |

Das Binary kennt drei Befehle: `serve` (Standard), `migrate` und `seed`.

### Mitglieder importieren

- **Die Datei bleibt im Browser.** `frontend/src/features/members/import/` liest Excel (`.xlsx`) und CSV (Semikolon, Komma oder Tabulator; UTF-8, UTF-16 oder Windows-1252), ordnet die Spalten zu und schickt nur die Zeilen als JSON. Die Bibliotheken dafür lädt der Browser erst, wenn jemand eine Datei auswählt.
- **Ein Endpunkt für Vorschau und Import:** `…/members/import` prüft mit `dryRun: true` alle Zeilen, ohne zu speichern. Mit `dryRun: false` prüft er erneut und legt die gültigen neuen in einer Transaktion an, mit einem Protokolleintrag je Mitglied. Nach der Bestätigung schickt die Seite nur die Zeilen, die in der Vorschau neu waren. Zwei Importe desselben Vereins laufen nacheinander.
- **Regeln stehen nur einmal:** Jede Zeile muss `CreateMemberRequest` aus der OpenAPI-Spezifikation erfüllen (`formal.go`) und danach dieselbe Prüfung wie beim einzelnen Anlegen (`normalize`). Zeilen mit Fehlern werden mit Grund ausgelassen, die übrigen importiert.
- **Schon vorhanden** ist, wer in Vorname, Nachname und E-Mail-Adresse mit einem Mitglied, auch einem inaktiven, oder einer früheren gültigen Zeile übereinstimmt. Groß- und Kleinschreibung sowie zusätzliche Leerzeichen zählen nicht, zwei fehlende E-Mail-Adressen gelten als gleich. Vorhandene Mitglieder ändert der Import nie.
- **Grenzen:** 2000 Zeilen je Import (`maxItems`, gleich in `ColumnsStep.tsx`), 1 MB je Anfrage wie überall. Dateien über 5 MB liest der Browser nicht.
- **Content-Security-Policy:** Von `read-excel-file` geht nur der Einstieg `universal-single-thread`. Die anderen starten Worker aus `blob:`-URLs, die das Caddyfile verbietet.
- **Vorlage:** `frontend/public/vorlagen/mitglieder.xlsx`. Ihre Spalten sind als Text formatiert, sonst verliert Excel die erste Null von Telefonnummern.

### Formular einer Umfrage

Fragen und Abschnitte einer Umfrage sind eine geordnete Liste, gespeichert als ein JSON-Dokument in `surveys.surveys.form`. Sie wird immer als Ganzes bearbeitet und ist nach dem Start unveränderlich. Antworten stehen genauso in `surveys.answers.content`. Statt Fremdschlüsseln prüft `appfunctions/surveys`: `form.go` das Formular, `answering.go` jede Antwort. Ausgewertet wird beim Lesen (`evaluation.go`).

- **Fragetypen:** Auswahl (eine oder mehrere, auf Wunsch mit „Sonstiges“), Text oder Zahl, Bewertung, Datum, Rangfolge, Likert, Net Promoter Score. Dateien hochladen geht nicht.
- **Abschnitte** fassen die Fragen bis zum nächsten Abschnitt auf einer eigenen Seite zusammen.
- **Verzweigungen** (`goTo`) führen nur vorwärts oder zum Ende. Es gilt der Reihe nach: Ziel der gewählten Option (nur bei Einzelauswahl), Ziel der Frage, Ziel des Abschnitts nach seiner letzten Frage, sonst die nächste Frage.
- Angenommen werden nur Antworten auf Fragen, die auf dem Weg durch das Formular lagen. Den Weg berechnen Backend und Frontend getrennt; `visited.testdata.json` prüft beide mit denselben Fällen.
- **Diagramm:** Einzelauswahl mit höchstens sechs Antworten erscheint als Torte mit Zahlen daneben. Bei Mehrfachauswahl ergeben die Anteile kein Ganzes, dort und bei mehr Antworten stehen Balken.
- **CSV:** `resultsCsv.ts` baut die Datei im Browser aus dem Ergebnis, das die Person ohnehin sehen darf: eine Zeile je Antwort, E-Mail-Adressen nur für die verantwortliche Person. Anonyme Umfragen liefern nur Summen. Semikolon und BOM sind für Excel. Texte, die wie eine Formel beginnen, bekommen ein `'` davor.

### Aufgaben

- Teilschritte gehören zur Aufgabe und teilen deren `version`: Abhaken, Umbenennen und Umsortieren erhöhen sie. Kommentare lassen sich nur ergänzen und erhöhen sie nicht, damit sie niemandem beim Bearbeiten dazwischenkommen.
- Eine Aufgabe entsteht als „Offen“, „In Arbeit“ oder „Idee“ (noch nicht eingeplant).
- Der erste erledigte Teilschritt setzt eine offene Aufgabe auf „In Arbeit“. „Wartet auf“ verlangt, auf wen gewartet wird; beim Verlassen des Status entfällt die Angabe.
- Aufgaben werden nicht gelöscht, sondern erledigt oder verworfen, und lassen sich wieder öffnen.
- Wer zuständig ist, ermittelt allein `inCharge` (`appfunctions/tasks/incharge.go`) beim Lesen. Eine eingetragene Person zählt vor dem Amt, weil ältere Aufgaben beides tragen. Sonst sind es Inhaber und Vertretung des Amts (eine an der Aufgabe eingetragene Vertretung zählt nur, wenn das Amt keine hat), und die Aufgabe wandert bei einem Amtswechsel mit, ohne dass sich ihre `version` ändert. Die API kennzeichnet das mit `officeInCharge`; erledigte und verworfene Aufgaben nennen dann nur das Amt, damit Vergangenes nicht dem Nachfolger zugeschrieben wird. Eine an ihnen eingetragene Vertretung bleibt beim Speichern erhalten. Dialog und Fenster wählen entweder ein Amt oder eine Person und schicken die so ermittelten Zuständigen nicht als eingetragene zurück; trägt eine ältere Aufgabe beides, bleibt das beim Speichern erhalten, bis jemand die Auswahl ändert.
- Verantwortliche und Vertretung brauchen beim Eintragen Zugang zum Bereich und das Recht zu lesen: zugeordnet mit `tasks.read`, oder `tasks.manage`. Verliert jemand das später oder fehlt es Inhaber oder Vertretung eines Amts, bleibt die Person genannt und ist als „kein Zugang mehr“ gekennzeichnet; die Aufgabe bleibt bearbeitbar.
- Ein Teilschritt kann ein Amt oder eine Person und eine Frist haben (`assignment`; fehlt es in einer Anfrage, bleibt alles, wie es ist). Für die Zuständigen gilt `inCharge` wie bei der Aufgabe. Hat weder Inhaber noch Vertretung Zugang oder ist niemand eingetragen, fällt der Schritt an die Zuständigen der Aufgabe; die API nennt trotzdem, was eingetragen ist. Erledigte und verworfene Aufgaben nennen auch beim Schritt nur das Amt. `canCheck` sagt, ob das Konto den Haken setzen oder entfernen darf.
- Beim Wechsel des Bereichs darf kein offener Teilschritt an einem Amt eines anderen Bereichs hängen, sonst wird der Wechsel abgelehnt. Bei Personen ohne Zugang zum neuen Bereich fällt der Schritt an die Zuständigen der Aufgabe.
- Ein Amt, auf das eine Aufgabe oder ein Teilschritt verweist, lässt sich nicht löschen (409). Das Stilllegen aus [ADR-0016](adr/0016-lebenszyklus-und-loeschung.md) ist noch nicht umgesetzt.
- Labels gehören dem Verein, Namen sind ohne Rücksicht auf Groß- und Kleinschreibung eindeutig. `labelIds` beim Anlegen und Ändern einer Aufgabe ersetzt alle Labels; fehlt es, bleiben sie. Zusammenführen und Löschen erhöhen die `version` jeder betroffenen Aufgabe und protokollieren nur deren Anzahl. Damit sich das nicht mit dem Speichern einer Aufgabe verklemmt, sperren alle zuerst die Labels und dann die Aufgaben. In der Oberfläche steht der Labelfilter als `label` in der Adresse (eine Kennung oder eine Liste, alle müssen zutreffen); unbekannte Kennungen werden übergangen.
- Die Reihenfolge der Karten steht in `tasks.tasks.position` und gilt für alle. `…/tasks?order=position` sortiert danach, sonst (`due`) nach Frist; die Zahl selbst verlässt den Server nicht. Neue Aufgaben kommen ans Ende (Vorgabewert der Spalte: die Uhrzeit, darum auch mit der vorherigen Version). `place` an `…/status` legt die Karte oben ab oder direkt unter `after`; ist `after` keine lesbare Karte der Zielspalte, ans Ende. Ohne `place` kommt eine Karte mit neuem Status nach oben. Zwischen zwei Karten liegt das exakte Mittel (`numeric`), neu nummeriert wird nie; eine Sperre je Verein verhindert, dass zwei Karten in dieselbe Lücke geraten. Bleiben Status und „Wartet auf“ gleich, wird nur umsortiert: ohne Prüfen und Erhöhen der `version`, mit dem Protokolleintrag `task.reordered`.
- Spalten lassen sich je Verein umbenennen und in ihrer Reihenfolge verschieben (`tasks.columns`, eine Zeile erst ab der ersten Änderung; ohne Name oder Stelle gilt der Standard). Die Reihenfolge ändert nichts an der Bedeutung des Status. `…/task-columns` liefert immer alle fünf; `version` 0 steht für nie geändert. Neu geordnet wird mit allen fünf und ihren `version`, unter derselben Sperre wie das Umbenennen.
- `/api/my-tasks` liefert je Aufgabe einen Eintrag für die offenen Aufgaben, für die das angemeldete Konto verantwortlich ist, die es vertritt oder in denen es offene Teilschritte hat, selbst oder über ein Amt, aus allen eigenen Vereinen mit eingeschalteter App-Funktion, in denen es Aufgaben lesen darf, ohne deaktivierte Bereiche. `role` ist die stärkste zutreffende Rolle (`responsible`, `deputy`, `step`). `ownSteps` enthält die offenen Schritte, für die das Konto selbst zuständig ist, und für Verantwortliche und Vertretung auch Schritte mit Frist, für die sonst niemand zuständig ist. `nextDue` ist die früheste Frist aus `ownSteps` und, außer bei `step`, der Aufgabe; für einen Schritt ohne eigene Frist zählt dabei die der Aufgabe; danach und nach Priorität ist sortiert. `dueFrom` und `dueTo` grenzen auf `nextDue` ein, dann entfallen Einträge ohne. `closedSince` nimmt, auch bei `…/tasks`, die seit diesem Tag (deutsche Zeit) erledigten und verworfenen dazu, ohne Schritte. Die Einzelfelder neben `task` bleiben für Browserfenster, die beim Deployment noch offen sind.
- Board, Karte und Dialoge der Aufgaben kennen den Verein nicht aus der Adresse, sondern aus `TaskSpace` (`appfunctions/tasks/space.ts`), den `app/TenantOutlet.tsx` für alle Seiten eines Vereins bereitstellt, unter `/privat` dagegen `PrivatePage.tsx`. Das Fenster einer Aufgabe bringt den `TaskSpace` seiner Karte selbst mit, unabhängig von der Seite dahinter. Der private Raum entsteht dort erst, wenn `ensure()` vor der ersten Aufgabe, dem ersten Label oder der ersten geänderten Spalte aufgerufen wird. Namen und Reihenfolge der Spalten kommen in der Oberfläche nur aus `useColumns()` (`appfunctions/tasks/useColumns.ts`); ohne `TaskSpace`, also auf „Meine Vereinsaufgaben“ und der Startseite, sind es die Standardwerte, im Fenster einer Aufgabe immer die ihres Vereins. `useMoveTask` bekommt den Verein je Aufgabe übergeben und kann deshalb Aufgaben verschiedener Vereine verschieben.
- Eine Aufgabe öffnet sich als Fenster (`TaskWindow.tsx`) über der aktuellen Seite. Welche, steht als `karte={tenantId}.{taskId}` in der Adresse jeder angemeldeten Seite; das Fenster hängt nur in `app/AppShell.tsx`. Links darauf baut `cardLink`, sie ergänzen die Adresse der aktuellen Seite. Ein Wert mit falschem Aufbau oder aus einem fremden Verein wird übergangen.
- Im Fenster speichert jedes Feld für sich (`changes.ts`). Alle Änderungen einer Aufgabe laufen nacheinander (`scope` der Mutation). Jede geht vom neuesten bekannten Stand aus und ersetzt darin nur ihr Feld. Antwortet der Server mit `outdated`, lädt das Fenster den neuen Stand: Ist das Feld dort noch wie zu Beginn der Eingabe, sendet es noch einmal, sonst zeigt es beide Stände und fragt. Bereich, Zuständige und Vertretung sind eine gemeinsame Eingabe, weil sie voneinander abhängen. Was nicht gespeichert ist, tragen die Felder als `data-unsaved`; daran erkennt das Schließen, wonach es fragen muss. Status und Teilschritte tragen es, solange eine Änderung unterwegs oder gescheitert ist.
- Teilschritte speichern nach derselben Regel (`steps.ts`): Eine Anfrage entsteht erst, wenn sie an der Reihe ist, aus dem neuesten Stand und den berührten Angaben. Verglichen werden nur Titel, Zuständige oder Frist dieses einen Teilschritts. Ein Häkchen und ein neuer Titel von zwei Personen bleiben so beide erhalten. Hinzufügen vergleicht nichts, Sortieren die Teilschritte und ihre Reihenfolge, Entfernen den Teilschritt. Zum Entfernen kennt die API keine `version`, deshalb lädt das Fenster den Stand direkt davor.
- „Nur meine“ auf Board und Liste zeigt die Aufgaben, die auch `/api/my-tasks` nennt, abgeglichen über die Kennung. Wer zuständig ist, entscheidet damit auch hier nur das Backend; Aufgaben in deaktivierten Bereichen fehlen.
- Mit `includePrivate` nimmt `/api/my-tasks` die Aufgaben aus dem [privaten Raum](#mandanten) dazu und kennzeichnet sie mit `private`. Ohne die Angabe fehlen sie, auch für Browserfenster, die beim Deployment noch offen sind.
- Im privaten Raum setzt der Service den einzigen Bereich und die eigene Person als verantwortlich ein und übergeht, was die Anfrage dazu und zu Amt, Vertretung und Zuständigen von Teilschritten sagt. `areaId` darf deshalb fehlen; im Verein ist das ein Fehler (400).
- Ob eine Aufgabe überfällig ist, berechnet das Frontend mit dem Kalendertag in `Europe/Berlin` (`shared/calendarDay.ts`).
- Das Protokoll nennt weder Titel noch Texte, weil darin Namen stehen können.

### Prozesse

- Ein Prozess ist ein Go-Wert (`processes.Definition`): verantwortliches Ressort, wer starten darf, Angaben beim Start, vorgesehene Kanäle und die Schritte mit Prozessmodul, Zuständigkeit, Frist in Tagen zum Stichtag, Bedingung, Reihenfolge und Ergebnis. `cmd/server` übergibt die angebotenen an `app.Options.Processes`; eine fehlerhafte Beschreibung verhindert den Start des Servers. Zurzeit gibt es nur den erfundenen Beispielprozess für Tests und lokale Demodaten.
- Kennt der Server keinen Prozess, fehlt „Prozesse“ in der Liste der App-Funktionen der Betreiber.
- Beim Start werden die Schritte in den Durchgang kopiert, samt den Feldern für Angaben und Ergebnisse und den vorgesehenen Kanälen. Danach zählt nur noch die Kopie: Auch wenn sich der Prozess ändert oder entfällt, bleibt der Durchgang bearbeitbar und fragt weiter, was er beim Start gefragt hat.
- Jeder Schritt nennt sein Prozessmodul aus dem Katalog des Teams (`processes.Module`, M-01 bis M-24 ohne M-03). `Definition.Validate` lehnt Schritte ohne oder mit unbekanntem Modul ab. Gespeichert wird die Nummer, der Name kommt aus `modules.go`.
- Angaben beim Start und Ergebnisse von Schritten sind Felder (`processes.Field`) der Arten Text, Zahl, Datum, Ja/Nein, Auswahl und Kanäle. Die Werte liegen als JSON am Durchgang (`inputs`) und am Schritt (`result`); `processes.CheckValues` prüft sie gegen die kopierten Felder: Pflicht, Art, bekannte Auswahl, keine fremden Schlüssel, Text bis 2000 Zeichen, Zahlen bis eine Milliarde mit sechs Nachkommastellen. Tabellen je Prozess gibt es nicht.
- Angaben macht, wer startet; die verantwortliche Person kann sie korrigieren, solange der Durchgang läuft. Das Ergebnis gehört zum Erledigen eines Schritts. Wird der Schritt wieder geöffnet, ist es weg; ein Ergebnis an einem offenen Schritt zählt nie. Alle, die den Durchgang sehen, sehen Angaben und Ergebnisse.
- Ein Feld der Art Kanäle bietet nur an, was der Prozess vorsieht **und** der Verein unter „Kanäle“ eingeschaltet hat (`channels.UsedOf`), geprüft im Augenblick der Eingabe. Bleibt keiner übrig, sagt das die Seite des Durchgangs; ein Schritt, der einen Kanal verlangt, lässt sich dann nicht erledigen (409), bis ein Admin einen einschaltet. Ein schon gewählter Kanal bleibt in den Angaben erhalten, auch wenn der Verein ihn später ausschaltet.
- Alle Schritte werden von Hand erledigt, auch grüne. Übernehmen zeigt den anderen im Ressort, wer sich kümmert, und sperrt nichts.
- Ein Schritt lässt sich erst abschließen, wenn die Schritte davor abgeschlossen sind. Entfallen kann er nur, wenn er eine Bedingung hat. Wieder öffnen geht, solange kein Schritt abgeschlossen ist, der darauf aufbaut.
- Prüft ein Schritt einen anderen, muss ihn eine andere Person erledigen als den geprüften. Deshalb kann er nicht entfallen, und nicht beide Schritte dürfen der verantwortlichen Person gehören; `Definition.Validate` prüft das.
- Fristen offener Schritte ergeben sich aus dem Stichtag und `due_days`. Sie werden neu berechnet, wenn sich der Stichtag ändert oder ein Schritt wieder geöffnet wird. Abgeschlossene Schritte behalten ihre Frist.
- `/api/my-process-steps` liefert die Schritte, die das angemeldete Konto jetzt erledigen kann, aus allen eigenen Vereinen mit eingeschalteter App-Funktion. Es fehlen Schritte, die auf andere warten, die jemand anderes übernommen hat oder die eigene Arbeit prüfen würden. Ein nicht übernommener Schritt steht bei allen im Ressort.
- Startseite, Übersicht und „Meine Vereinsaufgaben“ zeigen diese Schritte zusammen mit den Aufgaben. Zusammengeführt wird in `app/` (`HomePage.tsx`, `useOwnWork.tsx`, `MyWorkPage.tsx`), weil die App-Funktion „Aufgaben“ keine Prozesse kennen darf. Das Board eines Vereins zeigt nur Aufgaben.
- Übernimmt jemand die Verantwortung für einen Durchgang, werden übernommene Schritte der verantwortlichen Person wieder frei.
- Abschluss (alle Schritte abgeschlossen) und Abbruch (offene Schritte entfallen) sind endgültig.
- Schritte teilen die `version` des Durchgangs. Jede Änderung läuft durch `Service.locked`: Zeile sperren, prüfen, ändern, Version erhöhen, ein Protokolleintrag.
- Das Protokoll nennt nur den Schlüssel des Schritts, nicht den Titel des Durchgangs, weil darin Namen stehen können. Aus demselben Grund stehen dort weder Angaben noch Ergebnisse; bei geänderten Angaben heißt es nur `inputs`.

### Meine Vereinsaufgaben und Übersicht

- `app/MyWorkPage.tsx` zeigt dasselbe Board über alle eigenen Vereine aus `/api/my-tasks` (ohne `includePrivate`, mit `closedSince` für die letzten 30 Tage) und `/api/my-process-steps`. Wer nur Teilschritte einer Aufgabe hat (`role` `step`), sieht sie in „Offen“, unabhängig vom Status der Aufgabe. Diese Karten und Prozessschritte lassen sich nicht ziehen. Sortiert und gefiltert wird hier und auf der Übersicht nach `nextDue`; stammt das Datum aus einem Teilschritt, sagen Karte und Zeile das. Vertretungen sind als „Vertretung“ gekennzeichnet. Bei nur einem Verein fehlt sein Name auf den Karten. Vertretung und Schrittzuständige haken ihre Schritte auf der Karte ab (`app/useStepTicks.tsx`).
- Der Labelfilter bietet die Labels der angezeigten Aufgaben an und nennt den Verein dazu; mit ihm fehlen Prozessschritte. Unbekannte Vereine und Labels in der Adresse werden übergangen. „Aufgabe“ fragt nach dem Verein, wenn man in mehreren anlegen darf und dort einen aktiven Bereich hat.
- Die Übersicht eines Vereins listet die eigenen Aufgaben, Teilschritte und Prozessschritte dieses Vereins und führt zu `/meine-aufgaben?verein={id}`. Unter „Braucht deine Aufmerksamkeit“ nennt sie die Anzahl der Aufgaben in Offen, In Arbeit und Wartet auf, für die niemand mit Zugang zuständig ist, und führt zu `…/aufgaben?person=niemand`.

### Startseite

- `app/HomePage.tsx` setzt die Seite aus Kern und App-Funktionen zusammen. „Jetzt dran“ und Kalender stehen immer da, auch wenn kein eigener Verein die App-Funktion „Aufgaben“ eingeschaltet hat, weil beide auch private Aufgaben zeigen.
- „Jetzt dran“ (`app/NextUpPanel.tsx`) führt eigene Aufgaben, Teilschritte und Prozessschritte zusammen, sortiert nach nächster Frist, dann Priorität (Prozessschritte zählen als normal), ohne Frist zuletzt. Ideen fehlen. Aufgaben in „Wartet auf“ stehen darunter unter „Wartet auf andere“ und rücken ab der Frist mit „nachhaken bei …“ nach oben. Vertretung und Schrittzuständige haken ihre Schritte direkt ab. Private Einträge tragen ein Schloss.
- Der Kalender hat keine eigenen Daten. Er zeigt die Fristen der offenen eigenen Aufgaben, Teilschritte und Prozessschritte und die Fristen der Umfragen, die die Person ohnehin sehen darf. Dafür fragt die Seite je einmal `/api/my-tasks` (mit `includePrivate`) und `/api/my-process-steps` und je Verein mit der App-Funktion „Umfragen“ einmal `…/surveys` ab.
- `shared/MonthCalendar.tsx` bekommt fertige Einträge (`CalendarEntry`). Jede Quelle übersetzt ihre Daten selbst (`appfunctions/<funktion>/calendar.ts`, `processes/todos.ts`); weitere Quellen kommen in `app/HomePage.tsx` dazu.

## Datenmodell

```mermaid
erDiagram
    tenants ||--o{ memberships : "hat"
    tenants ||--o{ departments : "hat"
    memberships ||--o{ membership_departments : "ist in"
    departments ||--o{ membership_departments : "umfasst"
    departments ||--o{ department_permissions : "darf"
    users ||--o{ memberships : "gehört zu"
    tenants ||--o{ areas : "hat"
    tenants ||--o{ members : "hat"
    tenants ||--o{ tenant_app_functions : "nutzt"
    tenants ||--o{ tenant_channels : "erreicht Menschen über"
    tenants ||--o| tenant_mailboxes : "verschickt Mails über"
    tenants ||--o{ mail_messages : "verschickt"
    members ||--o{ mail_messages : "bekommt"
    tenants ||--o{ surveys : "hat"
    memberships ||--o{ surveys : "verantwortet"
    surveys ||--o{ viewers : "gibt Zugriff"
    memberships ||--o{ viewers : "sieht"
    surveys ||--o{ participants : "hat"
    members ||--o{ participants : "nimmt teil"
    surveys ||--o{ answers : "bekommt"
    participants |o--o{ answers : "zugeordnet"
    surveys ||--o{ reminders : "erinnert"
    memberships ||--o{ reminders : "verschickt"
    areas ||--o{ tasks : "hat"
    offices |o--o{ tasks : "betrifft"
    memberships |o--o{ tasks : "verantwortet, vertritt, legt an"
    tasks ||--o{ steps : "hat"
    tasks ||--o{ comments : "hat"
    tasks ||--o{ task_labels : "trägt"
    labels ||--o{ task_labels : "steht an"
    memberships ||--o{ runs : "verantwortet"
    runs ||--o{ run_steps : "hat"
    memberships |o--o{ run_steps : "übernimmt, schließt ab"
    memberships ||--o{ comments : "schreibt"
    tenants |o--o{ audit_log : "gehört zu"
    users ||--o{ sessions : "ist angemeldet mit"
    users ||--o| user_pictures : "hat"
    users ||--o{ user_areas : "ist zugeordnet"
    areas ||--o{ user_areas : "hat Mitwirkende"
    areas ||--o{ offices : "hat"
    users |o--o{ offices : "Inhaber"
    users |o--o{ offices : "Vertretung"
    users |o--o{ audit_log : "handelt"
    areas |o--o{ audit_log : "betrifft"

    users {
        bigint id PK
        text username UK "E-Mail-Adresse, klein geschrieben"
        text display_name
        text password_hash "argon2id"
        boolean operator "Betreiber"
        text role "ungenutzt"
        boolean active
        boolean must_change_password
        timestamptz created_at
        timestamptz last_login_at "optional"
        bigint version "zählt Namensänderungen"
    }
    user_pictures {
        bigint user_id PK, FK
        text content_type "image/jpeg | image/png | image/webp"
        bytea data "höchstens 200 KiB"
        timestamptz updated_at
    }
    sessions {
        bytea token_hash PK "sha256"
        bigint user_id FK
        timestamptz created_at
        timestamptz expires_at
        text user_agent
        text ip
    }
    tenants {
        uuid id PK
        text name UK "ohne Groß/Klein, private ausgenommen"
        text kind "club | district | private"
        bigint owner_id UK, FK "nur bei private"
        boolean active
        bigint version
        text[] setup_skipped_steps "areas | people | members"
        boolean permissions_seeded "ungenutzt"
        boolean setup_finished
        bigint setup_version "zählt Änderungen an der Ersteinrichtung"
        timestamptz created_at
    }
    memberships {
        uuid tenant_id PK, FK
        bigint user_id PK, FK
        boolean admin "verwaltet Konten, Ressorts und Rechte"
        boolean active
        bigint version
        timestamptz created_at
    }
    departments {
        uuid tenant_id PK, FK
        text key PK "board, finance, … oder UUID bei eigenen"
        text name "je Verein eindeutig"
        boolean standard
        boolean active
        bigint version
        timestamptz created_at
    }
    membership_departments {
        uuid tenant_id PK, FK
        bigint user_id PK, FK
        text department_key PK, FK
    }
    department_permissions {
        uuid tenant_id PK, FK
        text department_key PK, FK
        text permission PK "Schlüssel aus dem Katalog"
    }
    areas {
        bigint id PK
        uuid tenant_id FK
        text name "eindeutig je Mandant"
        text kind "ungenutzt"
        boolean active
        bigint version
        timestamptz created_at
    }
    members {
        uuid id PK
        uuid tenant_id FK
        text first_name
        text last_name
        text email "optional"
        text phone "optional"
        text guardian_name "optional, dann gehören E-Mail und Telefon dem Elternteil"
        text[] target_groups "Zielgruppen"
        boolean email_allowed "Vorgabe: ja"
        text preferred_channel "optional: E-Mail, WhatsApp, Signal, persönlich"
        boolean active
        bigint version
        timestamptz created_at
    }
    tenant_app_functions {
        uuid tenant_id PK, FK
        text app_function PK "z. B. surveys"
        boolean enabled
    }
    tenant_mailboxes {
        uuid tenant_id PK, FK
        text kind "smtp oder microsoft"
        text host "nur smtp"
        integer port "nur smtp, 465 oder 587"
        text username "nur smtp"
        bytea password "verschlüsselt, bei microsoft das Refresh Token"
        timestamptz login_renewed_at "nur microsoft, leer, wenn die Anmeldung verloren ist"
        text sender_address
        text sender_name
        boolean login_refused "der Mailserver nimmt das Passwort nicht mehr an"
        timestamptz tested_at "leer, bis eine Testmail mit diesen Angaben hinausging"
        bigint version
    }
    mail_messages {
        uuid id PK
        uuid tenant_id FK
        text occasion "Anlass, z. B. eine Einladung"
        uuid subject_id "worum es geht, z. B. eine Umfrage"
        uuid member_id FK
        text status "waiting, sent, failed, dropped"
        text reason "nur failed und dropped"
        timestamptz waiting_since
        timestamptz not_before "vorher nimmt sie kein Auftrag"
        timestamptz settled_at
    }
    tenant_channels {
        uuid tenant_id PK, FK
        text channel PK "z. B. whatsapp"
        boolean used
        text note "Hinweis, z. B. welche Gruppe"
        bigint version
    }
    surveys {
        uuid id PK
        uuid tenant_id FK
        bigint responsible_id FK
        text department "Ressort, nur Angabe"
        text name "eindeutig je Mandant, ohne Groß/Klein"
        text description "mit Ziel"
        jsonb form "Fragen und Abschnitte"
        boolean mandatory
        boolean anonymous "nicht zusammen mit mandatory"
        text[] target_groups
        timestamptz started_at "leer: Entwurf"
        date deadline "letzter Tag, leer: Entwurf"
        bytea token UK "32 Zufallsbytes, leer: Entwurf"
        boolean automatic_reminders "leer: ohne Mails gestartet"
        bigint version
        timestamptz created_at
    }
    viewers {
        uuid tenant_id FK
        uuid survey_id PK, FK
        bigint user_id PK, FK
    }
    participants {
        uuid id PK
        uuid tenant_id FK
        uuid survey_id FK
        uuid member_id FK "eindeutig je Umfrage"
        text[] target_groups "Stand beim Start"
    }
    answers {
        uuid id PK
        uuid tenant_id FK
        uuid survey_id FK
        uuid participant_id FK "leer: nicht zugeordnet"
        boolean assigned_by_hand "auch: Zuordnung entfernt"
        text name "selbst angegeben, leer: anonym"
        text email "selbst angegeben, leer: anonym"
        jsonb content "Antwort je Frage"
        timestamptz received_at
    }
    reminders {
        uuid tenant_id FK
        uuid survey_id PK, FK
        integer number PK "1 oder 2"
        timestamptz sent_at
        bigint sent_by FK
    }
    tasks {
        uuid id PK
        uuid tenant_id FK
        bigint area_id FK
        bigint office_id FK "optional"
        text title
        text description
        bigint responsible_id FK "optional"
        bigint deputy_id FK "optional"
        date due_date "optional"
        text priority "normal | important | very_important"
        text status "open | in_progress | waiting | done | discarded"
        text waiting_for "nur bei waiting"
        text waiting_what "nur bei waiting, optional"
        bigint created_by FK
        timestamptz closed_at "nur bei done und discarded"
        numeric position "Reihenfolge der Karte in ihrer Spalte"
        bigint version
        timestamptz created_at
    }
    steps {
        uuid id PK
        uuid tenant_id FK
        uuid task_id FK
        integer position "eindeutig je Aufgabe"
        text title
        bigint office_id FK "leer: ohne Amt; nie zusammen mit responsible_id"
        bigint responsible_id FK "leer: ohne eigene Person"
        date due_date "leer: ohne eigene Frist"
        timestamptz done_at "leer: offen"
        bigint done_by FK "leer: offen"
    }
    labels {
        uuid id PK
        uuid tenant_id FK
        text name "eindeutig je Verein, ohne Groß und Klein"
        bigint version
        timestamptz created_at
    }
    columns {
        uuid tenant_id PK, FK
        text status PK "idea | open | in_progress | waiting | done"
        text name "leer: Standardname"
        integer position "leer: Standardreihenfolge"
        bigint version
    }
    task_labels {
        uuid tenant_id FK
        uuid task_id PK, FK
        uuid label_id PK, FK
    }
    comments {
        uuid id PK
        uuid tenant_id FK
        uuid task_id FK
        bigint author_id FK
        text text
        timestamptz created_at
    }
    runs {
        uuid id PK
        uuid tenant_id FK
        text process_key "Schlüssel des Prozesses im Code"
        integer process_version
        text process_name
        text owner_department "verantwortliches Ressort"
        text title
        date event_date "Stichtag"
        bigint responsible_id FK
        jsonb input_fields "Felder für die Angaben, beim Start kopiert"
        jsonb inputs "Angaben nach Schlüssel des Felds"
        text[] channels "Kanäle, die der Prozess vorsieht"
        text state "running | completed | cancelled"
        timestamptz closed_at "leer: läuft"
        bigint version
        timestamptz created_at
    }
    run_steps {
        uuid id PK
        uuid tenant_id FK
        uuid run_id FK
        integer position "eindeutig je Durchgang"
        text key "eindeutig je Durchgang"
        text module "Prozessmodul, z. B. M-12; leer bei alten Durchgängen"
        text title
        text instruction
        jsonb result_fields "Felder für das Ergebnis, beim Start kopiert"
        jsonb result "nur bei erledigten Schritten"
        text condition "optional"
        text department "leer: verantwortliche Person"
        text light "red | yellow | green"
        date due_date "optional"
        int due_days "Tage zum Stichtag, optional"
        text[] after_steps "Schlüssel der Schritte davor"
        text checks_step "optional, geprüfter Schritt"
        text state "open | done | skipped"
        bigint claimed_by FK "optional"
        bigint closed_by FK "leer: offen"
        timestamptz closed_at "leer: offen"
    }
    user_areas {
        uuid tenant_id FK
        bigint user_id PK, FK
        bigint area_id PK, FK
    }
    offices {
        bigint id PK
        uuid tenant_id FK
        bigint area_id FK
        text name "eindeutig je Bereich"
        bigint holder_id FK "optional"
        bigint deputy_id FK "optional"
        bigint version
        timestamptz created_at
    }
    audit_log {
        bigint id PK
        uuid tenant_id FK "leer: Plattform"
        timestamptz occurred_at
        bigint actor_id FK "optional"
        text actor_name "nur ältere Einträge"
        text action "z. B. area.updated"
        text entity_type
        text entity_ref "ID, ohne Fremdschlüssel"
        bigint entity_id "nur ältere Einträge"
        bigint area_id FK "optional"
        text summary
        jsonb details "z. B. vorher / nachher"
    }
    login_failures {
        bigint id PK
        text username "ohne Fremdschlüssel"
        text ip
        timestamptz occurred_at
    }
```

| Tabelle | Bedeutung |
| --- | --- |
| `tenants` | Verein, Bezirk oder privater Raum eines Kontos (`kind = 'private'`, genau dann mit `owner_id`) |
| `users` | Konto einer Person, unabhängig vom Verein. Wird nie gelöscht. `operator` erlaubt das Verwalten von Mandanten, gibt aber keinen Zugriff auf deren Daten |
| `memberships` | Zugang eines Kontos zu einem Mandanten, mit dem Schalter `admin`. Wird deaktiviert statt gelöscht |
| `departments` | Ressorts eines Mandanten: die zehn Standardressorts, die Prozesse nennen, und eigene. Eigene werden deaktiviert statt gelöscht; ein inaktives Ressort bleibt zugeordnet, zählt aber nicht |
| `membership_departments` | Welche Ressorts ein Konto in einem Mandanten hat |
| `department_permissions` | Welche Rechte ein Ressort in einem Mandanten hat. Die Schlüssel kommen aus dem Katalog im Code; einen unbekannten fragt keine Prüfung ab |
| `user_pictures` | Profilbild eines Kontos, höchstens eines. Personenbezogen: Beim Anonymisieren eines Kontos ([ADR-0016](adr/0016-lebenszyklus-und-loeschung.md)) muss die Zeile gelöscht werden |
| `sessions` | Aktive Anmeldungen. Gespeichert ist nur der Hash des Tokens |
| `areas` | Abteilung oder Sparte eines Mandanten. Wird deaktiviert statt gelöscht |
| `members` | Mitglied eines Vereins, ohne Konto und unabhängig von `users`. Wird deaktiviert statt gelöscht. Das Protokoll nennt nur die ID und die geänderten Felder |
| `tenant_channels` | Welche Kanäle ein Verein nutzt, mit Hinweis. Fehlt die Zeile, ist der Kanal nicht genutzt |
| `tenant_mailboxes` | Postfach, über das der Verein Mails verschickt. Passwort oder Anmeldung bei Microsoft sind mit `MAIL_KEY` verschlüsselt |
| `mail_messages` | Mails an Mitglieder und was daraus wurde, je Anlass höchstens eine. „sent“ heißt, dass der Mailserver sie angenommen hat |
| `tenant_app_functions` | Welche App-Funktionen ein Mandant eingeschaltet hat. Fehlt die Zeile, ist die App-Funktion aus |
| `surveys.surveys` | Umfrage. Nach dem Start unveränderlich bis auf `automatic_reminders`, der Zustand „beendet“ ergibt sich aus der Frist (Kalendertag in `Europe/Berlin`). Das Token des allgemeinen Links steht im Klartext, damit er für Erinnerungen wieder angezeigt werden kann |
| `surveys.viewers` | Konten, die eine Umfrage zusätzlich zur verantwortlichen Person sehen |
| `surveys.participants` | Teilnehmerkreis, beim Start festgeschrieben. `token` und `responded_at` sind unbenutzt und entfallen mit einer späteren Migration |
| `surveys.answers` | Jede eingegangene Antwort, auch mehrfache und nicht zugeordnete. Welche zählt, wird beim Lesen berechnet: die erste je Person. Geändert wird nur die Zuordnung zum Mitglied |
| `surveys.options`, `surveys.answer_options`, `surveys.response_options` | Unbenutzt wie `surveys.surveys.multiple_choice`, entfallen mit einer späteren Migration |
| `surveys.reminders` | Verschickte Erinnerungen, höchstens zwei je Umfrage. Bei automatischen steht in `sent_by` die verantwortliche Person, die sie beim Start bestätigt hat |
| `tasks.tasks` | Aufgabe in einem Bereich. Wird erledigt oder verworfen statt gelöscht |
| `tasks.steps` | Teilschritte einer Aufgabe in ihrer Reihenfolge, auf Wunsch mit eigenem Amt oder eigener Person und Frist. Werden gelöscht |
| `tasks.comments` | Kommentare zu einer Aufgabe, nur anhängend |
| `tasks.labels` | Labels eines Vereins für Aufgaben. Werden gelöscht |
| `tasks.task_labels` | Welche Aufgabe welche Labels trägt |
| `tasks.columns` | Eigene Namen und Reihenfolge eines Vereins für die Spalten des Boards |
| `processes.runs` | Durchgang eines Prozesses. Wird abgeschlossen oder abgebrochen statt gelöscht |
| `processes.steps` | Schritte eines Durchgangs, beim Start aus dem Code kopiert (im Diagramm `run_steps`) |
| `user_areas` | Welche Bereiche einem Konto zugeordnet sind. Dort gelten `tasks.read` und `tasks.create`, und dort sind Ämter ohne `areas.manage` sichtbar |
| `offices` | Amt in einem Bereich mit optionaler Inhaberin oder Inhaber und Vertretung. Wird gelöscht, solange keine Aufgabe und kein Teilschritt darauf verweist; beim Deaktivieren einer Mitgliedschaft wird die Besetzung frei |
| `audit_log` | Protokoll, per Trigger nur anhängend ([ADR-0012](adr/0012-protokoll.md)). `entity_ref` ist kein Fremdschlüssel, damit Einträge das Löschen überdauern |
| `login_failures` | Fehlversuche für die Anmeldesperre, auch zu unbekannten Namen |
| `schema_migrations` | Stand der Migrationen, verwaltet von golang-migrate |

`users.role`, `tenants.permissions_seeded` und `areas.kind` liest die Anwendung nicht mehr. Eine spätere Migration kann sie entfernen. Papierkorb, Anonymisierung und endgültige Löschung ([ADR-0016](adr/0016-lebenszyklus-und-loeschung.md)) sind noch nicht umgesetzt.

## Frontend (`frontend/`)

```
frontend/src/
  main.tsx                  Query-Client, Router, API-Client verdrahten
  app/
    router.tsx              Routen, Auth-Gating in beforeLoad
    queryClient.ts          Query-Client, zentrale Behandlung von 401, Passwort- und Kontowechsel
    AppShell.tsx            Kopfleiste, Seitenleiste, Benutzermenü, Fenster der geöffneten Aufgabe; unter /betrieb mit der eigenen Navigation des Admin-Bereichs
    Navigation.tsx          Navigation im Verein: Abschnitte „Verein“ und „Verwaltung“; die Seiten stehen in tenantPages.tsx
    AdminNavigation.tsx     Navigation im Admin-Bereich (/betrieb)
    DashboardPage.tsx       Übersicht eines Vereins; liegt hier, weil sie Kern und App-Funktionen zusammensetzt
    Providers.tsx, theme.ts
  api/
    gen/                    generiert (hey-api): Typen, SDK, TanStack-Query-Optionen
    errors.ts               Fehlercodes und Meldungen
  features/<feature>/       Seiten, Dialoge, Hooks und Tests eines Fachbereichs
  appfunctions/<funktion>/          dasselbe für zuschaltbare App-Funktionen
  processes/                Prozesse; darf Kern und App-Funktionen nutzen
  shared/                   wirklich geteilte UI-Bausteine und Formatierung
```

| Pfad | Seite | Zugriff |
| --- | --- | --- |
| `/einrichtung` | Ersteinrichtung der App | nur solange kein Konto existiert, ggf. mit Einrichtungscode |
| `/anmelden` | Anmeldung | ohne Anmeldung |
| `/` | Start: eigene Ämter und Vereine mit Bereichen | angemeldet |
| `/meine-aufgaben` | Meine Vereinsaufgaben: eigene Arbeit aller Vereine als Board; Filter `verein`, `label`, `frist`, `spalte` in der Adresse | angemeldet, wenn ein Verein Aufgaben oder Prozesse zeigt (Anlegen: `tasks.create` oder `tasks.manage`) |
| `/vereine/{id}/uebersicht` | Übersicht: Kennzahlen, eigene Aufgaben, offene Punkte, laufende Umfragen, letzte Änderungen; zeigt nur, was die Person auch auf den einzelnen Seiten sehen darf | Mitglied |
| `/vereine/{id}/einrichtung` | Ersteinrichtung des Vereins in sechs Schritten; `?schritt=` wählt den Schritt. In der Navigation, bis sie abgeschlossen ist, danach über die Übersicht erreichbar | Admin des Vereins |
| `/vereine/{id}/bereiche` | Bereiche & Ämter | Mitglied (Bearbeiten: `areas.manage`) |
| `/profil` | Mein Profil: Bild, Name, E-Mail-Adresse (nur lesen), eigene Vereine mit Ressorts und Ämtern, bei Admins mit Hinweis, Passwort | angemeldet |
| `/passwort` | Passwort ändern, Pflicht bei vorläufigem Passwort; sonst unter „Mein Profil“ | angemeldet |
| `/vereine/{id}/mitglieder` | Mitglieder | `members.read` oder `members.manage` (Bearbeiten: `members.manage`) |
| `/privat` | Eigene private Aufgaben, dasselbe Board mit Liste und Labels, ohne Bereich, Amt und Personen | angemeldet |
| `/privat/{taskId}` | leitet zu `/privat` mit dem Fenster der Aufgabe weiter | angemeldet |
| `/vereine/{id}/aufgaben` | Aufgaben der eigenen Bereiche als Board mit einer Spalte je Status, Erledigtes der letzten 30 Tage; `?ansicht=liste` zeigt sie als Liste, auch ältere. Die Filter stehen in der Adresse und gelten für beide Ansichten, `status` nur für die Liste; `spalte` ist die Spalte, die auf dem Handy zu sehen ist | `tasks.read` oder `tasks.manage`, wenn die App-Funktion eingeschaltet ist (Anlegen: `tasks.create` oder `tasks.manage`) |
| `/vereine/{id}/aufgaben/alle` | leitet mit den Filtern zur Liste unter `/aufgaben` weiter | wie oben |
| `/vereine/{id}/aufgaben/{taskId}` | leitet zu `/aufgaben` mit dem Fenster der Aufgabe weiter | wie oben |
| `?karte={tenantId}.{taskId}` an jeder angemeldeten Seite | Fenster der Aufgabe mit allen Feldern, Teilschritten und Kommentaren | wer die Aufgabe lesen darf (Bearbeiten: `tasks.manage`, Verantwortliche, Vertretung, wer sie angelegt hat) |
| `/vereine/{id}/prozesse` | Alle Durchgänge: Durchgänge, an denen eigene Ressorts beteiligt sind; `?beendet=true` zeigt auch beendete | Mitglied, wenn die App-Funktion eingeschaltet ist (Starten: vorgesehene Ressorts) |
| `/vereine/{id}/prozesse/{runId}` | Durchgang mit seinen Schritten | verantwortliche Person und beteiligte Ressorts |
| `/vereine/{id}/umfragen` | Umfragen; `?status=` filtert nach Entwurf, läuft oder beendet | Mitglied, wenn die App-Funktion eingeschaltet ist; sichtbar sind nur eigene und freigegebene (Anlegen: mit einem Ressort, das `surveys.create` hat) |
| `/vereine/{id}/umfragen/neu`, `/vereine/{id}/umfragen/{surveyId}/bearbeiten` | Formular einer Umfrage bauen, mit Vorschau | mit einem Ressort, das `surveys.create` hat; Bearbeiten nur die verantwortliche Person vor dem Start |
| `/vereine/{id}/umfragen/{surveyId}` | Link verteilen, Stand der Einladungen, Erinnerungen, Ergebnis, Antworten zuordnen; `?antwort={answerId}` zeigt alles, was eine Person geantwortet hat | verantwortliche Person; mit Zugriff nur das Ergebnis |
| `/umfrage/{id}#{token}` | Umfrage beantworten. Das Token steht hinter `#` und wird nur im Rumpf gesendet, damit es nicht in Serverprotokollen landet | ohne Anmeldung, mit dem Link der Umfrage |
| `/vereine/{id}/konten` | Konten | Admin des Vereins |
| `/vereine/{id}/ressorts` | Ressorts & Rechte: Ressorts des Vereins, eigene anlegen (mit Vorschlag für die Rechte), umbenennen, deaktivieren | Admin des Vereins |
| `/vereine/{id}/ressorts/{ressort}` | Rechte eines Ressorts einstellen, bei Standardressorts auf den Standard zurücksetzen; Personen im Ressort | Admin des Vereins |
| `/vereine/{id}/kanaele` | Kanäle, die der Verein nutzt, mit Hinweis. Das Postfach gehört zum Kanal E-Mail: Einschalten öffnet die Einrichtung, wenn noch keines eingetragen ist; ebenso in der Ersteinrichtung | `channels.manage` oder `mailbox.manage`; jeder Teil nur mit seinem Recht |
| `/postfach/microsoft` | Rückweg von der Anmeldung bei Microsoft, führt zum Kanal E-Mail oder in die Ersteinrichtung zurück | angemeldet, Abschluss nur mit `mailbox.manage` |
| `/vereine/{id}/protokoll` | Protokoll | `audit.read` |
| `/betrieb/vereine` | Vereine anlegen, umbenennen, sperren; Passwort eines beliebigen Kontos zurücksetzen | Betreiber |
| `/betrieb/app-funktionen` | App-Funktionen je Verein ein- und ausschalten; `?verein={id}` wählt den Verein | Betreiber |
| `/betrieb/protokoll` | Betriebsprotokoll | Betreiber |
| `/betrieb/status` | Systemstatus: Backend und Datenbank erreichbar | Betreiber |

Regeln:

- UI-Komponenten aus **MUI**, Anpassungen über `app/theme.ts` ([ADR-0004](adr/0004-react-mui-frontend.md)).
- Gestaltung: Farben, Logos und Hell/Dunkel sind verbindlich in [gestaltung.md](gestaltung.md) festgelegt. Gemeinsame Bausteine in `shared/` (`BrandMark`, `ColorModeToggle`, `UserAvatar`, `TenantIcon` und die [wiederkehrenden Bausteine](gestaltung.md#wiederkehrende-bausteine)).
- Serverzustand über die generierten TanStack-Query-Optionen (`listAreasOptions({ path: { tenantId } })`, `createAreaMutation()` …). Nach Mutationen die betroffenen Query-Keys invalidieren.
- Das eigene Konto liegt unter dem Query-Key `["me"]`, das eigene Profilbild liefert `useOwnPicture`. `["me"]` wird bei Anmeldung, Abmeldung und Kontoänderungen aktualisiert. Den Verein der aktuellen Seite liefert `useTenant()`.
- Wer in mehreren Vereinen ist, wechselt in der Seitenleiste und bleibt dabei auf derselben Seite, sofern sie dort erlaubt ist. Seiten ohne Verein in der URL zeigen den zuletzt geöffneten; gemerkt wird er je Browser-Tab (`sessionStorage`).

## Offene Architekturthemen

- **Ereignisse zwischen App-Funktionen** ([ADR-0014](adr/0014-modularer-monolith.md)) entstehen, wenn eine App-Funktion sie braucht.
- **Deployment** ([deployment.md](deployment.md)): externe Sicherungen, Überwachung und Absicherung der VM vor dem Betrieb mit echten Daten.
- Anmeldung über Microsoft 365 / Entra ID als zusätzlicher Weg ([ADR-0008](adr/0008-eigene-konten-und-sessions.md)).
- Code-Splitting im Frontend, sobald mehr Seiten dazukommen (aktuell ein Bundle von ca. 700 kB, 220 kB gzip).
