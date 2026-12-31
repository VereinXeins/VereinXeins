# 0020: Privater Raum als Mandant mit einem Mitglied

- **Status:** umgesetzt, Zustimmung des Teams steht noch aus
- **Datum:** 2026-12-30

## Kontext

Neben Vereinsaufgaben sollen Ehrenamtliche auch private Aufgaben führen, die sonst niemand sieht. Später sollen dort auch Prozesse laufen. Mandanten sind heute Vereine und Bezirke ([ADR-0013](0013-mandantenfaehigkeit.md)); jede fachliche Zeile gehört zu genau einem.

## Entscheidung

**Der private Raum ist ein Mandant der Art `private` mit genau einem Mitglied, dem Eigentümer.** Er entsteht beim ersten privaten Speichern, höchstens einer je Konto, und hat nur die App-Funktion „Aufgaben“.

**Er zählt nicht als Mitgliedschaft in einem Verein.** Im Code steht er getrennt neben den Mitgliedschaften und muss ausdrücklich angesprochen werden. Er erscheint nicht in Betreiberverwaltung, Vereinswechsel oder Zählungen und berechtigt allein nicht zur Anmeldung.

**Das Zurücksetzen von Passwörtern bleibt unverändert.** Ein privater Raum macht ein Konto nicht zu einem mit mehreren Vereinen. Wer ein Passwort zurücksetzen darf, könnte sich damit anmelden und Privates lesen. Das ist bewusst hingenommen, und die Seite „Privat“ sagt es.

## Verworfene Alternativen

- **Eigene Art „private Aufgabe“ ohne Mandant:** bräuchte Zugriffsregeln, Labels und später Prozesse ein zweites Mal.
- **Private Aufgaben im Verein ausblenden:** Ein vergessener Filter macht Privates für andere sichtbar.
- **Passwort bei privatem Raum nur durch Betreiber oder nur durch die Person selbst zurücksetzen:** schützt besser, kostet aber Betreibern Zeit oder braucht erst eine eigene Funktion „Passwort vergessen“.

## Folgen

- Row-Level Security trennt Privates ohne neue Regeln.
- Jede Abfrage, die Mandanten oder Mitgliedschaften direkt liest, muss private Räume bewusst ein- oder ausschließen. Integrationstests sichern das ab.
- Privates ist vor anderen Konten geschützt, nicht vor Vereins-Admins mit Zugriff auf das Passwort, Betreibern oder wer den Server verwaltet.
- [ADR-0016](0016-lebenszyklus-und-loeschung.md) verlangt vor dem Anonymisieren null Mitgliedschaften: Der private Raum samt Protokoll muss vorher gelöscht werden.
- Nach dem ersten privaten Raum lässt sich die Version davor nicht mehr sauber einspielen, weil sie ihn als Verein anzeigt.

Umfang und Verhalten: [Entwurf Aufgaben-Board](../superpowers/specs/2026-12-30-task-board-design.md).
