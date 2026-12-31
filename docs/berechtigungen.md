# Berechtigungen

Durchgesetzt im Backend (`internal/access` und die Services der Fachpakete). Das Frontend blendet nur aus, was ohnehin abgelehnt würde.

## Rechte, Ressorts und Admins

Was jemand in einem Verein darf, bestimmen die **Ressorts** der Person: Jede Aktion hat ein Recht, und je Ressort ist beim Verein gespeichert, welche Rechte es hat ([ADR-0019](adr/0019-rechte-je-ressort.md)). Wer mehrere Ressorts hat, hat die Rechte aller zusammen. Alles gilt immer **in einem Verein** (Mandant): Dieselbe Person kann in einem Verein in der Vorstandschaft sein und im anderen nur Aufgaben lesen.

Admins stellen die Rechte unter „Ressorts & Rechte“ je Ressort ein. Ein neuer Verein beginnt mit dem Standard unten; danach gilt, was beim Verein gespeichert ist.

### Rechte

Der Katalog steht im Code, jedes Fachpaket meldet seine Rechte an ([architektur.md](architektur.md#rechte)). Fehlt ein Recht, nennt die Fehlermeldung es beim Namen.

| Recht | Erlaubt | Standardressorts |
| --- | --- | --- |
| `members.read` Mitglieder lesen | Mitglieder mit Kontaktdaten sehen | alle zehn |
| `members.manage` Mitglieder verwalten | anlegen, importieren, ändern, (de)aktivieren; schließt das Lesen ein | Mitgliederverwaltung, Vorstandschaft |
| `areas.manage` Bereiche und Ämter verwalten | Bereiche anlegen, ändern, (de)aktivieren, Ämter besetzen; sieht alle Bereiche, auch inaktive | Vorstandschaft |
| `channels.manage` Kanäle verwalten | Kanäle ein- und ausschalten, Hinweis ändern | Vorstandschaft, Öffentlichkeitsarbeit |
| `mailbox.manage` Postfach verwalten | Postfach einrichten, verbinden, testen, entfernen | keines, nur „Verwaltung“ |
| `audit.read` Protokoll lesen | Protokoll des Vereins lesen | Vorstandschaft |
| `tasks.read` Aufgaben lesen | Aufgaben der eigenen Bereiche lesen und kommentieren; verantwortete, vertretene und selbst angelegte bearbeiten | alle zehn |
| `tasks.create` Aufgaben anlegen | Aufgaben in den eigenen Bereichen anlegen | alle zehn |
| `tasks.manage` Alle Aufgaben verwalten | alle Aufgaben des Vereins sehen, anlegen und bearbeiten, auch in inaktiven Bereichen | Vorstandschaft |
| `tasks.labels` Labels pflegen | Labels für Aufgaben anlegen, umbenennen, zusammenführen und löschen, Spalten des Boards umbenennen und verschieben, im ganzen Verein | Vorstandschaft |
| `surveys.create` Umfragen anlegen | Umfragen für dieses Ressort anlegen und starten | alle zehn |

Ohne Recht können alle Mitglieder eines Vereins: das eigene Profil, die Übersicht, Kanäle und Ressorts lesen, zugeordnete aktive Bereiche und deren Ämter lesen.

### Ressorts

Eine Person kann je Verein beliebig viele Ressorts haben. Jeder Verein hat die zehn Standardressorts: Vorstandschaft, Finanzen, Sport, Jugend, Veranstaltungen, Arbeitseinsätze, Öffentlichkeitsarbeit, Mitgliederverwaltung, Infrastruktur & Material, Sponsoring. Prozesse nennen nur sie, deshalb lassen sie sich weder umbenennen noch deaktivieren. Dazu kann ein Verein unter „Ressorts & Rechte“ eigene anlegen, umbenennen und deaktivieren; gelöscht wird keines. Admins ordnen Ressorts unter „Konten“ zu.

Zwei eigene Ressorts legt die App selbst an; der Verein kann sie wie jedes eigene umbenennen oder deaktivieren, und sie kommen in keinem Prozess vor:

- **Verwaltung** hat jeder Verein. Es hat alle verwaltenden Rechte: `members.read`, `members.manage`, `areas.manage`, `channels.manage`, `mailbox.manage`, `audit.read`, `tasks.read`, `tasks.manage`. Das erste Admin-Konto eines neuen Vereins ist darin, ebenso alle Admins, die es beim Umstieg auf Rechte schon gab.
- **Mitarbeit** entstand beim Umstieg nur in Vereinen, in denen Konten ohne Admin-Schalter kein aktives Ressort hatten, und nur für sie. Es hat `tasks.read` und `tasks.create`.

Beim Anlegen eines eigenen Ressorts bietet die App Vorschläge an, die nur die Häkchen vorbelegen; gespeichert wird, was der Admin bestätigt:

- **Mitarbeit** (vorbelegt): `members.read`, `tasks.read`, `tasks.create`, `surveys.create`, soweit die App-Funktionen eingeschaltet sind
- **Leitung:** dazu alle verwaltenden Rechte von „Verwaltung“
- **Wie ein Standardressort:** der Standard des gewählten Ressorts
- **Ohne Rechte**

### Rechte einstellen

Unter „Ressorts & Rechte“ hat jedes Ressort eine Seite mit seinen Rechten, gruppiert nach Fachgebiet und mit einer Erklärung je Recht, und den aktiven Konten darin. Das gilt für Standardressorts, eigene und inaktive.

- Eine Änderung gilt ab der nächsten Anfrage der Betroffenen, ohne neue Anmeldung. Sie erhöht die Version des Ressorts und steht mit Vorher und Nachher im Protokoll. Hat inzwischen jemand anderes die Rechte geändert, zeigt die Seite den gespeicherten Stand und überschreibt ihn erst nach Bestätigung.
- Bei Standardressorts zeigt die Seite, welche Rechte vom Standard abweichen. „Auf Standard zurücksetzen“ hakt den Standard an; gespeichert wird er erst mit „Speichern“.
- Rechte einer ausgeschalteten App-Funktion erscheinen nicht und lassen sich nicht vergeben. Was davon gespeichert ist, bleibt und gilt wieder, wenn die App-Funktion eingeschaltet wird.
- Die Ersteinrichtung des Vereins zeigt im Schritt „Ressorts & Rechte“ alle Ressorts mit dem Hinweis, ob sie unserem Standard entsprechen, und öffnet denselben Editor. Der Schritt gilt als erledigt, sobald ein Standardressort abweicht oder der Admin „Standard übernehmen“ wählt.
- Admins können auch dem eigenen Ressort Rechte nehmen. Aussperren können sie sich nicht: Konten, Ressorts und Rechte verwalten sie immer.

Ein deaktiviertes Ressort bleibt zugeordnet, zählt aber nicht: Seine Rechte gelten sofort nicht mehr, und wer nur solche hat, steht da wie ohne Ressort. Es lässt sich niemandem neu zuordnen, bis es wieder aktiv ist. Beim Deaktivieren eines Zugangs bleiben Ressorts wie Bereiche gespeichert.

Ressorts regeln außerdem, wer einen Prozess anstoßen darf und wem dessen Schritte gehören, bei [Umfragen](#umfragen) und [Prozessen](#prozesse).

### Admins

Admin ist ein fester Schalter am Konto (`admin`), kein Recht. Eine Rolle daneben gibt es nicht: Wer kein Admin ist, ist ein Konto mit seinen Ressorts. Admins verwalten Konten und Ressorts, öffnen die Ersteinrichtung des Vereins, überspringen ihre Schritte und schließen sie ab; das können sie nicht verlieren. Was in den Schritten angelegt wird (Bereiche, Ämter, Mitglieder, Kanäle), braucht das jeweilige Recht. **Alles andere dürfen auch Admins nur über ihre Ressorts.** Ein Admin ohne Ressort sieht im Menü nur „Konten“ und „Ressorts & Rechte“ und kann sich dort selbst ein Ressort geben; das steht im Protokoll.

Ein Admin, der unter „Konten“ neu angelegt oder dazu gemacht wird, kommt nicht von selbst in „Verwaltung“. Wer das Konto anlegt, ordnet das Ressort zu. Der „zweite Admin“ aus der Ersteinrichtung ist mit den eigenen Ressorts des Vereins vorbelegt, die die anlegende Person selbst hat.

### Bereiche

Bereiche werden Konten unter „Konten“ zugeordnet, auch Admins. Sie bestimmen, wo `tasks.read` und `tasks.create` gelten und welche Ämter jemand ohne `areas.manage` sieht. Wer `tasks.manage` hat, sieht beim Verteilen von Aufgaben auch die Ämter der übrigen Bereiche. Admins sehen unter „Konten“ die Namen aller Bereiche, um sie zuordnen zu können. Auf „Bereiche & Ämter“ sehen auch sie nur zugeordnete Bereiche, alle erst mit `areas.manage`.

### Umfragen

Nur wenn die App-Funktion im Verein eingeschaltet ist, sonst antworten alle Endpunkte mit 404.

- Anlegen und starten kann, wer das Ressort hat, für das die Umfrage läuft, und nur, wenn dieses Ressort `surveys.create` hat. Ein anderes eigenes Ressort mit dem Recht genügt nicht, Admin allein auch nicht.
- Zum Start gehört die Liste der Eingeladenen: Starten kann nur, wer außerdem Mitglieder lesen darf (`members.read` oder `members.manage`).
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
- Falscher Link, ausgeschaltete App-Funktion und gesperrter Verein geben dieselbe Antwort (404).
- Eine Umfrage nimmt höchstens 5000 Antworten an, und je Adresse sind die Anfragen über den Link begrenzt ([architektur.md](architektur.md)).
- Das Protokoll hält fest, dass eine Antwort eingegangen ist, nicht von wem und nicht welche.

### Aufgaben

Nur wenn die App-Funktion im Verein eingeschaltet ist, sonst antworten alle Endpunkte mit 404.

- Mit `tasks.read` sieht man alle Aufgaben in den zugeordneten aktiven Bereichen. Alle anderen gibt es nicht (404). Ohne `tasks.read` und `tasks.manage` gibt es keine Aufgaben, auch nicht die eigenen.
- Mit `tasks.create` legt man Aufgaben in den zugeordneten aktiven Bereichen an.
- Bearbeiten, auch Status und Teilschritte, kann man nur Aufgaben, die man verantwortet, vertritt (selbst oder über ein Amt) oder angelegt hat.
- Wer für einen Teilschritt zuständig ist (selbst oder über ein Amt), aber die Aufgabe nicht bearbeiten darf, darf nur diesen Schritt abhaken und den eigenen Haken wieder entfernen, solange die Aufgabe offen ist. Titel, Zuständige und Frist bleiben ihm verwehrt. Die Zuteilung verschafft keinen Zugang zum Bereich.
- Kommentieren kann man jede Aufgabe, die man sieht.
- `tasks.manage` schließt Lesen, Anlegen und Bearbeiten ein und gilt im ganzen Verein, unabhängig von den Bereichen.
- Verantwortlich sein oder vertreten kann, wer die Aufgabe auch lesen darf: aktiv, dem Bereich zugeordnet mit `tasks.read`, oder mit `tasks.manage`. Ein Amt verschafft diesen Zugang nicht. Wer Aufgaben eines Bereichs lesen oder anlegen darf, sieht die Namen dieser Personen, sonst nichts über deren Konten. Ebenso sieht man zum Auswählen die Ämter des Bereichs und die Namen derer, die sie innehaben oder vertreten, mit `tasks.manage` also auch in Bereichen, die einem nicht zugeordnet sind.
- Wer den Zugang zum Bereich oder Verein verliert, sieht dessen Aufgaben sofort nicht mehr, auch nicht die eigenen. Die Person bleibt eingetragen, bis jemand sie ersetzt.
- Aufgaben eines deaktivierten Bereichs sieht und bearbeitet nur, wer `tasks.manage` hat; neue lassen sich dort nicht anlegen.
- Labels gehören dem Verein. Wer eine Aufgabe bearbeiten darf, setzt und entfernt sie; pflegen darf sie nur, wer `tasks.labels` hat. Das Recht öffnet keine Aufgaben: Man sieht die Labels mit der Anzahl ihrer Aufgaben. Zusammenführen und Löschen wirken auch in Bereichen, die man nicht sieht; genannt wird nur die Anzahl.
- Karten verschieben darf, wer die Aufgabe bearbeiten darf; die Reihenfolge gilt für alle. Spalten benennt um und ordnet, wer `tasks.labels` hat, im privaten Raum der Eigentümer.

### Prozesse

Nur wenn die App-Funktion im Verein eingeschaltet ist, sonst antworten alle Endpunkte mit 404.

- Starten kann, wer eines der Ressorts hat, die der Prozess dafür vorsieht. Wer startet, ist für den Durchgang verantwortlich.
- Einen Durchgang sehen können die verantwortliche Person, das verantwortliche Ressort und alle Ressorts mit einem Schritt. Für alle anderen, auch Admins, gibt es ihn nicht (404).
- Stichtag, Titel und die Angaben vom Start ändern, abschließen und abbrechen kann nur die verantwortliche Person.
- Einen Schritt übernehmen, erledigen, entfallen lassen und wieder öffnen kann jede Person in dessen Ressort. Schritte ohne Ressort gehören der verantwortlichen Person.
- Wer einen Schritt erledigt, trägt dessen Ergebnis ein. Angaben und Ergebnisse sehen alle, die den Durchgang sehen.
- Wer einen Schritt erledigt hat, kann ihn nicht selbst prüfen oder freigeben.
- Wer das Ressort verliert, sieht den Durchgang sofort nicht mehr. Übernommene Schritte können andere im Ressort übernehmen.
- Fällt die verantwortliche Person aus, kann jede Person aus dem verantwortlichen Ressort die Verantwortung übernehmen, solange der Durchgang läuft. Die App prüft nicht, ob jemand wirklich ausgefallen ist; die Übernahme steht im Protokoll.

### Privater Raum

Jedes Konto, das sich anmelden kann, kann einen privaten Raum für eigene Aufgaben haben ([ADR-0020](adr/0020-privater-raum.md)). Er entsteht erst auf Anforderung (`POST /api/private-space`), höchstens einer je Konto.

- Nur das Konto, dem er gehört, kommt hinein. Alle anderen, auch Admins und Betreiber, bekommen dieselbe Antwort wie bei einem unbekannten Verein (403).
- Dort gehen nur Aufgaben mit allem, was dazugehört. Alles andere (Mitglieder, Konten, Protokoll und so weiter) antwortet auch dem Eigentümer mit 403.
- Die eigene Person ist immer zuständig. Bereich, Amt, Verantwortliche und Vertretung aus einer Anfrage gelten nicht, auch nicht bei Teilschritten; Fristen schon.
- Er zählt nirgends mit: nicht bei den eigenen Vereinen, nicht in der Übersicht, nicht bei den Betreibern und nicht bei der Frage, ob ein Konto noch zu einem anderen Verein gehört. Auch Lücken in den Nummern von Protokoll oder Bereichen verraten nicht, was dort geschieht.
- `/api/my-tasks` nennt private Aufgaben nur mit `includePrivate=true` und kennzeichnet sie mit `private`.
- Er berechtigt nicht zur Anmeldung. Wer in keinem Verein mehr ist, kommt auch an Privates nicht mehr heran; es bleibt gespeichert und ist wieder da, sobald ein Verein die Person aufnimmt. Betreiber brauchen keinen Verein.
- Wer das Passwort eines Kontos zurücksetzen darf, könnte sich damit anmelden und Privates lesen. Das ist bewusst hingenommen.

### Betreiber

Unabhängig davon gibt es **Betreiber** (`users.operator`). Sie verwalten Mandanten, sehen aber keine Vereinsdaten, solange sie nicht selbst Mitglied sind. Das Konto der Ersteinrichtung ist Betreiber und Admin des ersten Vereins. Weitere Betreiber lassen sich in der App nicht ernennen. In der Oberfläche arbeiten sie im Admin-Bereich (`/betrieb`), der von den Vereinen getrennt ist; den Knopf dorthin sehen nur sie.

| Aktion | Betreiber | Alle anderen |
| --- | --- | --- |
| Vereine auflisten (Name, Art, Anzahl Konten), anlegen, umbenennen, sperren, entsperren (`/api/platform/tenants`) | ✓ | – |
| Passwort eines beliebigen anderen Kontos zurücksetzen (`/api/platform/password-reset`) | ✓ | – |
| App-Funktionen je Verein auflisten, ein- und ausschalten (`/api/platform/tenants/{tenantId}/app-functions`) | ✓ | –, auch nicht Admins des Vereins |
| Betriebsprotokoll lesen (`/api/platform/audit`) | ✓ | – |

Ein Konto mit vorläufigem Passwort darf nur `GET /api/auth/me`, `PUT /api/auth/password` und `POST /api/auth/logout` aufrufen, bis es ein eigenes Passwort gesetzt hat. Das vorläufige Passwort gilt sieben Tage.

## Matrix

„Mitglied“ heißt: aktives Konto im Verein, gleich mit welchen Ressorts. Jeder Endpunkt eines Vereins nennt in `openapi.yaml` unter `x-access`, was er verlangt; ein Test hält das mit dem Verhalten zusammen.

| Aktion | Im Verein nötig | Ohne Mitgliedschaft | Ohne Anmeldung |
| --- | --- | --- | --- |
| Ersteinrichtung der App (`POST /api/setup`) | – | – | nur solange kein Konto existiert, auf Servern mit `SETUP_CODE` nur mit diesem Code |
| Anmelden, Abmelden, eigenes Passwort ändern | Mitglied | nur Betreiber | Anmelden |
| Eigenen Namen ändern (`/api/auth/display-name`), eigenes Profilbild ansehen, ersetzen, entfernen (`/api/auth/picture`) | Mitglied | nur Betreiber | – |
| Eigenes Konto mit Ressorts und Rechten je Verein (`/api/auth/me`), Übersicht über alle eigenen Vereine (`/api/overview`) | Mitglied | leer | – |
| Ersteinrichtung des Vereins: Stand sehen, Schritte überspringen, abschließen (`/api/tenants/{tenantId}/setup`) | Admin | – | – |
| Konten auflisten, anlegen, aufnehmen, Admin-Schalter, Ressorts, Bereiche und Zugang ändern | Admin | – | – |
| Namen eines anderen Kontos ändern, Passwort zurücksetzen | Admin, nur bei Konten, die nur zu diesem Verein gehören | – | – |
| Ressorts des Vereins lesen | Mitglied | – | – |
| Eigene Ressorts anlegen, umbenennen, (de)aktivieren | Admin | – | – |
| Katalog der Rechte lesen, Rechte aller Ressorts lesen, ein Ressort mit Rechten und Personen lesen, Rechte eines Ressorts ändern | Admin | – | – |
| Kanäle des Vereins lesen | Mitglied | – | – |
| Kanäle ein- und ausschalten, Hinweis ändern | `channels.manage` | – | – |
| Postfach des Vereins sehen, ändern, mit Microsoft verbinden, testen, entfernen | `mailbox.manage`; das Passwort sieht niemand, eine Anmeldung bei Microsoft schließt nur ab, wer sie begonnen hat | – | – |
| Bereiche auflisten | Mitglied: zugeordnete aktive; `areas.manage`: alle | – | – |
| Namen aller Bereiche lesen, um sie Konten zuzuordnen (`…/assignable-areas`) | Admin | – | – |
| Bereich anlegen, ändern, (de)aktivieren | `areas.manage` | – | – |
| Ämter eines Bereichs lesen | Mitglied in zugeordneten aktiven Bereichen; `areas.manage` in allen | – | – |
| Ämter anlegen, ändern, löschen; dafür die Namen der aktiven Konten lesen | `areas.manage` | – | – |
| Mitglieder lesen | `members.read` oder `members.manage` | – | – |
| Mitglieder anlegen, aus einer Datei importieren, ändern, (de)aktivieren | `members.manage` | – | – |
| Aufgaben lesen und kommentieren | `tasks.read` in zugeordneten aktiven Bereichen; `tasks.manage` überall | – | – |
| Aufgaben anlegen | `tasks.create` in zugeordneten aktiven Bereichen; `tasks.manage` überall | – | – |
| Namen der möglichen Verantwortlichen und die Ämter eines Bereichs dafür lesen | `tasks.read` oder `tasks.create` in zugeordneten aktiven Bereichen; `tasks.manage` überall | – | – |
| Aufgaben bearbeiten, Status und Teilschritte ändern | `tasks.read` für verantwortete, vertretene oder selbst angelegte; `tasks.manage` für alle | – | – |
| Eigenen Teilschritt abhaken und den eigenen Haken entfernen | `tasks.read` (oder `tasks.manage`), solange die Aufgabe offen ist | – | – |
| Labels lesen | `tasks.read`, `tasks.manage` oder `tasks.labels`; die Anzahl der Aufgaben je Label nur mit `tasks.labels` | – | – |
| Labels anlegen, umbenennen, zusammenführen, löschen | `tasks.labels` | – | – |
| Labels einer Aufgabe setzen | wie Aufgaben bearbeiten | – | – |
| Karten verschieben und umsortieren | wie Aufgaben bearbeiten | – | – |
| Namen und Reihenfolge der Spalten lesen | `tasks.read` oder `tasks.manage` | – | – |
| Spalten umbenennen und verschieben | `tasks.labels` | – | – |
| Eigene Aufgaben über alle Vereine (`/api/my-tasks`; offene, mit `closedSince` auch abgeschlossene) | je Verein `tasks.read` oder `tasks.manage`, sonst fehlen dessen Aufgaben | leer | – |
| Privaten Raum anlegen (`/api/private-space`), eigene private Aufgaben (`/api/my-tasks` mit `includePrivate`) | Mitglied | nur Betreiber | – |
| Aufgaben und Labels im privaten Raum | gehört zu keinem Verein: nur der Eigentümer | – | – |
| Umfragen lesen | Mitglied: eigene und freigegebene | – | – |
| Umfrage beantworten | – | – | mit dem Link der Umfrage |
| Umfragen anlegen | ein eigenes Ressort mit `surveys.create`, nur für dieses | – | – |
| Umfrage starten | wie anlegen, dazu `members.read` oder `members.manage` | – | – |
| Durchgänge von Prozessen sehen | Mitglied mit beteiligtem Ressort oder als verantwortliche Person | – | – |
| Prozesse starten, Schritte erledigen | Mitglied mit dem vorgesehenen Ressort | – | – |
| Protokoll des Vereins lesen | `audit.read` | – | – |

## Regeln

- Ein neuer Verein bekommt beim Anlegen die Standardressorts mit ihren Rechten, das Ressort „Verwaltung“ und sein erstes Admin-Konto, das in „Verwaltung“ ist. Der Betreiber wird dadurch nicht Mitglied.
- Ein gesperrter Verein ist für alle Mitglieder unzugänglich, bis ein Betreiber ihn entsperrt.
- Jeder Verein hat immer mindestens ein aktives Admin-Konto. Das letzte kann weder herabgestuft noch deaktiviert werden.
- Niemand kann den eigenen Zugang deaktivieren.
- Der Anmeldename ist die E-Mail-Adresse und gilt für alle Vereine. Konten von vor dieser Regel behalten ihren alten Namen.
- Den eigenen Namen ändert jede Person selbst, er gilt in allen Vereinen. Den Anmeldenamen kann zurzeit niemand ändern.
- Das Profilbild sieht nur die Person selbst, auch Admins und Betreiber nicht. Alle anderen sehen die Initialen.
- Änderungen am eigenen Profil stehen im Betriebsprotokoll, ohne Namen und ohne Bild.
- Legt ein Admin ein Konto mit einer schon bekannten Adresse an, wird das vorhandene Konto aufgenommen. Name und Passwort bleiben, wie sie sind.
- Gehört ein Konto auch zu einem anderen Verein (ein privater Raum ist keiner) oder einem Betreiber, kann ein Vereins-Admin Namen und Passwort nicht ändern. Das Passwort setzt ein Betreiber zurück; den Namen kann ein Betreiber ändern, der auch Admin des Vereins ist. Sonst könnte ein Vereins-Admin über das Passwort Zugang zu einem fremden Verein bekommen.
- Inhaber und Vertretung eines Amts müssen aktive Mitglieder desselben Vereins und verschiedene Personen sein.
- „Zugang deaktivieren“ betrifft nur den einen Verein: Die Person verliert dort alle Ämter, die beim Reaktivieren nicht zurückkommen. Ihre Anmeldungen enden, wenn sie danach zu keinem Verein mehr Zugang hat; ein privater Raum zählt dabei nicht.
- Ein deaktivierter Bereich verschwindet sofort für alle, die ihn nur zugeordnet haben. Wer `areas.manage` hat, sieht ihn weiter und kann ihn reaktivieren; Admins sehen ihn unter „Konten“, um Zuordnungen zu pflegen.

## Offen für die nächsten Fachbereiche

Aus dem Pilot zu übernehmen und vor der Umsetzung zu bestätigen:

- **Dateien an Aufgaben:** Wer Aufgaben lesen darf, darf sie wie Kommentare auch zu fremden Aufgaben ihrer Bereiche beisteuern.
- **Bereichsübergreifende Inhalte:** Vorlagen und Wissensbasis ohne Bereich sind für alle sichtbar, aber nur von Admins änderbar.
- **Verlauf:** Der Verlauf einer Aufgabe (Ausschnitt aus dem Protokoll) ist für alle sichtbar, die die Aufgabe sehen.
