# Umsetzungsplan: Rolle Zuarbeit und alte Spalten entfernen (Schritt 5 aus ADR-0019)

> **Für Agents:** Umsetzen mit superpowers:executing-plans. Tests zuerst. Jede Version einzeln mergen und live gehen lassen, bevor die nächste beginnt.

**Ziel:** Ein Konto ist in einem Verein Admin oder nicht; alles andere bestimmen die Ressorts. `memberships.role` und `memberships.departments` verschwinden.

**Vorgabe:** [ADR-0019](../../adr/0019-rechte-je-ressort.md), „Admin bleibt ein fester Schalter am Konto“, „Oberfläche“ dritter Punkt, „Umsetzung“ Punkt 5.

## Warum drei Versionen

Merges gehen automatisch live, und während eines Deployments läuft kurz noch die vorherige Version gegen das neue Schema. Eine Spalte darf deshalb erst fallen, wenn auch die vorherige Version sie weder liest noch schreibt.

| Version | Schema | Code |
| --- | --- | --- |
| A | `memberships.admin` kommt dazu und wird aus `role` gefüllt | liest `admin`, schreibt `admin` und `role`, schreibt `memberships.departments` weiter mit. Der Abgleich beim Start (`departments.Reconcile`) entfällt. API: `admin` neben `role`; Anfragen dürfen noch `role` schicken. Oberfläche: Schalter „Admin“ |
| B | `role` bekommt den Standardwert `contributor`; die Migration gleicht `admin` ein letztes Mal an `role` an | schreibt `role` und `memberships.departments` nicht mehr. API ohne `role` |
| C | `memberships.role` und `memberships.departments` fallen, ebenso `tenants.permissions_seeded` | keine Änderung außer generiertem Code |

## Entscheidungen

Eigene Festlegungen, noch zu bestätigen:

| Thema | Festlegung |
| --- | --- |
| Fenster beim Deployment von A | Ändert die vorherige Version zwischen Migration und Umschalten die Rolle eines Kontos, steht das nur in `role`. A gleicht nicht beim Start ab, weil derselbe Abgleich nach einem Rückfall von B auf A veraltete Werte aus `role` zurückholen würde. Die Migration von B gleicht einmal an, solange A noch beide Spalten gleich schreibt. Bis dahin ordnet ein Admin das Konto unter „Konten“ neu zu. |
| Abgleich beim Start | Entfällt ganz, auch für Vereine ohne Ressorts oder Rechte: Die vorherige Version legt Vereine schon vollständig an. |
| Anfragen in A | `admin` gewinnt vor `role`. Fehlt beim Ändern beides, 400; beim Anlegen ist das Konto dann kein Admin. |
| Protokoll | Einträge zu Konten nennen `admin: true/false` statt `role`. Alte Einträge bleiben, wie sie sind. |
| Anzeige | Statt einer Rolle steht „Verein · Admin“ bzw. nur „Verein“ in Übersicht und Vereinswechsel. Unter „Konten“ heißt die Spalte „Admin“. Im Profil steht bei Admins ein Hinweis, sonst nichts. |
| Demokonten | Heißen weiter „Zoe Zuarbeit“ und `zuarbeit@example.org`; das sind Namen, keine Rolle. |

## Aufgaben

### Version A

- [x] Tests: `TestAdminIsAFlagOfTheAccount`, `TestInterfaceOfThePreviousReleaseStillSendsARole`, `TestMigrationTakesAdminsFromTheRole`; Oberfläche: Schalter „Admin“ sendet `admin` und kein `role`
- [x] Migration `000030`, Queries, `access.Principal.Admin`, Konten-Service und -Handler, Spezifikation
- [x] `departments.Reconcile` samt Queries und Tests entfernen
- [x] Oberfläche auf `admin` umstellen
- [x] Doku

### Version B

- [ ] Migration: `role` mit Standardwert, einmaliger Angleich
- [ ] `role` aus Queries, Spezifikation, Handlern und Tests entfernen; `memberships.departments` nicht mehr schreiben (`NameDepartmentForPreviousRelease`, `Assign`)
- [ ] Doku

### Version C

- [ ] Migration: Spalten löschen; `make gen`
- [ ] Doku: ER-Diagramm, ADR „umgesetzt“
