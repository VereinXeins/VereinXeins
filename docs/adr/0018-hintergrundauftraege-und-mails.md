# 0018: Hintergrundaufträge mit River und E-Mail-Versand

- **Status:** angenommen, Umsetzung schrittweise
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
- Je Empfänger gibt es eine Zeile in `mail_messages` (mit `tenant_id` und Row-Level Security). Ein Auftrag je Verein arbeitet sie nacheinander ab, damit der Versand des Vereins als Ganzes warten kann. Gespeichert werden Anlass, Mitglied und Stand, nicht Text und Adresse. Beides liest der Versand frisch.
- **Stand:** wartet, an den Mailserver übergeben, fehlgeschlagen, entfallen. „Übergeben“ heißt nicht „zugestellt“ und wird auch nicht so genannt. Meldungen über unzustellbare Mails kommen im Postfach des Vereins an, die App liest sie nicht.
- **Wiederholung:** bei vorübergehenden Fehlern bis zu 14 Versuche mit wachsenden Pausen, zusammen etwa ein Tag. Der Standard von River wären rund drei Wochen. Eine abgelehnte Adresse schlägt sofort endgültig fehl. Danach sieht die verantwortliche Person die Mail als fehlgeschlagen und kann sie erneut senden.
- **Entfallen:** Vor jedem Versand prüft die App, ob die Mail noch sinnvoll ist: Umfrage läuft noch, Person hat nicht geantwortet, Mitglied und Verein sind aktiv.
- **Ohne E-Mail-Adresse:** Diese Mitglieder werden aufgelistet, damit sie über einen anderen Kanal erreicht werden.
- **Doppelte Mails** sind möglich, wenn die App genau zwischen Übergabe und Vermerk abstürzt. Eine doppelte Einladung ist harmloser als eine fehlende.

### Postfach des Vereins

Die App stellt **keinen eigenen Mailversand** bereit. Jeder Verein trägt beim Kanal E-Mail den Mailserver seines eigenen Postfachs ein. Mails gehen von dessen Adresse aus, Antworten kommen dort an.

- **Angaben:** Server, Port, Benutzername, Passwort, Absenderadresse und Anzeigename. Eintragen dürfen sie nur Admins des Vereins.
- **Testmail:** Der Versand lässt sich erst einschalten, wenn eine Testmail an die Adresse des angemeldeten Admins übergeben wurde. Ändern sich die Angaben, ist eine neue nötig.
- **Ohne Angaben** verhält sich E-Mail wie jeder andere Kanal: Text zum Kopieren.
- **Passwort:** verschlüsselt in der Datenbank, der Schlüssel liegt nur auf der VM. Die App zeigt es nie wieder an, auch nicht Admins und Betreibern, und es steht weder im Protokoll noch in Logs. Wer Server, Port oder Benutzername ändert, muss es neu eingeben; sonst ließe es sich an einen fremden Server schicken.
- **Verbindung:** nur verschlüsselt und nur über Port 465 oder 587. Adressen im internen Netz lehnt die App ab, damit niemand über diese Angaben Dienste auf dem Server erreicht.
- **Falsches Passwort oder Server nicht erreichbar:** Der Versand dieses Vereins hält an, statt jede Mail einzeln scheitern zu lassen. Admins sehen den Grund, nach der Korrektur geht es weiter. Andere Vereine sind nicht betroffen.
- **Tempo:** Postfächer begrenzen, wie viele Mails sie annehmen. Die App verschickt je Verein nacheinander und mit Abstand.
- **Testserver:** Solange er mit Testdaten läuft, geht nichts an Adressen, die nicht ausdrücklich freigegeben sind.

**Microsoft 365:** Die Anmeldung mit Benutzername und Passwort schaltet Microsoft Ende Januar 2027 für bestehende Organisationen standardmäßig ab. Admins können sie vorerst wieder einschalten; das endgültige Ende will Microsoft im zweiten Halbjahr 2027 ankündigen. Für Vereine mit Microsoft 365 braucht es deshalb danach „Mit Microsoft verbinden“ statt eines Passworts. Die App meldet sich dann mit OAuth 2.0 an und verschickt über Microsoft Graph statt über SMTP: „Authentifiziertes SMTP“ muss niemand einschalten, und die Erlaubnis reicht nur zum Verschicken. Dafür muss VereinXeins die App einmal bei Microsoft registrieren.

Wer angeschrieben werden darf, steht in [F12](../offene-fragen.md).

## Umsetzung

1. River, Migrationen, `internal/platform/jobs` und Grenzprüfung, noch ohne fachlichen Auftrag
2. `internal/mail` mit den Angaben je Verein, Testmail, Stand und erneutem Senden, lokal gegen einen Test-Mailserver
3. Einladungen und Erinnerungen für Umfragen; Grundsatz in [fachlicher-umfang.md](../fachlicher-umfang.md) und `AGENTS.md` anpassen
4. „Mit Microsoft verbinden“, bevor Microsoft die Anmeldung mit Passwort endgültig abschaltet

Umgesetzt sind die Punkte 1, 2 und 4, von Punkt 3 die Einladungen. Die Registrierung bei Microsoft steht noch aus.

## Konsequenzen

- Kein zusätzlicher Server, eine Sicherung für alles, und Aufträge lassen sich mit der Testdatenbank prüfen.
- Vereine behalten ihre gewohnte Adresse, und die App braucht keinen Vertrag mit einem Mailanbieter. Dafür muss jeder Verein die Angaben beschaffen, und ob Mails im Spam landen, hängt von seinem Postfach ab.
- Die App verwahrt Zugangsdaten der Vereine. Geht der Schlüssel auf der VM verloren, müssen alle ihr Passwort neu eingeben.
- Mails der App selbst, etwa zum Zurücksetzen eines Passworts, sind damit nicht möglich. Das bleibt wie heute bei Admins und Betreibern.
- Aufträge teilen sich mit der App Speicher (256 MB) und Datenbank. Es laufen nur wenige gleichzeitig.
- **Wiederherstellen einer Sicherung** bringt alte Aufträge zurück und könnte Mails erneut verschicken. `restore.sh` muss wartende Aufträge vor dem Start verwerfen und offene Mails auf „entfallen“ setzen.
- River steht noch vor Version 1; Aktualisierungen können Anpassungen und Migrationen verlangen. Weil nur ein Paket es kennt, bleibt der Aufwand begrenzt.
- Ein Wechsel zu Temporal bliebe möglich, wäre aber ein Umbau der Aufträge und kein Austausch einer Bibliothek.

## Verworfene Alternativen

- **Temporal** – merkt sich lange automatische Abläufe und setzt sie nach einem Absturz fort. Solche haben wir nicht; der Stand eines Prozesses liegt in der Prozessschicht. Dagegen stehen ein eigener Server mit eigener Datenhaltung und die Lücke zwischen zwei Systemen: Umfrage und Versandauftrag ließen sich nicht in einer Transaktion speichern. Neu zu prüfen, wenn Prozesse viele automatische Schritte über mehrere fremde Systeme brauchen, die sich bei Fehlern gegenseitig rückgängig machen.
- **Eigene Auftragstabelle** – keine Abhängigkeit, aber Sperren, Wiederholung und Wiederaufnahme nach Abstürzen sind leicht falsch gebaut.
- **Regelmäßiger Aufruf durch Cron** – reicht für den Tageslauf, nicht für Wiederholungen je Mail.
- **Zentraler Mailanbieter der App** – einheitlich und mit Rückmeldung zur Zustellung, aber Mails kämen von einer fremden Adresse, und wir bräuchten Vertrag, Kosten und Auftragsverarbeitung für alle Vereine.
- **Eigener Mailserver** – Mails landen ohne aufgebauten Ruf leicht im Spam, dazu dauerhafte Pflege.
