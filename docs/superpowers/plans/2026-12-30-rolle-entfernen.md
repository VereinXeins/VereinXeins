# Umsetzungsplan: Rolle Zuarbeit und alte Spalten entfernen (Schritt 5 aus ADR-0019)

> **Für Agents:** Umsetzen mit superpowers:executing-plans. Tests zuerst. Jede Version einzeln mergen und live gehen lassen, bevor die nächste beginnt.

**Ziel:** Ein Konto ist in einem Verein Admin oder nicht; alles andere bestimmen die Ressorts. `memberships.role` und `memberships.departments` verschwinden.

**Vorgabe:** [ADR-0019](../../adr/0019-rechte-je-ressort.md), „Admin bleibt ein fester Schalter am Konto“, „Oberfläche“ dritter Punkt, „Umsetzung“ Punkt 5.

## Warum drei Versionen

Merges gehen automatisch live, und während eines Deployments läuft kurz noch die vorherige Version gegen das neue Schema. Eine Spalte darf deshalb erst fallen, wenn auch die vorherige Version sie weder liest noch schreibt.

| Version | Schema | Code |
| --- | --- | --- |
| A | `memberships.admin` kommt dazu und wird aus `role` gefüllt | liest `admin`, schreibt `admin` und `role`, schreibt `memberships.departments` weiter mit. Der Abgleich beim Start (`departments.Reconcile`) entfällt. API: `admin` neben `role`; Anfragen dürfen noch `role` schicken. Oberfläche: Schalter „Admin“ |
| B | `role` bekommt den Standardwert `contributor` (das schaltet `users.AdoptRoles` von A ab) | schreibt `role` und `memberships.departments` nicht mehr. API ohne `role` |
| C | `memberships.role` und `memberships.departments` fallen, ebenso `tenants.permissions_seeded` | keine Änderung außer generiertem Code |

## Entscheidungen

Eigene Festlegungen, noch zu bestätigen:

| Thema | Festlegung |
| --- | --- |
| Vorherige Version neben A | Scheitert das Deployment von A, läuft die vorherige Version auf dem neuen Schema weiter und schreibt nur `role`. A übernimmt deshalb bei jedem Start `admin` aus `role` (`users.AdoptRoles`); das stimmt immer, weil A selbst beide Spalten gleich schreibt. Sobald `role` einen Standardwert hat, also ab der Migration von B, übernimmt A nichts mehr: Sonst holte ein Rückfall von B auf A veraltete Rollen zurück. |
| Abgleich beim Start | Entfällt ganz, auch für Vereine ohne Ressorts oder Rechte: Die vorherige Version legt Vereine schon vollständig an. |
| Anfragen in A | `admin` gewinnt vor `role`. Fehlt beim Ändern beides, 400; beim Anlegen ist das Konto dann kein Admin. |
| Protokoll | Einträge zu Konten nennen `admin: true/false` statt `role`. Alte Einträge bleiben, wie sie sind. |
| Anzeige | Statt einer Rolle steht „Verein · Admin“ bzw. nur „Verein“ in Übersicht und Vereinswechsel. Unter „Konten“ heißt die Spalte „Admin“. Im Profil steht bei Admins ein Hinweis, sonst nichts. |
| Demokonten | Heißen weiter „Zoe Zuarbeit“ und `zuarbeit@example.org`; das sind Namen, keine Rolle. |

## Aufgaben

### Version A

- [x] Tests: `TestAdminIsAFlagOfTheAccount`, `TestInterfaceOfThePreviousReleaseStillSendsARole`, `TestMigrationTakesAdminsFromTheRole`; Oberfläche: Schalter „Admin“ sendet `admin` und kein `role`
- [x] Migration `000030`, Queries, `access.Principal.Admin`, Konten-Service und -Handler, Spezifikation
- [x] `departments.Reconcile` samt Queries und Tests entfernen; `users.AdoptRoles` beim Start
- [x] Oberfläche auf `admin` umstellen
- [x] Doku

### Version B

- [ ] Migration: `role` mit Standardwert
- [ ] `users.AdoptRoles` entfernen
- [ ] Alle Queries auf `memberships` und `tenants` mit ausdrücklichen Spalten statt `*`, `sqlc.embed` und `RETURNING *`, damit B die Spalten nicht mehr nennt, die C löscht; `MarkPermissionsSeeded` entfernen
- [ ] `role` aus Queries, Spezifikation, Handlern und Tests entfernen; `memberships.departments` nicht mehr schreiben (`NameDepartmentForPreviousRelease`, `Assign`)
- [ ] Doku

### Version C

- [ ] Migration: Spalten löschen; `make gen`
- [ ] Doku: ER-Diagramm, ADR „umgesetzt“
