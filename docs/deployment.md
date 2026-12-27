# Deployment

Ein Merge auf `main` geht nach grüner CI automatisch live. Ziel ist eine einzelne Azure-VM mit Docker Compose. Warum so: [ADR-0015](adr/0015-deployment-auf-eine-vm.md).

```
Internet ─HTTPS─> Caddy ─┬─ /api/* ─> backend ─> db (nur intern erreichbar)
                         └─ sonst ──> frontend (nginx)
```

## Ablauf

`.github/workflows/deploy.yml` läuft nur auf `main`. Der Job `images` baut beide Images und legt sie mit dem Commit als Tag in der GitHub Container Registry ab. Der Job `deploy` kopiert `deploy/` per SSH auf die VM und startet dort:

1. `setup.sh` – installiert bei Bedarf Docker, erzeugt einmalig die Datenbankpasswörter und den Einrichtungscode, bricht ab, wenn ein fremder Webserver Port 80/443 belegt.
2. `deploy.sh` – Images laden, Datenbank sichern, Migrationen ausführen, neue Version starten, Health-Check.

Schlägt einer dieser Schritte fehl, läuft die vorherige Version weiter bzw. wird wieder gestartet, und der Workflow ist rot. Scheitert das allererste Deployment, werden die Container gestoppt; die Datenbank bleibt erhalten. Die Actions-Logs sind öffentlich; Einzelheiten zu Fehlern stehen deshalb nur auf der VM in `/opt/vereinxeins/deploy.log`. **Das Datenbankschema wird dabei nicht zurückgedreht.** Migrationen müssen deshalb auch mit der vorherigen Version funktionieren: Spalten erst im übernächsten Deployment entfernen oder umbenennen.

Danach prüft der Workflow die öffentliche Adresse. Schlägt nur das fehl (etwa wegen DNS oder Zertifikat), ist er rot, die neue Version bleibt aber aktiv.

## Einrichtung

### VM

- Ubuntu 22.04 oder 24.04, x86_64, mindestens 2 GB RAM.
- Benutzer mit SSH-Schlüssel und `sudo` ohne Passwort (Standard bei Azure).
- Eingehend offen: 80 und 443 (TCP) für alle, 22 für GitHub Actions. Die Runner haben wechselnde IP-Adressen.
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
| Secret | `VM_SSH_KEY` | Inhalt der Datei `vereinxeins-deploy` |
| Secret | `SEED_PASSWORD` | Passwort der Testkonten (optional, siehe unten) |

Zum Einschalten unter *Settings → Secrets and variables → Actions* die **Repository**-Variable `DEPLOY_ENABLED` auf `true` setzen. Ohne sie läuft nur die CI. Von Hand starten: *Actions → Deploy → Run workflow*.

### Testkonten

Ist `SEED_PASSWORD` gesetzt und die Datenbank leer, legt das Deployment die Demokonten `admin`, `zuarbeit` und `bezirk` samt Beispielbereichen an, alle mit diesem Passwort. Die lokalen Passwörter (`<name>-passwort`) gelten auf dem Server nicht. Sind schon Konten vorhanden, passiert nichts; auch ein geändertes `SEED_PASSWORD` wirkt dann nicht mehr.

Alle drei Konten haben dasselbe Passwort: Wer es kennt, kann sich auch als Admin anmelden. Deshalb ein langes, zufälliges Passwort wählen und nur an Personen geben, die Admin sein dürfen.

Vor dem Betrieb mit echten Daten: das GitHub-Secret `SEED_PASSWORD` löschen und die Testkonten deaktivieren oder die Datenbank neu anlegen.

### Ersteinrichtung

Ohne `SEED_PASSWORD` zeigt die App die Ersteinrichtung. Das erste Admin-Konto kann nur anlegen, wer den Einrichtungscode kennt. Er steht auf der VM:

```bash
sudo grep SETUP_CODE /opt/vereinxeins/secrets.env
```

## Domain wechseln

1. DNS-A-Eintrag der neuen Domain auf die IP der VM setzen.
2. `APP_DOMAIN` ändern; soll die alte weiterleiten, sie in `APP_REDIRECT_DOMAINS` eintragen.
3. Workflow *Deploy* starten. Caddy holt das Zertifikat selbst.

Im Code steht die Domain nirgends. Angemeldete Personen müssen sich auf der neuen Domain neu anmelden.

## Betrieb

Auf der VM, Dateien unter `/opt/vereinxeins`:

```bash
sudo /opt/vereinxeins/app/compose.sh ps
sudo /opt/vereinxeins/app/compose.sh logs -f backend
sudo /opt/vereinxeins/app/compose.sh exec db psql -U postgres vereinxeins
sudo /opt/vereinxeins/app/backup.sh
sudo /opt/vereinxeins/app/restore.sh /opt/vereinxeins/backups/<datei>.dump
```

- `secrets.env` enthält die Datenbankpasswörter und den Einrichtungscode und existiert nur auf der VM. Geht die Datei verloren, passt eine neue nicht zur vorhandenen Datenbank.
- Vor jedem Deployment entsteht eine Sicherung, die letzten 14 bleiben. Sie liegen **nur auf der VM** ([offen](#offen-sicherung-und-wiederherstellung)).
- `restore.sh` sichert den aktuellen Stand, ersetzt die Datenbank und wendet fehlende Migrationen an.

**Migration fehlgeschlagen (`Dirty database version N`):** Die alte Version läuft weiter, aber weitere Deployments scheitern. Postgres verwirft eine fehlgeschlagene Migrationsdatei als Ganzes, sofern sie keine eigenen `COMMIT`-Anweisungen enthält. Migration korrigieren, dann auf der VM den Stand auf die Vorgängerversion setzen und neu deployen:

```bash
sudo /opt/vereinxeins/app/compose.sh exec db psql -U postgres vereinxeins \
  -c 'UPDATE schema_migrations SET version = <N-1>, dirty = false'
```

## Absicherung

- **Header:** CSP, HSTS und weitere Sicherheits-Header setzt `deploy/caddy/Caddyfile`. Skripte sind nur als eigene Dateien erlaubt, nicht inline im HTML.
- **Container:** Das Backend läuft ohne Linux-Capabilities, mit schreibgeschütztem Dateisystem und höchstens 256 MB Speicher, damit Lastspitzen nicht die Datenbank treffen.
- **Actions** sind auf Commits festgelegt. Postgres und Caddy stehen mit genauer Version in `deploy/compose.yml`, damit eine Rückkehr zur vorherigen Version auch deren Images zurückholt. Dependabot (`.github/dependabot.yml`) schlägt monatlich neue Versionen von Actions, Paketen und Images als PR vor.
- **Rechte im Workflow:** Der SSH-Schlüssel ist nur im Job `deploy` verfügbar. Das Token, das auf die VM geht, darf Images nur lesen.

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
- SSH nicht mehr für das ganze Internet offen
- Automatische Sicherheitsupdates der VM, Überwachung mit Benachrichtigung
- Mindestens 2 GB RAM
- Testkonten entfernen
