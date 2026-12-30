# 0017: Gemeinsame Schicht für Prozesse über Kern und App-Funktionen

- **Status:** angenommen, Umsetzung schrittweise
- **Datum:** 2026-12-28

## Kontext

Prozesse kommen als Vorgabe aus der Prozess-Schablone: Schritte mit zuständigem Ressort, Zeitpunkt, Ampel, Ein- und Ausgaben. Die App kennt dafür noch nichts Gemeinsames. Für den Prozess S01 „Umfrage durchführen“ (Prozessmodul M-07) ist eine eigene App-Funktion „Umfragen“ gebaut. Ginge es so weiter, bekäme jeder Prozess eigene Tabellen, Seiten und einen eigenen Menüpunkt, und Durchgang, Schritte und Fristen entstünden jedes Mal neu.

Außerdem brauchen Prozesse vorhandene App-Funktionen: K01 Heimspieltag fragt die Verfügbarkeit mit einer Umfrage ab. App-Funktionen dürfen einander aber nicht nutzen ([ADR-0014](0014-modularer-monolith.md)).

Geprüft ist der Vorschlag an S02 Bewirtung (13 Schritte, zwei Ressorts) und K01 Heimspieltag (18 Schritte, mit Umfrage).

## Entscheidung

Prozesse bekommen eine eigene Schicht `internal/processes/` mit dem Datenbankschema `processes`. **Der Prozess steht im Code, der einzelne Durchgang in der Datenbank.**

```mermaid
flowchart TB
    processes["Prozesse<br/>S02 · K01 · …"] --> modules["App-Funktionen<br/>Umfragen · Aufgaben"]
    processes --> core["Kern<br/>Mitglieder · Ressorts · Protokoll"]
    modules --> core
```

### Abhängigkeiten

- Prozesse dürfen Kern und App-Funktionen nutzen. Kern und App-Funktionen kennen keine Prozesse, App-Funktionen weiterhin einander nicht. Das ergänzt ADR-0014; `internal/architecture` und ESLint prüfen es.
- Prozesse greifen nie auf Tabellen einer App-Funktion zu, sondern rufen deren Funktionen auf. Damit Schritt, Umfrage und Protokolleintrag in **einer** Transaktion entstehen, bietet die App-Funktion dafür Funktionen an, die `*store.Queries` entgegennehmen, wie es der Kern heute schon tut. Rechte und Regeln der App-Funktion gelten dabei unverändert.
- Die Prozesse sind je Verein zuschaltbar wie eine App-Funktion. Braucht ein Prozess eine App-Funktion, die ausgeschaltet ist, lässt er sich nicht starten.

### Beschreibung eines Prozesses

Je Prozess beschreibt ein Paket im Code: Schlüssel und Fassung (S02, 1), verantwortliches Ressort, Ressorts, die ihn anstoßen dürfen, Angaben beim Start, die vorgesehenen Kanäle und die Schritte. Ein Schritt nennt sein Prozessmodul (M-01 bis M-24) und hat Titel, Anleitung, Zuständigkeit (Ressort oder verantwortliche Person), Ampel, Frist in Tagen zum Stichtag, auf Wunsch eine Bedingung, die Schritte, die vorher erledigt sein müssen, und die Felder seines Ergebnisses.

Die Vorgabe aus der Schablone bleibt maßgeblich. Vereine ändern Prozesse nicht.

### Durchgang

| Tabelle | Inhalt |
| --- | --- |
| `processes.runs` | Prozess und Fassung, Titel, Stichtag, Angaben beim Start, verantwortliche Person, Zustand (läuft, abgeschlossen, abgebrochen), `version` |
| `processes.steps` | Schritt mit Titel, Zuständigkeit und Frist, übernehmende Person, Zustand (offen, erledigt, entfällt), Ergebnis, wer ihn wann erledigt hat |

- Beim Start werden die Schritte aus dem Code in den Durchgang **kopiert**. Ändert sich der Prozess später, bleiben laufende Durchgänge, wie sie sind. Der Code muss alte Fassungen auswerten können, solange es offene Durchgänge damit gibt.
- Wer startet, ist für den Durchgang verantwortlich.
- Wird der Stichtag verschoben, rücken die Fristen offener Schritte mit. Ein Abbruch lässt offene Schritte entfallen; Erledigtes bleibt sichtbar.
- Angaben beim Start liegen als JSON am Durchgang, Ergebnisse eines Schritts als JSON am Schritt. Beides sind Felder der Arten Text, Zahl, Datum, Ja/Nein, Auswahl und Kanäle; die Felder werden wie die Schritte in den Durchgang kopiert und die Werte dagegen geprüft, wie beim Formular einer Umfrage. Es gibt keine Tabellen je Prozess. Was mehrere Prozesse brauchen, wird ein Fachpaket im Kern oder eine App-Funktion.
- Alle Änderungen eines Durchgangs, auch an Schritten, erhöhen dessen `version` und stehen im Protokoll, ohne Namen und Freitexte ([ADR-0016](0016-lebenszyklus-und-loeschung.md)).

### Schritte und Aufgaben

Schritte sind **keine** Aufgaben der App-Funktion „Aufgaben“ (`tasks`). Eine Aufgabe gehört zu einem Bereich und Personen, ein Schritt zu einem Ressort; auch die Rechte unterscheiden sich. Als Kopie in beiden Modellen gäbe es zwei Zustände, die auseinanderlaufen. Die Startseite und „Meine Aufgaben“ zeigen beides zusammen, wie der Kalender es heute mit Aufgaben und Umfragen macht.

Eine Person aus dem Ressort übernimmt einen Schritt sichtbar für die anderen. Ein versehentlich abgeschlossener Schritt lässt sich wieder öffnen, solange kein späterer darauf aufbaut. Hat beim Start niemand das nötige Ressort, weist die App darauf hin.

### Rechte

| Wer | Darf |
| --- | --- |
| Ressorts laut „Dürfen anstoßen“ | starten |
| verantwortliche Person | Durchgang sehen, Stichtag ändern, abbrechen, abschließen |
| Personen im verantwortlichen Ressort oder in einem Ressort mit einem Schritt | Durchgang sehen |
| Personen im verantwortlichen Ressort | die Verantwortung übernehmen, wenn die verantwortliche Person ausfällt |
| Personen im Ressort des Schritts | diesen Schritt übernehmen und erledigen |

Admins haben hier keine Sonderrechte. Bei „Prüfen & freigeben“ gibt eine andere Person frei als die, die den geprüften Schritt erledigt hat. Zugriff auf Durchgänge gibt keinen Zugriff auf Umfragen: Dafür gelten deren Regeln.

### Ausführung

- **Rot und gelb:** Eine Person erledigt oder bestätigt den Schritt.
- **Grün ohne Zeitbezug**, etwa Berechnen: läuft in der Transaktion, die den vorigen Schritt abschließt.
- **Grün mit Zeitbezug**, etwa Erinnern: Die App zeigt den fälligen Schritt und liefert den Text zum Kopieren. Was überfällig ist, wird beim Lesen berechnet. Automatisch läuft das erst mit den Hintergrundaufträgen und dem Versand aus [ADR-0018](0018-hintergrundauftraege-und-mails.md).
- Ein Schritt kann zuerst von Hand erledigt und später durch eine Funktion ersetzt werden. Der Prozess ändert sich dabei nicht. Fertig ist ein Prozess erst, wenn er seine Vorgabe ganz erfüllt.

### Kanäle

Jeder Prozess nennt die Kanäle, über die er Menschen erreicht. Welche davon ein Verein nutzt, stellt er einmal ein: im Kern, Paket `internal/channels`, geändert von Admins, auch als Schritt der Ersteinrichtung.

- Kanäle sind E-Mail, WhatsApp, Signal, Website, Aushang und persönlich. Je Kanal speichert der Verein, ob er ihn nutzt, und auf Wunsch einen Hinweis, etwa welche Gruppe gemeint ist. Einladungslinks zu Gruppen gehören nicht hinein. Für E-Mail kommt das eigene Postfach des Vereins dazu, beschrieben in ADR-0018.
- Zur Auswahl stehen in einem Durchgang nur Kanäle, die der Prozess vorsieht **und** der Verein nutzt. Bleibt keiner übrig, weist die App darauf hin.
- Alle Kanäle liefern zuerst Text und Link zum Kopieren; dass verteilt wurde, vermerkt eine Person. Nur E-Mail verschickt die App später selbst ([ADR-0018](0018-hintergrundauftraege-und-mails.md)). WhatsApp bleibt von Hand: Der automatische Weg kostet je Nachricht und setzt für Gruppen ein offizielles Unternehmenskonto voraus.
- Umfragen nutzen dieselben Kanäle.

### Oberfläche

Das Menü „Prozesse“ zeigt unter „Alle Durchgänge“ laufende Durchgänge und was man selbst starten darf. Ein Durchgang ist eine Seite mit seinen Schritten. Neue Prozesse bekommen keinen eigenen Menüpunkt. Die Namen folgen dem Glossar des Teams.

### Nicht enthalten

- kein Baukasten für Vereine, keine Verzweigungen außer „Schritt entfällt“
- kein Umbau von S01: Umfragen bleiben eine App-Funktion und einzeln startbar
- Prozesse, die andere Prozesse einbauen (Bewirtung im Heimspieltag), erst mit dem ersten Fall

## Umsetzung

Je Punkt ein eigener PR, der für sich live gehen kann:

1. Schicht mit Tabellen, Rechten, Grenzprüfung und den Seiten „Alle Durchgänge“ und Durchgang
2. Schritte auf der Startseite und unter „Meine Aufgaben“
3. Kanäle je Verein
4. Hintergrundaufträge und danach E-Mail-Versand, zuerst für Umfragen ([ADR-0018](0018-hintergrundauftraege-und-mails.md))
5. S02 nach seiner Vorgabe; offene Fragen dazu werden erst dann geklärt
6. K01 mit Umfrage; damit ist auch die Verbindung zu einer App-Funktion belegt

Umgesetzt sind die Punkte 1 bis 3, dazu Angaben beim Start, Ergebnisse an Schritten, die Auswahl der Kanäle in einem Durchgang und das Prozessmodul je Schritt. Schritte führt weiterhin immer eine Person aus; kein Modul läuft schon von selbst.

Bis S02 fertig ist, prüft ein erfundener Beispielprozess die Schicht. Er ist nur in Tests und in den lokalen Demodaten vorhanden. „Prozesse“ bleibt so lange für alle Vereine ausgeschaltet.

## Konsequenzen

- Ein neuer Prozess besteht vor allem aus seiner Beschreibung und den Funktionen, die es noch nicht gibt. Durchgang, Fristen, Rechte und Protokoll sind schon da.
- App-Funktionen bleiben voneinander unabhängig und lassen sich trotzdem in Prozessen verbinden.
- Jede Änderung an einem Prozess braucht ein Deployment. Das ist gewollt, weil das Entwicklerteam die Prozesse vorgibt.
- „Meine Aufgaben“ führt zwei Quellen zusammen, Filter und Sortierung müssen für beide gelten.
- JSON-Ergebnisse prüft nur der Code, nicht die Datenbank.
- Ob die Schicht für Prozesse mit Umfrage passt, zeigt erst K01. Bis dahin ist das eine Annahme.

## Verworfene Alternativen

- **Jeder Prozess eine eigene App-Funktion** – kein Vorlauf, aber dieselben Teile entstehen immer wieder und App-Funktionen lassen sich nicht verbinden.
- **Prozesse als Daten, von Vereinen änderbar** (wie im Pilot) – ohne Code erweiterbar, reicht aber nur für Checklisten. Berechnen, Freigeben oder eine Umfrage brauchen trotzdem Code.
- **Workflow-Engine wie Temporal** – stark bei langen automatischen Ketten über viele Systeme. Unsere Prozesse warten vor allem auf Menschen, und ihren Stand muss die App ohnehin selbst kennen, um ihn zu zeigen. Er läge dann an zwei Stellen, dazu käme ein eigener Server. Mehr dazu in [ADR-0018](0018-hintergrundauftraege-und-mails.md).
- **App-Funktionen über Ereignisse verbinden** – für lose Reaktionen geeignet. Ein Prozess muss aber wissen, ob der Schritt gelungen ist und was herauskam.
- **Schritte als Aufgaben speichern** – eine Liste weniger, aber Aufgaben müssten zusätzlich Ressorts, Reihenfolge und Ergebnisse kennen.
