# Deployment

Ein Merge auf `main` geht nach grüner CI automatisch live. Ziel ist eine einzelne Azure-VM mit Docker Compose. Warum so: [ADR-0015](adr/0015-deployment-auf-eine-vm.md).

```
Internet ─HTTPS─> Caddy ─┬─ /api/* ─> backend ─> db (nur intern erreichbar)
                         └─ sonst ──> frontend (nginx)
```

## Ablauf

`.github/workflows/deploy.yml` läuft nur auf `main`. Der Job `images` baut beide Images und legt sie mit dem Commit als Tag in der GitHub Container Registry ab. Der Job `deploy` öffnet Port 22 der VM für die eigene Adresse (siehe [Port 22 nur während des Deployments](#port-22-nur-während-des-deployments)), kopiert `deploy/` per SSH auf die VM und startet dort:

1. `setup.sh` – installiert bei Bedarf Docker, erzeugt einmalig die Datenbankpasswörter und den Einrichtungscode, bricht ab, wenn ein fremder Webserver Port 80/443 belegt.
2. `deploy.sh` – Images laden, Datenbank sichern, Migrationen ausführen, neue Version starten, Health-Check.

Schlägt einer dieser Schritte fehl, läuft die vorherige Version weiter bzw. wird wieder gestartet, und der Workflow ist rot. Scheitert das allererste Deployment, werden die Container gestoppt; die Datenbank bleibt erhalten. Die Actions-Logs sind öffentlich; Einzelheiten zu Fehlern stehen deshalb nur auf der VM in `/opt/vereinxeins/deploy.log`. **Das Datenbankschema wird dabei nicht zurückgedreht.** Migrationen müssen deshalb auch mit der vorherigen Version funktionieren: Spalten erst im übernächsten Deployment entfernen oder umbenennen. Bauen mehrere PRs mit Migrationen aufeinander auf, einzeln mergen und jeweils das Deployment abwarten; sonst überspringt GitHub wartende Läufe, und die vorherige Version ist älter als angenommen.

Danach prüft der Workflow die öffentliche Adresse. Schlägt nur das fehl (etwa wegen DNS oder Zertifikat), ist er rot, die neue Version bleibt aber aktiv.

## Einrichtung

### VM

- Ubuntu 22.04 oder 24.04, x86_64, mindestens 2 GB RAM.
- Benutzer mit SSH-Schlüssel und `sudo` ohne Passwort (Standard bei Azure).
- Eingehend offen: 80 und 443 (TCP) für alle. Port 22 bleibt zu; das Deployment öffnet ihn selbst für die Dauer eines Laufs (siehe [Port 22 nur während des Deployments](#port-22-nur-während-des-deployments)).
- Port 80/443 frei. Läuft dort noch der Pilot, zuerst seine Daten sichern, dann seine Dienste stoppen und deaktivieren.

Schlüssel nur für das Deployment erzeugen und den öffentlichen Teil auf der VM in `~/.ssh/authorized_keys` eintragen:

```bash
ssh-keygen -t ed25519 -N '' -C github-deploy -f vereinxeins-deploy
```

### GitHub

Unter *Settings → Secrets and variables → Actions* eintragen. Wer Admin-Rechte hat, legt die Werte besser in der Umgebung `production` ab und erlaubt dort nur `main`: Repository-Secrets sind für Workflows auf allen Branches lesbar.

| Art | Name | Wert |
| --- | --- | --- |
| Variable | `VM_HOST` | IP-Adresse der VM |
| Variable | `VM_USER` | SSH-Benutzer |
| Variable | `VM_KNOWN_HOSTS` | Ausgabe von `ssh-keyscan <IP>`, mit dem Fingerabdruck auf der VM verglichen; ohne sie bricht das Deployment ab |
| Variable | `APP_DOMAIN` | `www.vereinmaleins.de` |
| Variable | `APP_REDIRECT_DOMAINS` | `vereinmaleins.de` (optional, mehrere mit Komma und Leerzeichen trennen) |
| Variable | `AZURE_CLIENT_ID` | Client-ID der Identität aus [Port 22 nur während des Deployments](#port-22-nur-während-des-deployments) |
| Variable | `AZURE_TENANT_ID` | Verzeichnis-ID (Tenant) |
| Variable | `AZURE_SUBSCRIPTION_ID` | ID des Azure-Abonnements |
| Variable | `AZURE_RESOURCE_GROUP` | Ressourcengruppe der Netzwerksicherheitsgruppe |
| Variable | `AZURE_NSG` | Name der Netzwerksicherheitsgruppe der VM |
| Secret | `VM_SSH_KEY` | Inhalt der Datei `vereinxeins-deploy` |
| Secret | `SEED_PASSWORD` | Passwort der Testkonten (optional, siehe unten) |

Zum Einschalten unter *Settings → Secrets and variables → Actions* die **Repository**-Variable `DEPLOY_ENABLED` auf `true` setzen. Ohne sie läuft nur die CI. Von Hand starten: *Actions → Deploy → Run workflow*, das Feld zum Zurücksetzen leer lassen.

### Port 22 nur während des Deployments

Die Runner von GitHub haben wechselnde IP-Adressen. Damit Port 22 trotzdem nicht für alle offen sein muss, meldet sich der Job `deploy` per OIDC bei Azure an, legt in der Netzwerksicherheitsgruppe der VM die Regel `GitHub-Deploy` an (TCP 22, nur die Adresse des Runners) und löscht sie nach dem Deployment wieder, auch wenn es scheitert. Zugangsdaten für Azure sind nirgends gespeichert: Azure vertraut nur Läufen in der Umgebung `production` dieses Repositorys.

Einmalig in Azure:

```bash
az identity create -g <Ressourcengruppe> -n id-github-deploy
az identity federated-credential create -g <Ressourcengruppe> --identity-name id-github-deploy \
  --name github-production --issuer https://token.actions.githubusercontent.com \
  --audiences api://AzureADTokenExchange --subject '<Präfix>:environment:production'
```

Das Präfix liefert `gh api repos/<Owner>/<Repo>/actions/oidc/customization/sub` im Feld `sub_claim_prefix`. Die Identität bekommt eine eigene Rolle mit genau den Aktionen `Microsoft.Network/networkSecurityGroups/securityRules/read`, `…/write` und `…/delete`, zugewiesen nur auf die Regel selbst (`…/networkSecurityGroups/<NSG>/securityRules/GitHub-Deploy`). Andere Regeln kann sie damit weder lesen noch ändern.

- Bricht ein Lauf hart ab, kann die Regel stehen bleiben. Sie gilt dann nur für die Adresse dieses einen Runners; der nächste Lauf überschreibt und löscht sie.
- Wer selbst per SSH auf die VM will, gibt die eigene Adresse in einer eigenen Regel frei und entfernt sie danach wieder.
- Fehlt `AZURE_CLIENT_ID`, entfallen beide Schritte. Port 22 muss dann dauerhaft für alle offen sein.

### Testkonten

Ist `SEED_PASSWORD` gesetzt und die Datenbank leer, legt das Deployment den Demoverein „Sportverein Beispieldorf“ mit drei Konten an, alle mit diesem Passwort. Die lokalen Passwörter (`<name>-passwort`) gelten auf dem Server nicht. Sind schon Konten vorhanden, passiert nichts; auch ein geändertes `SEED_PASSWORD` wirkt dann nicht mehr, außer bei einem [Zurücksetzen](#testserver-zurücksetzen).

| Konto | Rolle | Ressorts | Bereiche |
| --- | --- | --- | --- |
| `admin@example.org` | Betreiber und Admin | Verwaltung, Vorstand | alle, über das Recht `areas.manage` |
| `zuarbeit@example.org` | Zuarbeit | Jugend, Mitgliederverwaltung | Jugend, Turnen |
| `bezirk@example.org` | Zuarbeit | Sport, Veranstaltungen | Tischtennis, Fußball, Festausschuss |

Dazu kommen Ämter, 30 erfundene Mitglieder, Umfragen als Entwurf und laufend sowie Aufgaben in jedem Status. Alle E-Mail-Adressen enden auf `example.org`.

Alle drei Konten haben dasselbe Passwort: Wer es kennt, kann sich auch als Admin anmelden. Deshalb ein langes, zufälliges Passwort wählen und nur an Personen geben, die Admin sein dürfen.

Vor dem Betrieb mit echten Daten: das GitHub-Secret `SEED_PASSWORD` löschen (ohne es lässt sich der Server auch nicht mehr zurücksetzen) und die Testkonten deaktivieren oder die Datenbank neu anlegen.

### Ersteinrichtung

Ohne `SEED_PASSWORD` zeigt die App die Ersteinrichtung. Das erste Admin-Konto kann nur anlegen, wer den Einrichtungscode kennt. Er steht auf der VM:

```bash
sudo grep SETUP_CODE /opt/vereinxeins/secrets.env
```

### Anmeldung bei Microsoft

Nur nötig für „Mit Microsoft verbinden“. Ohne diese Schritte läuft alles andere, Vereine mit Microsoft 365 melden sich dann mit Passwort an. Registriert wird die App einmal für alle Vereine.

1. Im [Entra Admin Center](https://entra.microsoft.com) unter „App-Registrierungen“ eine App anlegen. Das Konto muss VereinXeins gehören, nicht einem einzelnen Verein: Die Registrierung lässt sich später nicht umziehen.
2. Kontotypen: Konten in beliebigen Organisationen, ohne private Microsoft-Konten.
3. Plattform **Web** mit der Umleitungs-URI `https://<APP_DOMAIN>/postfach/microsoft`. Sie muss genau stimmen, nach einem [Domainwechsel](#domain-wechseln) kommt die neue dazu.
4. Delegierte Berechtigungen für Microsoft Graph: `Mail.Send`, `User.Read`, `offline_access`.
5. Einen geheimen Clientschlüssel erzeugen. Er gilt höchstens 24 Monate und wird nur einmal angezeigt. **Den Ablauf im Kalender eintragen:** Danach verschickt kein so verbundenes Postfach mehr, bis hier ein neuer steht. Die Vereine müssen sich dafür nicht neu verbinden.
6. Auf der VM beides in `/opt/vereinxeins/secrets.env` eintragen und das Backend neu starten:

   ```bash
   sudoedit /opt/vereinxeins/secrets.env   # MICROSOFT_CLIENT_ID=… und MICROSOFT_CLIENT_SECRET=…
   sudo /opt/vereinxeins/app/compose.sh up -d backend
   ```
7. Den Herausgeber überprüfen lassen („Publisher verification“, kostenlos, braucht ein Partnerkonto bei Microsoft und eine bestätigte Domain). Bis dahin verlangt Microsoft in der Regel, dass in jedem Verein ein Admin von Microsoft 365 der App zustimmt.

## Domain wechseln

1. DNS-A-Eintrag der neuen Domain auf die IP der VM setzen.
2. `APP_DOMAIN` ändern; soll die alte weiterleiten, sie in `APP_REDIRECT_DOMAINS` eintragen.
3. Workflow *Deploy* starten. Caddy holt das Zertifikat selbst.

Im Code steht die Domain nirgends. Angemeldete Personen müssen sich auf der neuen Domain neu anmelden.

## Testserver zurücksetzen

Löscht **alle Daten auf dem Server** und legt den Demoverein neu an. Nur für Testserver.

```bash
gh workflow run deploy.yml --ref main -f reset_confirmation=<APP_DOMAIN>
```

Oder *Actions → Deploy → Run workflow* und dort die Domain eintragen. Ein leeres Feld ist ein normales Deployment, eine falsche Eingabe bricht ab, ohne etwas zu ändern. Ein Merge kann nichts zurücksetzen, und *Re-run* wiederholt einen solchen Lauf nicht. `SEED_PASSWORD` muss gesetzt sein und 8 bis 256 Zeichen haben. Die Domain muss auch die sein, unter der der Server gerade läuft; nach einem Wechsel zuerst normal deployen.

Der Workflow installiert dabei auch den aktuellen Stand von `main`. Auf der VM läuft unter der üblichen Sperre:

1. App stoppen, Daten sichern, die Sicherung probeweise einspielen und die Zeilen jeder Tabelle vergleichen. Stimmt etwas nicht, endet der Lauf hier.
2. Eine neue Datenbank neben der alten anlegen, Migrationen und Demodaten hineinschreiben.
3. Beide Datenbanken in einer Transaktion tauschen, neue Version starten, Health-Check.
4. Erst danach die alte Datenbank löschen.

Schlägt vor Schritt 4 etwas fehl, laufen die vorherige Version und die vorherigen Daten wieder. Alle Anmeldungen, Konten, Passwörter und das Protokoll sind nach dem Zurücksetzen weg; Zertifikate und `secrets.env` bleiben.

Die geprüfte Sicherung liegt in `/opt/vereinxeins/reset-backups/` und wird nie automatisch gelöscht. Auch in `backups/` liegen noch alte Stände, bis spätere Deployments sie verdrängen. Wer die alten Daten endgültig loswerden will, löscht beides von Hand.

**Alten Stand zurückholen:**

```bash
sudo ls /opt/vereinxeins/reset-backups
sudo /opt/vereinxeins/app/restore.sh /opt/vereinxeins/reset-backups/<datei>.dump
```

**Zurücksetzen nicht zu Ende geführt** (etwa nach einem Neustart der VM; Deployments melden dann „an earlier reset did not finish“):

```bash
sudo /opt/vereinxeins/undo-reset.sh
```

Das holt die vorherige Version und die vorherigen Daten zurück; danach lässt sich das Zurücksetzen neu starten. Das Skript gibt es nur, solange ein Zurücksetzen offen ist. Bis dahin sind Deployments und `restore.sh` gesperrt. Schlägt es fehl, Ursache beheben (Meldungen stehen in `deploy.log`) und erneut ausführen; die Daten liegen außerdem in `reset-backups/`.

Ein abgebrochener Workflow oder eine getrennte Verbindung beendet den Lauf auf der VM nicht: Er läuft dort bis zum Ende weiter, solange meldet das Skript „a deployment is still running“. Container in dieser Zeit nicht von Hand starten.

Solange das Zurücksetzen offen ist, keine älteren Workflow-Läufe von vor dieser Funktion per *Re-run* starten: Sie kennen die Sperre nicht.

**Meldung „could not be deleted“:** Das Zurücksetzen hat geklappt, nur die alte Datenbank ist noch da. Das nächste Deployment löscht sie. Nicht von Hand löschen, sie könnte zu einem neuen Zurücksetzen gehören.

## Betrieb

Auf der VM, Dateien unter `/opt/vereinxeins`:

```bash
sudo /opt/vereinxeins/app/compose.sh ps
sudo /opt/vereinxeins/app/compose.sh logs -f backend
sudo /opt/vereinxeins/app/compose.sh exec db psql -U postgres vereinxeins
sudo /opt/vereinxeins/app/backup.sh
sudo /opt/vereinxeins/app/restore.sh /opt/vereinxeins/backups/<datei>.dump
```

- `secrets.env` enthält die Datenbankpasswörter, den Einrichtungscode, den Schlüssel für die Passwörter der Postfächer (`MAIL_KEY`) und auf Wunsch die [Registrierung bei Microsoft](#anmeldung-bei-microsoft) und existiert nur auf der VM. Die Sicherungen enthalten ihn nicht: Auf einem neuen Server oder mit neuem Schlüssel muss jeder Verein sein Postfach-Passwort neu eingeben oder sich neu mit Microsoft verbinden. Geht die Datei verloren, passt eine neue nicht zur vorhandenen Datenbank.
- Vor jedem Deployment entsteht eine Sicherung, die letzten 14 bleiben. Sicherungen vor einem [Zurücksetzen](#testserver-zurücksetzen) bleiben zusätzlich in `reset-backups/`. Alle liegen **nur auf der VM** ([offen](#offen-sicherung-und-wiederherstellung)).
- `restore.sh` bereitet die Sicherung samt fehlender Migrationen in einer eigenen Datenbank vor, verwirft darin alle Hintergrundaufträge, damit nichts doppelt läuft, sichert den aktuellen Stand und tauscht dann beide.

**Migration fehlgeschlagen (`Dirty database version N`):** Die alte Version läuft weiter, aber weitere Deployments scheitern. Postgres verwirft eine fehlgeschlagene Migrationsdatei als Ganzes, sofern sie keine eigenen `COMMIT`-Anweisungen enthält. Migration korrigieren, dann auf der VM den Stand auf die Vorgängerversion setzen und neu deployen:

```bash
sudo /opt/vereinxeins/app/compose.sh exec db psql -U postgres vereinxeins \
  -c 'UPDATE schema_migrations SET version = <N-1>, dirty = false'
```

## Absicherung

- **Header:** CSP, HSTS und weitere Sicherheits-Header setzt `deploy/caddy/Caddyfile`. Skripte sind nur als eigene Dateien erlaubt, nicht inline im HTML.
- **Container:** Das Backend läuft ohne Linux-Capabilities, mit schreibgeschütztem Dateisystem und höchstens 256 MB Speicher, damit Lastspitzen nicht die Datenbank treffen.
- **Actions** sind auf Commits festgelegt. Postgres und Caddy stehen mit genauer Version in `deploy/compose.yml`, damit eine Rückkehr zur vorherigen Version auch deren Images zurückholt. Dependabot (`.github/dependabot.yml`) schlägt wöchentlich neue Versionen von Actions, Paketen und Images als PR vor. Der Workflow `security.yml` prüft bei jedem PR und jeden Montag mit `govulncheck` und `pnpm audit --prod` auf bekannte Schwachstellen in den Abhängigkeiten.
- **Rechte im Workflow:** Der SSH-Schlüssel ist nur im Job `deploy` verfügbar. Das Token, das auf die VM geht, darf Images nur lesen. Die Anmeldung bei Azure erledigt das vorinstallierte `az`, keine fremde Action; die Identität darf nur die eine Regel für Port 22 anlegen und löschen.

## Offen: Sicherung und Wiederherstellung

Bewusst zurückgestellt, solange nur Testdaten vorhanden sind. Vor echten Daten zu lösen:

- **Ort:** Alle Sicherungen liegen auf derselben VM. Geht sie verloren, sind auch die Sicherungen weg.
- **Zeitplan:** Eine Sicherung entsteht nur bei einem Deployment. Ohne Merge gibt es keine neue, und bei vielen Merges reichen 14 Stück nur wenige Tage zurück.
- **Alte Rechte kommen zurück:** `restore.sh` spielt auch Sessions, Passwörter und Rollen von damals ein. Nach der Sicherung gesperrte Zugänge können wieder gelten. Mindestens die Sessions sind vor dem Start zu verwerfen.
- **Gelöschtes kommt zurück:** Nach dem Einspielen müssen spätere Löschungen erneut ausgeführt werden ([ADR-0016](adr/0016-lebenszyklus-und-loeschung.md)).
- **Einzelner Verein:** Es lässt sich nur die ganze Datenbank zurückspielen.

Zu entscheiden: Wie viel Datenverlust und wie viel Ausfallzeit sind höchstens hinnehmbar, wo liegen die externen Kopien, wie lange werden sie aufbewahrt, und wer probt die Wiederherstellung wie oft?

## Offen, vor echten Daten zu erledigen

- Sicherung und Wiederherstellung, siehe oben
- Automatische Sicherheitsupdates der VM, Überwachung mit Benachrichtigung
- Mindestens 2 GB RAM
- Testkonten entfernen
