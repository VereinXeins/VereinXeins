# Umsetzungsplan: Prozessschicht fertigstellen – Angaben, Ergebnisse, Kanäle, Prozessmodul

> **Für Agents:** Umsetzen mit superpowers:executing-plans. Tests zuerst.

**Ziel:** Die Prozessschicht kann, was jeder echte Prozess braucht: Angaben beim Start, Ergebnisse an Schritten, Auswahl der Kanäle in einem Durchgang. Jeder Schritt nennt sein Prozessmodul. Kein Prozess wird damit gebaut; der erfundene Beispielprozess prüft die Schicht.

**Vorgabe:** [ADR-0017](../../adr/0017-prozessschicht.md), „Beschreibung eines Prozesses“, „Durchgang“, „Kanäle“ und der letzte Absatz von „Umsetzung“. Namen nach dem Glossar des Teams (Prozessmodul, Prozessschritt, Durchgang).

## Umfang

| Teil | Inhalt |
| --- | --- |
| Beschreibung | `processes.Field` (Text, Zahl, Datum, Ja/Nein, Auswahl, Kanäle), `Definition.Inputs`, `Definition.Channels`, `Step.Module`, `Step.Result`; `Validate` prüft alles |
| Schema | Migration `000036`: `processes.runs.input_fields`, `inputs`, `channels`; `processes.steps.module`, `result_fields`, `result`. Alle mit Standardwert oder leer erlaubt, damit die vorherige Version weiterläuft |
| API | `ProcessField`, `ProcessValues`, `ProcessModule`; Angaben in Start und Bearbeiten, Ergebnis in der Aktion `complete`; Durchgang liefert Felder, Werte, vorgesehene und verfügbare Kanäle |
| Oberfläche | Felder im Dialog „Prozess starten“ und „Durchgang bearbeiten“, Dialog für das Ergebnis beim Erledigen, Angaben und Ergebnisse auf der Seite des Durchgangs, Hinweis ohne verfügbaren Kanal |
| Beispielprozess | Fassung 2 mit Angaben, Ergebnissen aller Arten, Kanälen und Modulen |

## Entscheidungen

Eigene Festlegungen, noch zu bestätigen:

| Thema | Festlegung |
| --- | --- |
| Arten von Feldern | Text, Zahl, Datum, Ja/Nein, Auswahl (eine aus mehreren), Kanäle. Dateien, Personen und Listen fehlen, bis der Kern sie anbietet (Ablage, Einsätze). |
| Ein Modell für Angaben und Ergebnisse | Dieselben Felder für den Start und für Schritte, damit Oberfläche und Prüfung nur einmal existieren. |
| Felder werden kopiert | Wie die Schritte: Ein laufender Durchgang fragt weiter, was er beim Start gefragt hat, auch wenn sich der Prozess ändert. |
| Wer Angaben ändert | Nur die verantwortliche Person, solange der Durchgang läuft; über „Bearbeiten“, zusammen mit Titel und Stichtag. |
| Wer Angaben und Ergebnisse sieht | Alle, die den Durchgang sehen. Eine feinere Sichtbarkeit je Feld gibt es nicht. |
| Ergebnis beim Wiederöffnen | Das Ergebnis wird gelöscht und beim erneuten Erledigen neu eingetragen. |
| Ergebnis bei „entfällt“ | Kein Ergebnis. |
| Kanäle | Ein Feld der Art Kanäle bietet an, was der Prozess vorsieht und der Verein nutzt, geprüft bei der Eingabe. Spätere Änderungen der Kanäle ändern Gespeichertes nicht: Wer Angaben korrigiert, behält einen schon gewählten Kanal, auch wenn der Verein ihn inzwischen ausgeschaltet hat, kann ihn aber nicht neu wählen. |
| Kein Kanal verfügbar | Die Seite des Durchgangs weist darauf hin. Ein Schritt, der einen Kanal verlangt, lässt sich nicht erledigen, bis ein Admin einen einschaltet. Er wird nicht stillschweigend ohne Kanal erledigt. |
| Prozessmodul | Pflicht für jeden Schritt, aus dem Katalog M-01 bis M-24 ohne M-03. Die Namen stehen im Code (`modules.go`) und folgen der Notiz „Bausteine“ im Gedächtnis; ändert sie sich dort, wird der Code angepasst. |
| Modul in der Oberfläche | Der Name des Moduls steht am Schritt, ohne Nummer. |
| Keine Wirkung auf den Ablauf | Angaben und Ergebnisse verzweigen nichts und lassen keine Schritte entfallen (ADR-0017: keine Verzweigungen außer „Schritt entfällt“). |
| Protokoll | Weder Angaben noch Ergebnisse, nur der Schlüssel des Schritts bzw. `inputs` als geändertes Feld (ADR-0016). |
| Grenzen | Text höchstens 2000 Zeichen, Zahlen bis eine Milliarde mit sechs Nachkommastellen (mehr wird gerundet), höchstens 50 Felder je Start oder Schritt. |
| Keine Prüfung in der Datenbank | Dass nur erledigte Schritte ein Ergebnis haben, sichert der Code. Eine Bedingung in der Tabelle bräche „Wieder öffnen“ der vorherigen Version, solange sie während eines Deployments noch läuft. Bleibt dabei ein Ergebnis an einem offenen Schritt stehen, wird es nicht angezeigt und beim Erledigen ersetzt. |

## Nicht enthalten

- Schritte für andere als Ressort oder verantwortliche Person, eingebaute Standardprozesse, Notroutine, persönliche Links: erst mit dem Prozess, der sie braucht.
- Module, die von selbst laufen (Erinnern, Berechnen): eigene Schritte nach ADR-0017 „Ausführung“.
