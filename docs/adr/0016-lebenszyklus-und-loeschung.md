# 0016: Lebenszyklus, Löschung und personenbezogene Daten im Protokoll

- **Status:** angenommen, Umsetzung schrittweise
- **Datum:** 2026-12-27

## Kontext

Konten und Bereiche lassen sich heute nur deaktivieren, Ämter werden sofort gelöscht. Mit Aufgaben, Dateien und mehreren Vereinen ([ADR-0013](0013-mandantenfaehigkeit.md)) kommen Papierkorb, endgültige Löschung und das Ausscheiden ganzer Vereine dazu.

Dem steht das Protokoll entgegen: Es ist unveränderlich ([ADR-0012](0012-protokoll.md)) und enthält Namen in `actor_name`, `summary` und `details`. Wer eine Person löscht, behält ihren Namen im Protokoll. Außerdem verhindern die Fremdschlüssel des Protokolls, dass ein Konto oder Bereich gelöscht wird.

Mit jeder neuen Tabelle wird eine einheitliche Regel teurer.

## Entscheidung

### Vorgänge

Es gibt keine allgemeine `deleted`-Spalte. Jedes Objekt bekommt nur die Vorgänge, die es fachlich braucht:

| Vorgang | Bedeutung | Umkehrbar |
| --- | --- | --- |
| Deaktivieren | Zugang oder Nutzung sperren | ja |
| Archivieren | Abgeschlossenes aus dem Alltag nehmen | ja |
| Papierkorb | Gelöscht, mit Frist wiederherstellbar | ja, 30 Tage |
| Anonymisieren | Personenbezug entfernen, Datensatz bleibt | nein |
| Endgültig löschen | Datensatz entfernen | nein |

### Regel je Objekt

| Objekt | Normaler Weg | Endgültig |
| --- | --- | --- |
| Konto | deaktivieren; die Person verliert dabei ihre Ämter | anonymisieren |
| Mitgliedschaft | beenden; Ämter in diesem Verein werden frei | mit dem Mandanten löschen |
| Mandant | sperren, 30 Tage Export | alle Daten samt Protokoll löschen |
| Bereich | deaktivieren | mit dem Mandanten löschen |
| Amt | löschen, solange nichts darauf verweist; sonst stilllegen | mit dem Mandanten löschen |
| Aufgabe, Kommentar, Datei | erledigen oder archivieren; Löschen führt in den Papierkorb | nach 30 Tagen automatisch |
| Session, Fehlversuch | läuft ab | sofort nach Ablauf |

### Konto anonymisieren

Die Zeile in `users` bleibt, Anmeldename, Name und Passwort werden durch Platzhalter ersetzt („Gelöschtes Konto“). Alle Verweise, auch die aus dem Protokoll, bleiben gültig. Voraussetzung ist, dass das Konto deaktiviert ist und keine Mitgliedschaft mehr hat.

### Protokoll

- Neue Einträge enthalten für Personen **nur die ID**, keinen Namen und keinen Anmeldenamen, weder in `actor_name` noch in `summary` oder `details`. Die Anzeige löst die ID auf. Damit ersetzt dieser ADR die entsprechende Festlegung in ADR-0012.
- Freitexte aus Fachobjekten (Kommentare, Beschreibungen) gehören nicht ins Protokoll, nur die Tatsache der Änderung.
- Einzelne Einträge bleiben unveränderlich und unlöschbar. Einzige Ausnahme: Mit einem Mandanten wird sein gesamtes Protokoll gelöscht. Das kann nur ein Betreiberwerkzeug mit eigener Datenbankrolle, nicht die Anwendung.
- Auf Plattformebene bleibt danach ein Nachweis ohne Inhalte: Mandanten-ID, Zeitpunkt, ausführendes Betreiberkonto.
- Bestehende Einträge werden nicht umgeschrieben. Sie enthalten nur Testdaten; vor dem Betrieb mit echten Daten wird die Datenbank neu angelegt.

### Papierkorb

- Spalten `deleted_at` und `deleted_by`; die Frist ergibt sich aus `deleted_at`.
- Listen, Suche, Zähler, Exporte und Hintergrundjobs schließen Gelöschtes aus. Kindobjekte sind über ihr Elternobjekt ausgeblendet und werden nicht einzeln markiert; vorher einzeln Gelöschtes bleibt beim Wiederherstellen gelöscht.
- Eindeutige Namen gelten nur unter nicht gelöschten Objekten. Ist der Name beim Wiederherstellen vergeben, antwortet die API mit 409.
- Wiederherstellen und endgültiges Löschen sperren dieselbe Zeile; genau eines gewinnt.

## Umsetzung

Umgesetzt sind das Deaktivieren von Konten samt Freigabe der Ämter und das Protokoll ohne Namen. Papierkorb, Anonymisieren und das Löschen eines Mandanten entstehen mit den Funktionen, die sie brauchen.

## Konsequenzen

- Löschzusagen gegenüber Personen und Vereinen sind einlösbar, ohne einzelne Protokolleinträge zu ändern.
- Im Protokoll steht der heutige Name einer Person, nicht der zum Zeitpunkt der Handlung. Nach dem Anonymisieren ist nicht mehr nachvollziehbar, wer gehandelt hat, nur dass es dieselbe Person war.
- Auch eine ID bleibt ein Bezug zur Person, solange das Konto nicht anonymisiert ist.
- Sicherungen enthalten Gelöschtes bis zu ihrem Ablauf. Eine Löschzusage muss diese Frist nennen ([deployment.md](../deployment.md#offen-sicherung-und-wiederherstellung)).
- Fristen und mögliche Aufbewahrungspflichten sind vor echten Daten rechtlich zu prüfen.

## Verworfene Alternativen

- **Namen im Protokoll behalten** – aussagekräftiger Nachweis, aber keine Löschung einer Person möglich.
- **Namen im Protokoll nachträglich schwärzen** – die Anwendung bräuchte Schreibrechte auf alte Einträge; damit fällt die Unveränderlichkeit.
- **Konto physisch löschen, Verweise auf `NULL` setzen** – ändert ebenfalls alte Einträge und verliert, welche Handlungen zusammengehören.
- **`deleted_at` in jeder Tabelle** – jede Abfrage braucht den Filter, auch wo niemand etwas wiederherstellen will.
