# Fachlicher Umfang

Der Umfang orientiert sich am Pilot [`albrecfa05/ehrenamt-app`](https://github.com/albrecfa05/ehrenamt-app) (Node.js + SQLite, Tischtennis-Ehrenamt in Verein und Bezirk). Der Pilot hat gezeigt, was möglich und gewünscht ist; dieses Repository baut es sauber neu auf. Die Liste unten ist die Landkarte, keine Zusage für die Reihenfolge.

## Grundsätze aus dem Pilot

- Die App liefert **Entwürfe, Prüfungen und Übersichten**. Entscheidungen, Unterschriften und Zahlungen bleiben beim Amt.
- Zahlungen, Lastschriften, Bankvorgänge und Bestellungen sind **technisch gesperrt**. Mails entstehen nur als Entwurf. Ausnahme sind Einladungen und Erinnerungen zu Umfragen: Wer die Umfrage startet, sieht vorher Texte, Anzahl und Termine und bestätigt den Versand ([ADR-0018](adr/0018-hintergrundauftraege-und-mails.md)).
- Regeln werden **im Backend** durchgesetzt, nicht nur in der Oberfläche.
- Das **Protokoll** ist nur anhängend (keine Änderung, keine Löschung).
- **Bereichstrennung:** Personen sehen nur die Bereiche (Vereine, Bezirk), denen sie zugeordnet sind.

## Fachbereiche

| Bereich | Inhalt im Pilot |
| --- | --- |
| Konten, Ressorts, Bereiche | Konten mit Ressorts und dem Schalter Admin; Bereiche (Vereine, Bezirk) mit Ämtern, Inhaber und Vertretung |
| Aufgaben | Frist, Verantwortliche, Status (inkl. „wartet auf Zulieferung“), Teilschritte mit eigenem Amt oder eigener Person und Frist, Kommentare, Zeiterfassung, Ideenspeicher. Als zuschaltbare App-Funktion umgesetzt, noch ohne Zeiterfassung, Dateien, Verlauf, Sammelbearbeitung und Benachrichtigungen. Jedes Konto hat dazu „Privat“: eigene Aufgaben, die andere nicht sehen |
| Vorgangsvorlagen | Wiederkehrende Prozesse mit Schritten, Anleitung und maximaler Automatisierungsstufe |
| Jahreskalender | Wiederkehrende Aufgaben je Amt mit Vorlauf; Monatskalender; ICS-Abo. Umgesetzt ist der Monatskalender auf der Startseite, nur mit Fristen von Aufgaben und Umfragen |
| Textvorlagen & Entwürfe | Vorlagen mit Variablen, versioniert; daraus erzeugte Entwürfe |
| Ablage | Dateien mit einheitlicher Benennung, Zuordnung zu Aufgaben, Volltextsuche |
| Eingang | Eingänge (Mail, Upload) als Aufgabenvorschläge, Prüfung auf verdächtige Inhalte |
| Automatisierungen | Regeln mit Stufenmodell, Freigabe durch Admin, Katalog zum Ein-/Ausschalten |
| Wissensbasis & Auskunft | Satzung, Ordnungen; Antworten nur mit Fundstelle |
| Spielbetrieb | Spielpläne (click-TT/nuLiga), Heimspieltage, Hallen-/Platzbuchung |
| Zuschaltbare App-Funktionen | Vorstandsarbeit, Gemeinschaft, Öffentlichkeit, Newsletter/Jahrbuch |
| Umfragen | Nicht im Pilot. App-Funktion „Umfragen“ für den Prozess S01 „Umfrage durchführen“ (Prozessmodul M-07): Umfrage an Mitglieder über einen allgemeinen Link, mit mehreren Fragetypen, Abschnitten und Verzweigungen, auf Wunsch anonym, mit Auswertung. Von Hand vollständig nutzbar; Einladungen und zwei Erinnerungen gehen auf Wunsch per E-Mail hinaus. Das Ergebnis gibt es mit Tortendiagramm und als CSV |
| Protokoll | Unveränderliches Änderungsprotokoll, Verlauf je Aufgabe |
| Anbindungen | Microsoft 365 (Postfach, Kalender, Ablage), Jugendplaner, optional KI-Assistent |

Neue fachliche Entscheidungen, die den Umfang ändern, werden hier nachgetragen; technische Entscheidungen als ADR in [adr/](adr/).
