# 0018: Hintergrundaufträge mit River und E-Mail-Versand

- **Status:** vorgeschlagen
- **Datum:** 2026-12-28

## Kontext

Die App tut bisher nur etwas, wenn jemand sie bedient. Umfragen sollen Einladungen und Erinnerungen selbst verschicken (S01, Paket 6), und Prozesse brauchen Erinnerungen ([ADR-0017](0017-prozessschicht.md)). Dafür muss etwas im Hintergrund laufen, das nach einem Fehler oder Neustart weitermacht.

Der Pilot zeigt, was auf Dauer zu erwarten ist. Seine 24 Automatisierungen sind kurze, einzelne Arbeiten: täglich Fristen prüfen, zu einem Datum etwas anlegen, Spielpläne oder Postfächer abrufen, nach einer Freigabe senden. Lange automatische Ketten gibt es nicht. Er zeigt auch, was zu vermeiden ist: Er vermerkt den Tageslauf als erledigt, bevor er arbeitet, und hat keine allgemeine Wiederholung.

## Entscheidung

### Aufträge

**River** führt Aufträge aus: eine Go-Bibliothek, die im Backend läuft und PostgreSQL als Warteschlange nutzt. Es gibt keinen weiteren Dienst.

- Ein Auftrag entsteht **in derselben Transaktion** wie die Änderung, die ihn auslöst. Es gibt keine gestartete Umfrage ohne Einladungen und keine Einladungen ohne gestartete Umfrage.
- Nur `internal/platform/jobs` kennt River. Fachpakete legen Aufträge darüber an und melden dort an, wer sie ausführt. Die Grenzprüfung stellt das sicher.
- Die Tabellen liegen im Schema `jobs`. Sie kommen als eigene Migrationen in die gemeinsame Folge; River ändert das Schema nie selbst.
- Aufträge sind Plattformdaten ohne Row-Level Security. Sie enthalten deshalb **nur Kennungen**, nie Namen, Adressen oder Texte, auch nicht in Fehlermeldungen. Der Ausführende öffnet damit `database.InTenant` und liest den aktuellen Stand.
- River führt einen Auftrag mindestens einmal aus, in seltenen Fällen also zweimal. Jeder Auftrag prüft zuerst, ob seine Arbeit noch nötig ist.
- **Zeitgesteuertes** wird aus den Daten berechnet, nicht aus der Uhr: Ein regelmäßiger Auftrag sucht, was fällig und noch nicht erledigt ist. Nach einem Ausfall holt er Versäumtes nach. Eine eindeutige Kennung je Empfänger und Anlass verhindert, dass etwas doppelt entsteht.
- Beim Deployment bekommen laufende Aufträge Zeit, fertig zu werden. Abgebrochene übernimmt River später wieder.
- Änderungen durch einen Auftrag stehen im Protokoll ohne handelnde Person.

### E-Mails

Das Kernpaket `internal/mail` verschickt Mails und zeigt ihren Stand.

- **Ausgelöst wird der Versand immer von einer Person**, etwa durch den Start einer Umfrage. Vorher zeigt die App Text und Anzahl der Empfänger. Erinnerungen gehören zum bestätigten Versand. Das ändert den Grundsatz „Mails nur als Entwurf“ für Einladungen und Erinnerungen, für alles andere gilt er weiter.
- Je Empfänger gibt es eine Zeile in `mail_messages` (mit `tenant_id` und Row-Level Security) und einen Auftrag. Gespeichert werden Anlass, Mitglied und Stand, nicht Text und Adresse. Beides liest der Versand frisch.
- **Stand:** wartet, an den Anbieter übergeben, fehlgeschlagen, entfallen. „Übergeben“ heißt nicht „zugestellt“ und wird auch nicht so genannt. Rückmeldungen des Anbieters über unzustellbare Mails sind ein späterer Schritt.
- **Wiederholung:** bei vorübergehenden Fehlern bis zu 14 Versuche mit wachsenden Pausen, zusammen etwa ein Tag. Der Standard von River wären rund drei Wochen. Eine abgelehnte Adresse schlägt sofort endgültig fehl. Danach sieht die verantwortliche Person die Mail als fehlgeschlagen und kann sie erneut senden.
- **Entfallen:** Vor jedem Versand prüft die App, ob die Mail noch sinnvoll ist: Umfrage läuft noch, Person hat nicht geantwortet, Mitglied und Verein sind aktiv.
- **Ohne E-Mail-Adresse:** Diese Mitglieder werden aufgelistet, damit sie über einen anderen Kanal erreicht werden.
- **Doppelte Mails** sind möglich, wenn die App genau zwischen Übergabe und Vermerk abstürzt. Eine doppelte Einladung ist harmloser als eine fehlende.

### Anbieter und Absender

Vorschlag: **Scaleway Transactional Email**, angebunden über SMTP. So bleibt der Anbieter austauschbar.

- Anbieter aus der EU, nur für solche Mails gedacht, Abrechnung nach Menge: 300 Mails im Monat frei, danach ab 2027 0,40 € je 1000.
- Vor dem Vertrag zu prüfen: Auftragsverarbeitung, Speicherort, Dauer der Speicherung, Grenzen für neue Konten.
- Absender ist eine Adresse der App-Domain mit dem Vereinsnamen als Anzeigename. Antworten gehen an die verantwortliche Person. Die Domain braucht SPF, DKIM und DMARC.
- Das Passwort liegt nur auf der VM. Ohne Einstellung ist der Versand aus, und E-Mail verhält sich wie jeder andere Kanal: Text zum Kopieren.
- **Testserver:** Solange er mit Testdaten läuft, geht nichts an Adressen, die nicht ausdrücklich freigegeben sind.

Offen sind Absender, Rechtsgrundlage und Vertrag ([F12](../offene-fragen.md)).

## Umsetzung

1. River, Migrationen, `internal/platform/jobs` und Grenzprüfung, noch ohne fachlichen Auftrag
2. `internal/mail` mit Stand und erneutem Senden, lokal gegen einen Test-Mailserver
3. Einladungen und Erinnerungen für Umfragen; Grundsatz in [fachlicher-umfang.md](../fachlicher-umfang.md) und `AGENTS.md` anpassen

Schritt 1 und 2 brauchen noch keinen Anbieter.

## Konsequenzen

- Kein zusätzlicher Server, eine Sicherung für alles, und Aufträge lassen sich mit der Testdatenbank prüfen.
- Aufträge teilen sich mit der App Speicher (256 MB) und Datenbank. Es laufen nur wenige gleichzeitig.
- **Wiederherstellen einer Sicherung** bringt alte Aufträge zurück und könnte Mails erneut verschicken. `restore.sh` muss wartende Aufträge vor dem Start verwerfen und offene Mails auf „entfallen“ setzen.
- River steht noch vor Version 1; Aktualisierungen können Anpassungen und Migrationen verlangen. Weil nur ein Paket es kennt, bleibt der Aufwand begrenzt.
- Ein Wechsel zu Temporal bliebe möglich, wäre aber ein Umbau der Aufträge und kein Austausch einer Bibliothek.

## Verworfene Alternativen

- **Temporal** – merkt sich lange automatische Abläufe und setzt sie nach einem Absturz fort. Solche haben wir nicht; der Stand eines Prozesses liegt in der Prozessschicht. Dagegen stehen ein eigener Server mit eigener Datenhaltung und die Lücke zwischen zwei Systemen: Umfrage und Versandauftrag ließen sich nicht in einer Transaktion speichern. Neu zu prüfen, wenn Prozesse viele automatische Schritte über mehrere fremde Systeme brauchen, die sich bei Fehlern gegenseitig rückgängig machen.
- **Eigene Auftragstabelle** – keine Abhängigkeit, aber Sperren, Wiederholung und Wiederaufnahme nach Abstürzen sind leicht falsch gebaut.
- **Regelmäßiger Aufruf durch Cron** – reicht für den Tageslauf, nicht für Wiederholungen je Mail.
- **Azure Communication Services** – läge nahe, nimmt aber seit Oktober 2026 keine neuen Kunden mehr an und endet 2028.
- **Brevo** – ebenfalls aus der EU und eine gute zweite Wahl; der Schwerpunkt liegt auf Newslettern und Marketing.
- **Eigener Mailserver** – Mails landen ohne aufgebauten Ruf leicht im Spam, dazu dauerhafte Pflege.
