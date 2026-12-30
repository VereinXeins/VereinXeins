# Umsetzungsplan: Schritt „Ressorts & Rechte“ in der Ersteinrichtung (Schritt 4 aus ADR-0019)

> **Für Agents:** Umsetzen mit superpowers:executing-plans, Aufgabe für Aufgabe. Tests zuerst.

**Ziel:** Die Ersteinrichtung eines Vereins zeigt, was die Ressorts nach unserem Standard dürfen, und lässt das anpassen oder überspringen.

**Architektur:** Ein fünfter Schritt `permissions` neben `areas`, `people`, `members`, `channels`. Wie bei den anderen folgt „erledigt“ aus den Daten. Die Rechte ändert derselbe Editor wie auf der Seite eines Ressorts, hier in einem Dialog.

**Vorgabe:** [ADR-0019](../../adr/0019-rechte-je-ressort.md), „Oberfläche“ zweiter Punkt und „Umsetzung“ Punkt 4.

## Entscheidungen

Eigene Festlegungen, noch zu bestätigen:

| Thema | Festlegung |
| --- | --- |
| Erledigt | Der Schritt gilt als erledigt, sobald mindestens ein Standardressort vom Standard abweicht. Wem der Standard passt, bestätigt ihn mit „Standard übernehmen“; das wird wie ein übersprungener Schritt gespeichert (`permissions` in `skippedSteps`), zählt bei diesem Schritt aber als erledigt, weil der Standard eine Entscheidung ist und nichts nachzuholen bleibt. Ein eigener Merker ist dafür nicht nötig. |
| Reihenfolge | Letzter Schritt vor „Fertig“, nach „Kanäle“: Erst kommt, was ein Verein zum Start braucht; Rechte anzupassen ist eine Feineinstellung, für die der Standard meist genügt. |
| Inhalt | Liste aller Ressorts des Vereins mit „Entspricht unserem Standard“, „Angepasst“ oder, bei eigenen, der Zahl der Rechte. „Rechte ändern“ öffnet den Editor im Dialog. Eigene Ressorts legt man weiter unter „Ressorts & Rechte“ an; der Schritt verlinkt dorthin. |
| API | `GET …/department-permissions`, nur Admins: je Ressort des Vereins die Rechte (ohne die ausgeschalteter Module), damit Übersicht und Schritt nicht jedes Ressort einzeln laden. |
| Bestehende Vereine | Ist die Ersteinrichtung abgeschlossen, ändert sich nichts. Ist sie offen, kommt der Schritt als offen dazu. |
| Migration | `000029` erweitert nur die Prüfung von `tenants.setup_skipped_steps` um `permissions`. Die vorherige Version schreibt den Wert nicht. Liefe sie nach einem Rückfall wieder, nachdem ein Verein den Schritt bestätigt hat, lehnte sie dessen nächstes Speichern der Ersteinrichtung ab, weil ihre Oberfläche die ganze Liste zurückschickt; das Deployment rollt aber zurück, bevor die neue Version Anfragen bedient. |

## Aufgaben

### Task 1: API und Migration

- [x] Tests: `TestSetupStepForPermissionsCanBeSkipped`, `TestAdminsReadThePermissionsOfAllDepartments` (Reihenfolge, leere Ressorts, Zuarbeit 403, fremder Verein, ausgeschaltetes Modul)
- [x] Migration, Spezifikation (`SetupStep`, `listDepartmentPermissions`), `make gen`, Service, Handler
- [x] Commit `feat: add the setup step for permissions to the api`

### Task 2: Schritt in der Oberfläche

- [x] Tests: Schritt steht vor „Fertig“, zeigt Standard und Abweichung, öffnet den Editor, lässt sich überspringen; Editor auf der Seite des Ressorts verhält sich wie bisher
- [x] `PermissionsEditor` aus `DepartmentPage` lösen, `PermissionsStep`, `useSetupSteps`, `stepSearch`, `ClubSetupPage`
- [x] Commit `feat: show departments and permissions in the club setup`

### Task 3: Doku

- [x] `berechtigungen.md`, `architektur.md`, ADR („Punkte 1 bis 4“), `make check`
- [x] Commit `docs: describe the setup step for permissions`
