# 0019: Rechte je Ressort

- **Status:** angenommen, Umsetzung schrittweise
- **Datum:** 2026-12-29

## Kontext

Was jemand darf, steht heute an rund 20 Stellen fest im Code: Admin darf im Verein alles, Zuarbeit fast nichts, dazu einzelne Regeln je Ressort (Mitglieder lesen, Mitgliederverwaltung, Umfragen). Vereine können daran nichts ändern. [F3](../offene-fragen.md) sieht ein Berechtigungssystem mit mitgelieferten Standardrollen und eigenen Rollen vor.

Vereine denken schon in Ressorts, und die Prozess-Schablone nennt sie für jeden Schritt. Eine zweite Sorte „Rolle“ daneben müsste man erklären und pflegen.

## Entscheidung

**Die Ressorts sind die Rollen.** Jede Aktion der App hat ein Recht, und der Verein stellt je Ressort ein, welche Rechte es hat. Wer mehrere Ressorts hat, hat die Rechte aller zusammen.

### Ziele und Grenzen

- Admins eines Vereins stellen Rechte selbst ein, ohne Deployment und ohne Betreiber.
- Ein neuer Verein ist ohne Einstellen sinnvoll benutzbar: Die zehn Standardressorts kommen mit unserem Standard.
- Ein Verein kann sich nicht aussperren.
- **Nicht** Teil davon: Rechte je einzelner Person, Rechte je Bereich, zeitlich begrenzte Rechte, Rechte der Betreiber.
- **Darf nicht passieren:** dass ein Recht etwas öffnet, was heute der verantwortlichen Person vorbehalten ist (Umfragen, Durchgänge), oder dass Vereine über Rechte einen Prozess aus der Schablone verändern.

### Admin bleibt ein fester Schalter am Konto

Admins verwalten Konten, Ressorts und Rechte, führen die Ersteinrichtung des Vereins durch und können das nicht verlieren. Die Regel „jeder Verein hat mindestens ein aktives Admin-Konto“ bleibt. Alles andere dürfen auch Admins nur über ihre Ressorts. Ein Admin kann sich die Rechte selbst geben; das steht im Protokoll.

Die Rolle Zuarbeit entfällt. `memberships.role` wird zu einem Wahrheitswert `admin`.

### Ressorts je Verein

Ressorts werden Daten des Vereins (Kern, Paket `internal/departments`):

| Tabelle | Inhalt |
| --- | --- |
| `departments` | Verein, Schlüssel, Name, `standard`, aktiv, `version` |
| `department_permissions` | Verein, Ressort, Recht |
| `membership_departments` | Verein, Konto, Ressort; ersetzt `memberships.departments` |

- Die zehn Standardressorts hat jeder Verein. Sie lassen sich nicht löschen, umbenennen oder deaktivieren, weil Prozesse sie nennen. Ihre Rechte sind änderbar.
- Eigene Ressorts legt der Verein an, benennt sie um und deaktiviert sie. Gelöscht wird nicht, damit Protokoll und alte Zuordnungen lesbar bleiben. Ein deaktiviertes Ressort gibt keine Rechte.
- Eigene Ressorts kommen in keinem Prozess vor. Umfragen können auch für sie laufen, wenn das Ressort `surveys.create` hat.
- Wird ein Ressort deaktiviert, gilt für seine Umfragen dasselbe wie heute beim Verlust des Ressorts: Entwürfe lassen sich nicht mehr starten, laufende Umfragen samt Erinnerungen laufen weiter.

### Katalog der Rechte

Der Katalog steht im Code. Kern, Module und Prozessschicht melden ihre Rechte an wie heute ihr Manifest: Schlüssel, deutscher Name, Beschreibung, Gruppe und die Standardressorts, die es nach unserem Standard haben. Ein Recht ohne Eintrag im Katalog gibt es nicht; ein Test prüft, dass jeder Endpunkt für Vereine entweder ein Recht verlangt, Admins vorbehalten ist oder ausdrücklich als „für alle Mitglieder“ markiert ist.

Rechte eines ausgeschalteten Moduls zeigt die Oberfläche nicht an; sie bleiben gespeichert.

Startkatalog, abgeleitet aus der heutigen Matrix:

| Recht | Bedeutung | Standard |
| --- | --- | --- |
| `members.read` | Mitglieder lesen | alle zehn |
| `members.manage` | Mitglieder anlegen, importieren, ändern, (de)aktivieren | Mitgliederverwaltung, Vorstand |
| `areas.manage` | Bereiche und Ämter verwalten, auch inaktive sehen | Vorstand |
| `channels.manage` | Kanäle ein- und ausschalten, Hinweis ändern | Vorstand, Öffentlichkeitsarbeit |
| `mailbox.manage` | Postfach des Vereins einrichten, verbinden, testen, entfernen | keines der zehn; nur „Verwaltung“ |
| `audit.read` | Protokoll des Vereins lesen | Vorstand |
| `tasks.read` | Aufgaben der eigenen Bereiche lesen und kommentieren; verantwortete, vertretene und selbst angelegte bearbeiten | alle zehn |
| `tasks.create` | Aufgaben in den eigenen Bereichen anlegen | alle zehn |
| `tasks.manage` | alle Aufgaben des Vereins sehen, anlegen und bearbeiten, auch in inaktiven Bereichen | Vorstand |
| `surveys.create` | Umfragen für dieses Ressort anlegen und starten | alle zehn |

Ohne Recht für alle Mitglieder des Vereins: eigenes Profil, Übersicht, Kanäle lesen, Bereiche und Ämter lesen, soweit zugeordnet.

Wo heute „oder Admin“ steht, tritt ein Recht an die Stelle: `areas.manage` sieht und ändert alle Bereiche, auch inaktive; `tasks.manage` gilt in allen Bereichen, und wer es hat, kann überall verantwortlich sein oder vertreten. Admins sehen unter „Konten“ weiter die Namen aller Bereiche, um sie zuzuordnen, auch sich selbst; auf „Bereiche & Ämter“ sehen sie ohne `areas.manage` nur die zugeordneten.

Ein verwaltendes Recht schließt das Lesen ein: `members.manage` genügt, wo `members.read` verlangt ist, `tasks.manage`, wo `tasks.read` oder `tasks.create` verlangt ist. Eine Umfrage zu starten verlangt außer `surveys.create` im Ressort auch, Mitglieder lesen zu dürfen, weil der Start die Eingeladenen festlegt.

### Ressort „Verwaltung“

Admins brauchen zum Einrichten Rechte, sollen aber nicht in den Vorstand rutschen: Der Vorstand hat Schritte in Prozessen und eigene Umfragen, und Admins sehen beides heute bewusst nicht. Jeder Verein bekommt deshalb zusätzlich ein eigenes Ressort „Verwaltung“ mit allen verwaltenden Rechten (`members.manage`, `areas.manage`, `channels.manage`, `mailbox.manage`, `audit.read`, `tasks.manage`, dazu die lesenden). Das erste Admin-Konto eines neuen Vereins und alle heutigen Admins sind darin. Es ist ein eigenes Ressort wie jedes andere: Der Verein kann es umbenennen, ändern oder deaktivieren, und es kommt in keinem Prozess vor.

### Was Rechte nicht ändern

- **Eigentum:** Eine Umfrage sehen nur die verantwortliche Person und wer Zugriff bekommen hat. Das Recht `surveys.create` sagt nur, wer eine anlegen darf.
- **Bereiche:** `tasks.read` und `tasks.create` gelten in den zugeordneten Bereichen. Nur `tasks.manage` gilt im ganzen Verein.
- **Prozesse:** Wer einen Ablauf startet, sieht und welche Schritte erledigt, legt die Vorgabe über die Ressorts fest ([ADR-0017](0017-prozessschicht.md)). Dafür gibt es keine einstellbaren Rechte.
- **Module:** Ein ausgeschaltetes Modul antwortet weiter mit 404, vor jeder Rechteprüfung.
- **Betreiber** bleiben, wie sie sind.

### Standard und Vorschläge

- Beim Anlegen eines Vereins werden die Rechte unseres Standards für die zehn Ressorts **kopiert**. Danach gilt, was beim Verein gespeichert ist.
- Je Standardressort gibt es „Auf Standard zurücksetzen“. Die Oberfläche zeigt, wo ein Ressort vom Standard abweicht.
- Kommt mit einer neuen Version ein Recht dazu, vergibt eine von Hand geschriebene Migration es einmal an die Standardressorts, bei allen Vereinen. Ein Test prüft, dass ein frisch migrierter Verein genau den Standard aus dem Katalog hat. Bestehende Rechte ändert eine neue Version nie; es gibt keinen Abgleich des Standards beim Start.
- Für eigene Ressorts bietet die App beim Anlegen Vorschläge an: „Mitarbeit“ (lesen, Aufgaben, Umfragen), „Leitung“ (dazu alles Verwaltende), „wie ein Standardressort“ oder leer. Ein Vorschlag füllt nur die Häkchen vor; gespeichert wird, was der Admin bestätigt.

### Prüfung

- `access.Principal` trägt die Rechte des Kontos im Verein, geladen mit der Mitgliedschaft bei jeder Anfrage. Services prüfen mit `access.Require(p, recht)`; `RequireAdmin` bleibt für Konten, Ressorts, Rechte und Ersteinrichtung.
- Für Rechte, die am Ressort hängen (`surveys.create`), gibt es `access.RequireIn(p, ressort, recht)`.
- `/api/auth/me` liefert je Verein die Rechte, damit das Frontend ausblendet, was abgelehnt würde.
- Jede Änderung an Ressorts und Rechten erhöht die `version` des Ressorts und steht im Protokoll mit Vorher und Nachher.

### Oberfläche

- „Ressorts & Rechte“ im Menü der Admins: Liste der Ressorts über `ListPage`; je Ressort eine Seite mit den Rechten, gruppiert nach Fachgebiet, mit Erklärung je Recht und den Personen im Ressort.
- Ein Schritt „Ressorts & Rechte“ in der Ersteinrichtung des Vereins zeigt den Standard und lässt ihn anpassen oder überspringen.
- „Konten“ ordnet Ressorts zu wie heute, jetzt auch eigene. Die Auswahl der Rolle wird zu einem Schalter „Admin“.

### Übergang

Bestehende Vereine sollen nach dem Wechsel dasselbe dürfen wie vorher, soweit das Modell es zulässt:

- Jeder Verein bekommt die zehn Standardressorts mit dem Standard.
- Heutige Admins bleiben Admin und kommen in das Ressort „Verwaltung“, weil sie sonst Mitglieder, Bereiche, Aufgaben und Protokoll verlören.
- Wer heute als Zuarbeit im Vorstand oder in der Öffentlichkeitsarbeit ist, bekommt mit dem Standard mehr als bisher (etwa Protokoll und alle Aufgaben). Das nehmen wir hin, solange nur Demodaten betroffen sind; vor dem ersten echten Verein ist es erneut zu prüfen.
- Heutige Zuarbeitende ohne Ressort verlieren Aufgaben. Sie bekommen deshalb ein eigenes Ressort „Mitarbeit“ mit `tasks.read` und `tasks.create`, das der Verein umbenennen oder auflösen kann.
- Hat ein Verein schon ein eigenes Ressort „Verwaltung“ oder „Mitarbeit“, heißt das neue „Verwaltung 2“ bzw. „Mitarbeit 2“.
- `tenants.permissions_seeded` hält fest, dass ein Verein seine Rechte bekommen hat. Einen Verein, den die vorherige Version während des Deployments noch ohne Rechte angelegt hat, stattet der nächste Start einmal aus: Standard, „Verwaltung“ und dessen Admins darin. Danach fasst der Start die Rechte dieses Vereins nicht mehr an.
- Ein Admin, den die vorherige Version in diesem Fenster in einem schon ausgestatteten Verein anlegt, ist nicht in „Verwaltung“ und ordnet sich unter „Konten“ selbst zu.

## Umsetzung

Je Punkt ein eigener PR, der für sich live gehen kann. Migrationen erst erweitern, mit der folgenden Version aufräumen.

1. Ressorts als Daten des Vereins, eigene Ressorts, Zuordnung über `membership_departments`; Verhalten sonst unverändert
2. Katalog, gespeicherte Rechte, `access.Require`; die festen Prüfungen ersetzen; Übergang für bestehende Vereine; `me` liefert Rechte
3. Seite „Ressorts & Rechte“ mit Zurücksetzen und Vorschlägen
4. Schritt in der Ersteinrichtung
5. Rolle Zuarbeit und alte Spalten entfernen; [berechtigungen.md](../berechtigungen.md) neu fassen, F3 beantworten

Umgesetzt sind die Punkte 1 bis 4 und der erste Teil von Punkt 5: `memberships.admin` entscheidet, die Oberfläche zeigt den Schalter „Admin“, und die API liefert `admin`. `memberships.role`, `memberships.departments` und `role` in der API bleiben eine Version lang für die vorherige stehen und fallen danach in zwei Schritten weg (erst nicht mehr schreiben, dann Spalten löschen). `departments`, `membership_departments` und `department_permissions` sind Plattformtabellen ohne Row-Level Security wie `memberships`, weil die Anmeldung Ressorts und Rechte aller Vereine eines Kontos liest, bevor ein Mandant gesetzt ist. Jede Operation eines Vereins nennt in `openapi.yaml` unter `x-access`, was sie verlangt; Tests halten Angabe und Verhalten zusammen. Zurücksetzen und Vorschläge belegen in der Oberfläche nur die Häkchen vor und brauchen keinen eigenen Endpunkt; die Liste der Ressorts trägt keine Rechte, weil alle Mitglieder sie lesen. Ein unter „Konten“ neu ernannter Admin kommt nicht von selbst in „Verwaltung“.

## Konsequenzen

- Ein Konzept statt zwei: Wer in welchem Ressort ist, bestimmt Rechte und Zuständigkeit in Prozessen.
- Ein neues Fachpaket muss seine Rechte und deren Standard anmelden; ohne das besteht der Test nicht.
- Wer mehr darf, braucht ein Ressort, das es darf. Für „Kassenprüfer darf nur das Protokoll lesen“ legt der Verein ein eigenes Ressort an.
- Admins haben nicht mehr automatisch alles. Das ist gewollt, muss aber in der Oberfläche erklärt sein, sonst wirkt es wie ein Fehler.
- Gibt ein Verein dem Vorstand ein Recht, sind auch dessen Schritte in Prozessen betroffen: Rechte und Zuständigkeit lassen sich nicht getrennt vergeben.
- Unser Standard erreicht bestehende Vereine nur für neue Rechte. Ändern wir ihn, bleibt bei ihnen der alte Stand, bis sie zurücksetzen.
- Jede Anfrage lädt die Rechte mit; sie kommen in der Abfrage mit, die schon die Mitgliedschaften lädt.

## Verworfene Alternativen

- **Rollen neben Ressorts** – Rechte und Zuständigkeit getrennt vergebbar, aber zwei Listen je Person, und „Vorstand“ gäbe es zweimal.
- **Admin als Recht** – einheitlicher, aber die App müsste jede Änderung ablehnen, die niemanden mit diesem Recht übrig lässt, und der ganze Vorstand würde automatisch Admin.
- **Nur Abweichungen vom Standard speichern** – ein geänderter Standard käme sofort bei allen an, änderte aber Rechte in Vereinen, ohne dass dort jemand etwas getan hat.
- **Bibliothek für Regeln (Casbin, OPA)** – mächtiger, als wir brauchen: Unsere Frage ist „hat eines der Ressorts dieses Recht“. Eigentum und Bereiche müssten trotzdem im Code bleiben.
- **Rechte je Person** – feiner, aber niemand überblickt mehr, wer was darf.
