# 0014: Modularer Monolith mit Kern und zuschaltbaren Modulen

- **Status:** angenommen; Regeln werden geprüft, Module und ihre Freischaltung folgen mit dem ersten Modul
- **Datum:** 2026-12-21

## Kontext

Der Pilot hat einen großen Kern (Aufgaben, Vorgänge, Kalender, Eingang, Ablage, Automatisierungen …) und zuschaltbare Module (Vorstandsarbeit, Ehrenamt & Gemeinschaft, Öffentlichkeitsarbeit, Newsletter & Jahrbuch, Platzbuchung). Die neue App soll in zwei Richtungen wachsen: mehr Vereine ([ADR-0013](0013-mandantenfaehigkeit.md)) und mehr Module, die jeder Verein einzeln nutzt. Das Hinzufügen eines Moduls darf bestehende Module nicht umbauen.

## Entscheidung

Ein Backend, ein Frontend, eine Datenbank. Die fachliche Trennung erfolgt über Pakete und Datenbankschemas, nicht über eigene Dienste.

**Drei Ebenen im Backend:**

| Ebene | Ort | Inhalt |
| --- | --- | --- |
| Technik | `internal/platform/` | Konfiguration, Datenbank, HTTP-Rahmen |
| Kern | `internal/<fachgebiet>/` | Immer vorhanden: Mandanten, Konten, Anmeldung, Mitgliedschaften, Berechtigungen, Bereiche und Ämter, Protokoll, Modulfreischaltung |
| Module | `internal/modules/<modul>/` | Zuschaltbar je Mandant |

Der Ordner `internal/modules/` entsteht mit dem ersten Modul.

**Regeln für Module:**

- Ein Modul hat ein eigenes PostgreSQL-Schema (`tasks`, `booking` …). Der Kern bleibt im Schema `public`: Ein Umzug brächte keine zusätzliche Trennung, würde aber die vorherige Version während eines Deployments brechen.
- Ein Modul darf den Kern importieren, der Kern kein Modul. Module importieren einander nicht.
- Ein Modul liest und schreibt nur seine eigenen Tabellen. Auf Kernobjekte verweist es per Fremdschlüssel; ändern darf es sie nur über die Services des Kerns.
- Module tauschen sich über Ereignisse im selben Prozess aus. Der Empfänger prüft, ob er für den Mandanten eingeschaltet ist.
- Jedes Modul meldet sich mit einem Steckbrief an: Schlüssel, Name, Navigationseinträge, Berechtigungen.
- Welche Module ein Mandant nutzt, steht in einer Tabelle (`tenant_modules`). Einschalten ist eine Einstellung, keine Migration. Schnittstellen eines ausgeschalteten Moduls antworten mit 404. Die Daten bleiben beim Ausschalten erhalten.
- Migrationen bleiben eine gemeinsame, nummerierte Folge für alle Schemas. Alle Mandanten nutzen dieselbe Softwareversion.

**Frontend:** Kernseiten bleiben in `src/features/`. Module kommen nach `src/modules/<modul>/` und tragen ihre Routen und Navigationseinträge bei. Die Navigation zeigt nur eingeschaltete Module.

Welche Fachbereiche Kern und welche Modul sind, wird je Fachbereich beim Portieren festgelegt ([offene-fragen.md](../offene-fragen.md)).

## Konsequenzen

- Ein neues Modul besteht aus Schema, Paket, Abschnitt in der OpenAPI-Spezifikation und Frontend-Ordner. Bestehende Module bleiben unberührt.
- Import- und Tabellenregeln prüft `make check` automatisch: ein Go-Test (`internal/architecture`) und ESLint.
- Queries eines Moduls qualifizieren ihre Tabellen mit dem Schema.
- Ereignisse im Prozess gehen bei einem Absturz verloren. Was zuverlässig ankommen muss, schreibt der Sender in derselben Transaktion in eine Auftragstabelle. Die wird eingeführt, wenn der erste Fall auftritt.
- Ein gemeinsames Deployment bedeutet: Ein Fehler in einem Modul kann alle treffen. Dafür gibt es eine Version, eine Pipeline und Transaktionen über Modulgrenzen.

## Verworfene Alternativen

- **Microservices je Modul** – unabhängige Deployments, aber verteilte Transaktionen, mehr Infrastruktur und Betriebsaufwand; für Teamgröße und Last nicht gerechtfertigt.
- **Module nur als Ordner ohne Regeln** – wächst erfahrungsgemäß zusammen; einzelne Module lassen sich dann nicht mehr getrennt ändern oder abschalten.
- **Eigene Migrationsfolge je Modul** (wie im Pilot) – unabhängiger, aber die Reihenfolge zwischen Kern und Modulen wird unklar, und golang-migrate und sqlc arbeiten mit einer Folge am einfachsten.
