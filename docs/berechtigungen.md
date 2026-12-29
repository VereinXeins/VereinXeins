# Berechtigungen

Durchgesetzt im Backend (`internal/access` und die Services der Fachpakete). Das Frontend blendet nur aus, was ohnehin abgelehnt würde.

## Rollen

Eine Rolle gilt immer **in einem Verein** (Mandant). Dieselbe Person kann in einem Verein Admin und im anderen Zuarbeit sein.

| Rolle | Code | Sieht | Darf |
| --- | --- | --- | --- |
| Admin | `admin` | alle Bereiche des Vereins, auch inaktive | im Verein alles: Konten, Bereiche, Ämter, Protokoll |
| Zuarbeit | `contributor` | nur zugeordnete, aktive Bereiche | lesen in diesen Bereichen; [Aufgaben](#aufgaben) anlegen und eigene bearbeiten |

### Ressorts

Zusätzlich kann eine Person je Verein beliebig viele Ressorts haben. Jeder Verein hat die zehn Standardressorts: Vorstand, Finanzen, Sport, Jugend, Veranstaltungen, Arbeitseinsätze, Öffentlichkeitsarbeit, Mitgliederverwaltung, Infrastruktur & Material, Sponsoring. Prozesse nennen nur sie, deshalb lassen sie sich weder umbenennen noch deaktivieren. Dazu kann ein Verein unter „Ressorts“ eigene anlegen, umbenennen und deaktivieren; gelöscht wird keines. Admins ordnen Ressorts unter „Konten“ zu.

Ein deaktiviertes Ressort bleibt zugeordnet, zählt aber nicht: Wer nur solche hat, steht da wie ohne Ressort. Es lässt sich niemandem neu zuordnen, bis es wieder aktiv ist.

Ressorts sind unabhängig von der Rolle: Ein Admin hat nicht automatisch eines. Sie regeln den Zugriff auf Mitglieder und wer einen Prozess anstoßen darf, bei [Umfragen](#umfragen) und [Abläufen](#abläufe). Beim Deaktivieren eines Zugangs bleiben sie wie die Bereiche gespeichert.

### Umfragen

Nur wenn das Modul im Verein eingeschaltet ist, sonst antworten alle Endpunkte mit 404.

- Anlegen und starten kann, wer das Ressort hat, für das die Umfrage läuft, auch ein eigenes des Vereins. Admin allein genügt nicht.
- Wer sie anlegt, ist verantwortlich: Nur diese Person ändert den Entwurf, startet, verschickt Einladungen und vergibt Zugriff an aktive Konten des Vereins.
- Sehen können sie die verantwortliche Person und alle mit Zugriff. Für alle anderen, auch Admins und Personen im selben Ressort, gibt es sie nicht (404).
- Verliert die verantwortliche Person das Ressort, kann sie nicht mehr starten, aber weiter lesen, Zugriff vergeben und Einladungen einer laufenden Umfrage erneut senden.
- Namen sind je Verein eindeutig. Wer einen vergebenen Namen wählt, erfährt dadurch, dass es eine solche Umfrage gibt, sonst nichts.
- Nach dem Start ist nur noch der Zugriff änderbar, und die verantwortliche Person kann automatische Erinnerungen anhalten und fortsetzen.
- Link, Kontaktdaten, Stand der Einladungen, angegebene E-Mail-Adressen, das Zuordnen von Antworten und das Vermerken von Erinnerungen gibt es nur für die verantwortliche Person. Das Ergebnis mit Namen sehen auch alle mit Zugriff. Dasselbe gilt für die CSV-Datei, E-Mail-Adressen stehen nur in der der verantwortlichen Person.
- Jede Umfrage hat einen allgemeinen Link. Wer ihn kennt, kann bis zum Ende der Frist ohne Konto antworten und gibt dabei Name und E-Mail-Adresse an. Beides ist nicht geprüft.
- Passen Name und E-Mail-Adresse zu genau einer eingeladenen Person, wird die Antwort ihr zugeordnet. Alle anderen Antworten bleiben erhalten, zählen mit und können von Hand zugeordnet werden. Je Person zählt die erste Antwort, weitere sind als „zählt nicht“ sichtbar.
- Das Formular verrät nicht, ob jemand Mitglied ist oder schon geantwortet hat: Die Bestätigung ist immer gleich.
- Anonyme Umfragen speichern weder Name noch E-Mail-Adresse und zeigen nur Summen. Wer fehlt oder mehrfach antwortet, ist nicht erkennbar. Mit Teilnahmepflicht geht das nicht.
- Falscher Link, ausgeschaltetes Modul und gesperrter Verein geben dieselbe Antwort (404).
- Eine Umfrage nimmt höchstens 5000 Antworten an, und je Adresse sind die Anfragen über den Link begrenzt ([architektur.md](architektur.md)).
- Das Protokoll hält fest, dass eine Antwort eingegangen ist, nicht von wem und nicht welche.

### Aufgaben

Nur wenn das Modul im Verein eingeschaltet ist, sonst antworten alle Endpunkte mit 404.

- Zuarbeitende sehen alle Aufgaben in ihren aktiven Bereichen. Alle anderen gibt es für sie nicht (404).
- Anlegen können sie Aufgaben in ihren Bereichen.
- Bearbeiten, auch Status und Teilschritte, können sie nur Aufgaben, die sie verantworten, vertreten oder angelegt haben.
- Kommentieren können sie jede Aufgabe, die sie sehen.
- Admins dürfen alles im ganzen Verein.
- Verantwortlich sein oder vertreten kann, wer aktiv ist und Zugang zum Bereich hat, also zugeordnet oder Admin ist. Wer Aufgaben eines Bereichs anlegen darf, sieht dafür die Namen dieser Personen, sonst nichts über deren Konten.
- Wer den Zugang zum Bereich oder Verein verliert, sieht dessen Aufgaben sofort nicht mehr, auch nicht die eigenen. Die Person bleibt eingetragen, bis jemand sie ersetzt.
- Aufgaben eines deaktivierten Bereichs sehen und bearbeiten nur Admins; neue lassen sich dort nicht anlegen.

### Abläufe

Nur wenn das Modul im Verein eingeschaltet ist, sonst antworten alle Endpunkte mit 404.

- Starten kann, wer eines der Ressorts hat, die der Ablauf dafür vorsieht. Wer startet, ist verantwortlich.
- Sehen können ihn die verantwortliche Person, das verantwortliche Ressort und alle Ressorts mit einem Schritt. Für alle anderen, auch Admins, gibt es ihn nicht (404).
- Stichtag und Titel ändern, abschließen und abbrechen kann nur die verantwortliche Person.
- Einen Schritt übernehmen, erledigen, entfallen lassen und wieder öffnen kann jede Person in dessen Ressort. Schritte ohne Ressort gehören der verantwortlichen Person.
- Wer einen Schritt erledigt hat, kann ihn nicht selbst prüfen oder freigeben.
- Wer das Ressort verliert, sieht den Ablauf sofort nicht mehr. Übernommene Schritte können andere im Ressort übernehmen.
- Fällt die verantwortliche Person aus, kann jede Person aus dem verantwortlichen Ressort die Verantwortung übernehmen, solange der Ablauf läuft. Die App prüft nicht, ob jemand wirklich ausgefallen ist; die Übernahme steht im Protokoll.

### Betreiber

Unabhängig davon gibt es **Betreiber** (`users.operator`). Sie verwalten Mandanten, sehen aber keine Vereinsdaten, solange sie nicht selbst Mitglied sind. Das Konto der Ersteinrichtung ist Betreiber und Admin des ersten Vereins. Weitere Betreiber lassen sich in der App nicht ernennen. In der Oberfläche arbeiten sie im Admin-Bereich (`/betrieb`), der von den Vereinen getrennt ist; den Knopf dorthin sehen nur sie.

| Aktion | Betreiber | Alle anderen |
| --- | --- | --- |
| Vereine auflisten (Name, Art, Anzahl Konten), anlegen, umbenennen, sperren, entsperren (`/api/platform/tenants`) | ✓ | – |
| Passwort eines beliebigen anderen Kontos zurücksetzen (`/api/platform/password-reset`) | ✓ | – |
| Module je Verein auflisten, ein- und ausschalten (`/api/platform/tenants/{tenantId}/modules`) | ✓ | –, auch nicht Admins des Vereins |
| Betriebsprotokoll lesen (`/api/platform/audit`) | ✓ | – |

Ein Konto mit vorläufigem Passwort darf nur `GET /api/auth/me`, `PUT /api/auth/password` und `POST /api/auth/logout` aufrufen, bis es ein eigenes Passwort gesetzt hat. Das vorläufige Passwort gilt sieben Tage.

Rechte je Ressort sind in [ADR-0019](adr/0019-rechte-je-ressort.md) beschlossen und noch nicht umgesetzt: Bis dahin gelten für eigene Ressorts dieselben festen Regeln wie für die Standardressorts.

## Matrix (Stand Fundament)

| Aktion | Admin | Zuarbeit | Ohne Mitgliedschaft | Ohne Anmeldung |
| --- | --- | --- | --- | --- |
| Ersteinrichtung der App (`POST /api/setup`) | – | – | – | nur solange kein Konto existiert, auf Servern mit `SETUP_CODE` nur mit diesem Code |
| Anmelden, Abmelden, eigenes Passwort ändern | ✓ | ✓ | nur Betreiber | Anmelden |
| Eigenen Namen ändern (`/api/auth/display-name`), eigenes Profilbild ansehen, ersetzen, entfernen (`/api/auth/picture`) | ✓ | ✓ | nur Betreiber | – |
| Eigenes Konto (`/api/auth/me`), Übersicht über alle eigenen Vereine (`/api/overview`) | ✓ | ✓ | leer | – |
| Ersteinrichtung des Vereins: Stand sehen, Schritte überspringen, abschließen (`/api/tenants/{tenantId}/setup`) | ✓ | – | – | – |
| Kanäle des Vereins lesen | ✓ | ✓ | – | – |
| Kanäle ein- und ausschalten, Hinweis ändern | ✓ | – | – | – |
| Postfach des Vereins sehen, ändern, mit Microsoft verbinden, testen, entfernen | ✓, das Passwort sieht niemand; eine Anmeldung bei Microsoft schließt nur ab, wer sie begonnen hat | – | – | – |
| Bereiche auflisten | alle | zugeordnete aktive | – | – |
| Bereich anlegen, ändern, (de)aktivieren | ✓ | – | – | – |
| Ämter eines Bereichs lesen | ✓ | nur in zugeordneten Bereichen | – | – |
| Ämter anlegen, ändern, löschen | ✓ | – | – | – |
| Konten auflisten, anlegen, aufnehmen, Rolle, Ressorts und Zugang ändern | ✓ | – | – | – |
| Ressorts des Vereins lesen | ✓ | ✓ | – | – |
| Eigene Ressorts anlegen, umbenennen, (de)aktivieren | ✓ | – | – | – |
| Namen eines anderen Kontos ändern, Passwort zurücksetzen | nur Konten, die nur zu diesem Verein gehören | – | – | – |
| Mitglieder lesen | ✓ | nur mit einem Ressort | – | – |
| Mitglieder anlegen, aus einer Datei importieren, ändern, (de)aktivieren | ✓ | nur Ressort Mitgliederverwaltung | – | – |
| Aufgaben lesen und kommentieren | ✓ | in zugeordneten aktiven Bereichen | – | – |
| Aufgaben anlegen | ✓ | in zugeordneten aktiven Bereichen | – | – |
| Aufgaben bearbeiten, Status und Teilschritte ändern | ✓ | nur verantwortete, vertretene oder selbst angelegte | – | – |
| Eigene offene Aufgaben über alle Vereine (`/api/my-tasks`) | ✓ | ✓ | leer | – |
| Umfragen lesen | eigene und freigegebene | eigene und freigegebene | – | – |
| Umfrage beantworten | – | – | – | mit dem Link der Umfrage |
| Umfragen anlegen, starten | nur für ein eigenes Ressort | nur für ein eigenes Ressort | – | – |
| Abläufe sehen | mit beteiligtem Ressort oder als verantwortliche Person | mit beteiligtem Ressort oder als verantwortliche Person | – | – |
| Abläufe starten, Schritte erledigen | nur mit dem vorgesehenen Ressort | nur mit dem vorgesehenen Ressort | – | – |
| Protokoll des Vereins lesen | ✓ | – | – | – |

## Regeln

- Ein neuer Verein bekommt beim Anlegen sein erstes Admin-Konto. Der Betreiber wird dadurch nicht Mitglied.
- Ein gesperrter Verein ist für alle Mitglieder unzugänglich, bis ein Betreiber ihn entsperrt.
- Jeder Verein hat immer mindestens ein aktives Admin-Konto. Das letzte kann weder herabgestuft noch deaktiviert werden.
- Niemand kann den eigenen Zugang deaktivieren.
- Der Anmeldename ist die E-Mail-Adresse und gilt für alle Vereine. Konten von vor dieser Regel behalten ihren alten Namen.
- Den eigenen Namen ändert jede Person selbst, er gilt in allen Vereinen. Den Anmeldenamen kann zurzeit niemand ändern.
- Das Profilbild sieht nur die Person selbst, auch Admins und Betreiber nicht. Alle anderen sehen die Initialen.
- Änderungen am eigenen Profil stehen im Betriebsprotokoll, ohne Namen und ohne Bild.
- Legt ein Admin ein Konto mit einer schon bekannten Adresse an, wird das vorhandene Konto aufgenommen. Name und Passwort bleiben, wie sie sind.
- Gehört ein Konto auch zu einem anderen Verein oder einem Betreiber, kann ein Vereins-Admin Namen und Passwort nicht ändern. Das Passwort setzt ein Betreiber zurück; den Namen kann ein Betreiber ändern, der auch Admin des Vereins ist. Sonst könnte ein Vereins-Admin über das Passwort Zugang zu einem fremden Verein bekommen.
- Inhaber und Vertretung eines Amts müssen aktive Mitglieder desselben Vereins und verschiedene Personen sein.
- „Zugang deaktivieren“ betrifft nur den einen Verein: Die Person verliert dort alle Ämter, die beim Reaktivieren nicht zurückkommen. Ihre Anmeldungen enden, wenn sie danach zu keinem Verein mehr Zugang hat.
- Ein deaktivierter Bereich verschwindet für Zuarbeitende sofort; Admins sehen ihn weiter und können ihn reaktivieren.

## Offen für die nächsten Fachbereiche

Aus dem Pilot zu übernehmen und vor der Umsetzung zu bestätigen:

- **Dateien an Aufgaben:** Zuarbeitende dürfen sie wie Kommentare auch zu fremden Aufgaben ihrer Bereiche beisteuern.
- **Bereichsübergreifende Inhalte:** Vorlagen und Wissensbasis ohne Bereich sind für alle sichtbar, aber nur von Admins änderbar.
- **Verlauf:** Der Verlauf einer Aufgabe (Ausschnitt aus dem Protokoll) ist für alle sichtbar, die die Aufgabe sehen.
