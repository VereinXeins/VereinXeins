# 0014: Modularer Monolith mit Kern und zuschaltbaren App-Funktionen

- **Status:** angenommen; umgesetzt mit den App-Funktionen `surveys` und `tasks`, Ereignisse folgen bei Bedarf
- **Datum:** 2026-12-21

## Kontext

Der Pilot hat einen großen Kern (Aufgaben, Vorgänge, Kalender, Eingang, Ablage, Automatisierungen …) und zuschaltbare App-Funktionen (Vorstandsarbeit, Ehrenamt & Gemeinschaft, Öffentlichkeitsarbeit, Newsletter & Jahrbuch, Platzbuchung). Die neue App soll in zwei Richtungen wachsen: mehr Vereine ([ADR-0013](0013-mandantenfaehigkeit.md)) und mehr App-Funktionen, die jeder Verein einzeln nutzt. Das Hinzufügen einer App-Funktion darf bestehende App-Funktionen nicht umbauen.

## Entscheidung

Ein Backend, ein Frontend, eine Datenbank. Die fachliche Trennung erfolgt über Pakete und Datenbankschemas, nicht über eigene Dienste.

**Drei Ebenen im Backend:**

| Ebene | Ort | Inhalt |
| --- | --- | --- |
| Technik | `internal/platform/` | Konfiguration, Datenbank, HTTP-Rahmen |
| Kern | `internal/<fachgebiet>/` | Immer vorhanden: Mandanten, Konten, Anmeldung, Mitgliedschaften, Berechtigungen, Bereiche und Ämter, Protokoll, Freischaltung der App-Funktionen |
| App-Funktionen | `internal/appfunctions/<funktion>/` | Zuschaltbar je Mandant |

Der Ordner `internal/appfunctions/` entsteht mit der ersten App-Funktion.

**Regeln für App-Funktionen:**

- Eine App-Funktion hat ein eigenes PostgreSQL-Schema (`tasks`, `booking` …). Der Kern bleibt im Schema `public`: Ein Umzug brächte keine zusätzliche Trennung, würde aber die vorherige Version während eines Deployments brechen.
- Eine App-Funktion darf den Kern importieren, der Kern keine App-Funktion. App-Funktionen importieren einander nicht.
- Eine App-Funktion liest und schreibt nur ihre eigenen Tabellen. Auf Kernobjekte verweist sie per Fremdschlüssel; ändern darf sie diese nur über die Services des Kerns.
- App-Funktionen tauschen sich über Ereignisse im selben Prozess aus. Die empfangende prüft, ob sie für den Mandanten eingeschaltet ist.
- Jede App-Funktion meldet sich mit einem Steckbrief an: Schlüssel, Name, Navigationseinträge, Berechtigungen.
- Welche App-Funktionen ein Mandant nutzt, steht in einer Tabelle (`tenant_app_functions`). Einschalten ist eine Einstellung, keine Migration. Schnittstellen einer ausgeschalteten App-Funktion antworten mit 404. Die Daten bleiben beim Ausschalten erhalten.
- Migrationen bleiben eine gemeinsame, nummerierte Folge für alle Schemas. Alle Mandanten nutzen dieselbe Softwareversion.

**Frontend:** Kernseiten bleiben in `src/features/`. App-Funktionen kommen nach `src/appfunctions/<funktion>/` und tragen ihre Routen und Navigationseinträge bei. Die Navigation zeigt nur eingeschaltete App-Funktionen.

Welche Fachbereiche Kern und welche App-Funktion sind, wird je Fachbereich beim Portieren festgelegt ([offene-fragen.md](../offene-fragen.md)).

## Konsequenzen

- Eine neue App-Funktion besteht aus Schema, Paket, Abschnitt in der OpenAPI-Spezifikation und Frontend-Ordner. Bestehende App-Funktionen bleiben unberührt.
- Import- und Tabellenregeln prüft `make check` automatisch: ein Go-Test (`internal/architecture`) und ESLint.
- Queries einer App-Funktion qualifizieren ihre Tabellen mit dem Schema.
- Ereignisse im Prozess gehen bei einem Absturz verloren. Was zuverlässig ankommen muss, schreibt der Sender in derselben Transaktion in eine Auftragstabelle. Die wird eingeführt, wenn der erste Fall auftritt.
- Ein gemeinsames Deployment bedeutet: Ein Fehler in einer App-Funktion kann alle treffen. Dafür gibt es eine Version, eine Pipeline und Transaktionen über die Grenzen der App-Funktionen.

## Verworfene Alternativen

- **Microservices je App-Funktion** – unabhängige Deployments, aber verteilte Transaktionen, mehr Infrastruktur und Betriebsaufwand; für Teamgröße und Last nicht gerechtfertigt.
- **App-Funktionen nur als Ordner ohne Regeln** – wächst erfahrungsgemäß zusammen; einzelne App-Funktionen lassen sich dann nicht mehr getrennt ändern oder abschalten.
- **Eigene Migrationsfolge je App-Funktion** (wie im Pilot) – unabhängiger, aber die Reihenfolge zwischen Kern und App-Funktionen wird unklar, und golang-migrate und sqlc arbeiten mit einer Folge am einfachsten.
