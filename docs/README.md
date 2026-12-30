# Dokumentation

Einstieg für Menschen und Agents. Regeln für die Arbeit im Repository stehen in [AGENTS.md](../AGENTS.md).

| Dokument | Inhalt |
| --- | --- |
| [architektur.md](architektur.md) | Systemüberblick, Diagramme (Produktion, Frontend und Backend, Schichten, Datenmodell), neues Fachpaket anlegen |
| [gestaltung.md](gestaltung.md) | Verbindliche Farben, Logos, Hell/Dunkel |
| [berechtigungen.md](berechtigungen.md) | Rechte, Ressorts, Admins, Berechtigungsmatrix, Schutzregeln |
| [../backend/api/openapi.yaml](../backend/api/openapi.yaml) | API-Vertrag |
| [lokale-entwicklung.md](lokale-entwicklung.md) | Starten, erste Anmeldung, Befehle, Codegenerierung, Tests, Fehlersuche |
| [deployment.md](deployment.md) | Pipeline, Einrichtung von VM und GitHub, Domain wechseln, Sicherung |
| [fachlicher-umfang.md](fachlicher-umfang.md) | Fachbereiche und Grundsätze aus dem Pilot |
| [offene-fragen.md](offene-fragen.md) | Fragen, die mit Devs und PMs zu klären sind, und bereits getroffene Entscheidungen |
| [superpowers/plans/](superpowers/plans/2026-12-29-ressorts-als-daten.md) | Umsetzungspläne für beschlossene, noch nicht fertige Prozesse, mit ihren Vorgaben in `specs/` |
| [adr/](adr/README.md) | Architecture Decision Records: warum etwas so ist, wie es ist |

## Wann welches Dokument

- **Wie funktioniert X?** → in die passende Doku hier oder in `architektur.md`. Code-Kommentare nur für das *Warum* an einer nicht offensichtlichen Stelle.
- **Warum haben wir uns für X entschieden?** → neuer ADR.
- **Doku widerspricht dem Code?** → Der Code gilt. Doku im selben PR korrigieren.

Dokumente beschreiben den aktuellen Stand. Veraltetes wird gelöscht oder überschrieben, nicht mit „UPDATE:“ ergänzt – die Historie liegt in Git.
