# Aufgaben-Board für Verein und Privat: Entwurf

> **Status: vom Auftraggeber freigegeben am 30.12.2026.** Eigener Entwurf des Teams, keine Vorgabe aus der Prozess-Schablone. Umsetzung: [Plan](../plans/2026-12-30-task-board.md). Die technische Grundsatzentscheidung steht in [ADR-0020](../../adr/0020-privater-raum.md).
>
> **(E)** = vom Auftraggeber entschieden. **(A)** = Annahme aus dem Entwurf, mit freigegeben.

## Warum

Ehrenamtliche suchen ihre Aufgaben heute auf vielen Boards zusammen. Die App soll an **einer** Stelle zeigen, was als Nächstes zu tun ist. Dafür bekommt sie ein Board wie bei Trello, aber nur eines je Verein: Statt zehn Boards gibt es Labels und Filter.

Gemessen wird an vier Punkten:

1. Ohne Erklärung nutzbar, auch am Handy.
2. Spürbar weniger Zeit als heute.
3. Nichts geht verloren: Zuständige und Frist sind sichtbar, Lücken fallen auf.
4. Eine zweite Person übernimmt ohne Rückfragen.

## Umfang

**Dabei (E):** Board im Verein, Zuständigkeit über Ämter, Teilschritte mit eigener Person oder eigenem Amt und Frist, Labels, die Seiten „Meine Vereinsaufgaben“ und „Privat“, die Liste „Jetzt dran“ auf der Startseite. Verein und Privat kommen zusammen.

**Nicht dabei (E), jeweils eigener Branch:** wiederkehrende Aufgaben, Benachrichtigung per E-Mail, Import aus Asana oder Trello, private Prozesse.

**Darf nicht passieren:**

- Ein anderes Konto sieht private Aufgaben, Labels oder auch nur deren Anzahl. Bewusst hingenommen ist der Weg über ein zurückgesetztes Passwort (siehe „Regeln für den privaten Raum“).
- Nutzer bauen eigene Boards oder Spalten.
- Es gibt zwei Aufgabenbereiche nebeneinander.
- Eine Aufgabe ohne Zuständige verschwindet unbemerkt.

## Was sich in der App ändert

### Navigation

Das Board **ersetzt den bisherigen Bereich „Aufgaben“ unter „Verein“ (E)**.

```text
Start
Meine Vereinsaufgaben        neu, über alle Vereine und den Bezirk
Privat  🔒                   neu

[Verein wechseln]
Übersicht
VEREIN
  Aufgaben                   neu: das Board
  Prozesse
  Mitglieder & Ämter
  Umfragen
```

- Die Unterpunkte „Meine Aufgaben“ und „Alle Aufgaben“ entfallen. „Aufgaben“ führt direkt zum Board (A).
- `/vereine/{id}/aufgaben` zeigt das Board, `/vereine/{id}/aufgaben/alle` leitet mit seinen Filtern dorthin um. Links auf einzelne Aufgaben bleiben gültig.
- Vorhandene Aufgaben bleiben erhalten und erscheinen im Board.
- „Meine Vereinsaufgaben“ sieht, wer in mindestens einem Verein Aufgaben oder Prozesse sehen darf. „Privat“ sieht jedes Konto, das sich anmelden kann.

### Board im Verein

```text
Aufgaben                                      [+ Aufgabe]
[Board | Liste]  [Nur meine]  Bereich▾ Zuständig▾ Label▾ Frist▾

Idee        Offen           In Arbeit      Wartet auf     Erledigt
----------  --------------  -------------  -------------  ----------
Sommerfest  Halle buchen    Trikots        Zuschuss       Plakat
            Jugendleitung   Kim Beispiel   wartet auf:
            Fr 15.01.       2/5 Schritte   Gemeinde
            #Heimspiel      Mi 13.01. !    #Finanzen
+ Aufgabe   + Aufgabe       + Aufgabe
```

- **Spalten sind der Status (E):** Idee, Offen, In Arbeit, Wartet auf, Erledigt. Eine Karte zu ziehen ändert den Status. Es kommen keine Spalten dazu und keine fallen weg.
- **Spalten umbenennen (E, 30.12.2026):** Ein Klick auf den Namen genügt. Der neue Name gilt für alle im Verein und steht überall, wo der Verein seinen Status nennt: Spalte, Reiter, Menü, Liste, Filter und Karte. Die Bedeutung bleibt: Die letzte Spalte schließt Aufgaben ab, „Wartet auf“ fragt nach. Umbenennen darf, wer Labels pflegt; in „Privat“ man selbst. „Meine Vereinsaufgaben“ und die Startseite behalten die Standardnamen, weil dort mehrere Vereine zusammenkommen (A).
- **Karte:** Titel, zuständiges Amt oder Person, Frist, Priorität, Labels, Fortschritt der Teilschritte. Leeres wird weggelassen, mit einer Ausnahme: „Niemand zuständig“ steht immer da.
- **Spalten verschieben (E, 30.12.2026):** Eine Spalte lässt sich an ihrem Kopf an eine andere Stelle ziehen, wie eine Liste bei Trello. Die Reihenfolge gilt für alle im Verein, auch für Reiter, Menü und Statusfilter. Verschieben darf, wer Spalten umbenennen darf. Für Handy und Tastatur hat der Spaltenkopf ein Menü mit „Umbenennen“, „Nach links“ und „Nach rechts“. „Meine Vereinsaufgaben“ behält die Standardreihenfolge (A).
- **Reihenfolge der Karten frei per Ziehen (E, 30.12.2026):** Karten lassen sich innerhalb einer Spalte und beim Wechsel der Spalte an jede Stelle legen. Die Reihenfolge gilt für alle, die das Board sehen, wie bei Trello. Zu Beginn liegt alles nach Frist und Priorität. Neue Karten kommen ans Ende, über das Menü verschobene an den Anfang der Spalte, damit man sie gleich sieht (A). Im Menü gibt es „Nach oben“ und „Nach unten“ für Handy und Tastatur (A).
- **Nach Frist sortiert bleiben** die Liste, „Jetzt dran“ und „Meine Vereinsaufgaben“: Dort zählt, was als Nächstes dran ist, und die Karten kommen aus mehreren Boards (A).
- **Wartet auf:** fragt wie heute nach, auf wen gewartet wird. Bricht man ab, bleibt die Karte, wo sie war.
- **Erledigt:** zeigt die letzten 30 Tage (A). Älteres findet man in der Liste.
- **Verworfen** ist keine Spalte, sondern steht im Menü der Karte. In der Liste ist es über den Statusfilter zu finden (A).
- **Liste:** die heutige Ansicht „Alle Aufgaben“, mit denselben Filtern (A). Ansicht und Filter stehen in der Adresse.
- **Schnell anlegen:** Unter Idee, Offen und In Arbeit genügt ein Titel. Der Bereich kommt aus dem Filter oder ist der einzige eigene; sonst wird er abgefragt (A).
- **Verschieben darf,** wer die Aufgabe bearbeiten darf. Bei anderen Karten fehlen Ziehen und Menü.

**Am Handy** steht eine Spalte auf dem Bildschirm, die anderen erreicht man über Reiter mit Anzahl. Statt zu ziehen, wählt man im Menü der Karte „Verschieben nach …“. Dasselbe Menü gibt es am Computer und per Tastatur, Ziehen ist nur die Abkürzung. Eine Drag-and-drop-Bibliothek ist nicht nötig (A).

**Karte öffnen (E, 30.12.2026):** Ein Klick öffnet die Karte als Fenster über der Seite, auf der man gerade ist, am Handy bildschirmfüllend. Alles darin ist sofort bearbeitbar, einen Knopf „Bearbeiten“ gibt es nicht.

- Auswahlfelder, Frist, Labels und Häkchen speichern sofort. Der Titel speichert beim Verlassen des Felds oder mit Enter, die Beschreibung über „Speichern“ (A).
- Hat jemand anderes inzwischen ein anderes Feld geändert, wird trotzdem gespeichert. Nur bei demselben Feld fragt die App nach (A).
- Zurück, Escape, das Kreuz und ein Klick daneben schließen das Fenster. Noch nicht gespeicherter Text geht dabei nicht still verloren (A).
- Der Link auf eine Karte lässt sich weitergeben und öffnet die Seite, auf der er kopiert wurde, mit dem Fenster darüber: vom Board aus das Board, von „Start“ oder „Meine Vereinsaufgaben“ aus diese Seite. Alte Links öffnen Board und Fenster und bleiben gültig.
- Wer die Aufgabe nicht bearbeiten darf, sieht dasselbe Fenster ohne Eingabefelder und kann kommentieren.

**Aussehen (E, nachgetragen am 30.12.2026):** sehr nah an Trello, mit den Farben von VereinXeins und seiner allgemeinen Gestaltung. Wer Trello kennt, findet sich sofort zurecht. Das gilt auch für „Meine Vereinsaufgaben“ und „Privat“, die Einzelheiten stehen in [gestaltung.md](../../gestaltung.md).

### Zuständig: Amt oder Person

- Beim Anlegen wählt man ein **Amt** oder eine **Person**. Eine eigene Vertretung trägt man nur bei einer Person ein; beim Amt gilt dessen Vertretung.
- Eine Aufgabe für ein Amt steht beim **Inhaber**, bei der Vertretung mit dem Zusatz „Vertretung“ (E). Beide dürfen sie bearbeiten.
- **Wechselt das Amt, wandern offene Aufgaben mit (E).** Dafür wird der Inhaber beim Lesen ermittelt und nicht in der Aufgabe gespeichert.
- Ist das Amt unbesetzt, steht auf der Karte „Amt unbesetzt“. Der Filter „Niemand zuständig“ findet Aufgaben ohne Amt und Person sowie Aufgaben unbesetzter Ämter ohne Vertretung.
- Zuständig sein kann nur, wer die Aufgabe auch lesen darf: aktiv, Zugang zum Bereich und `tasks.read`, oder `tasks.manage`. Heute wird das Leserecht dabei nicht geprüft. Das Amt verschafft keinen Zugang; fehlt er Inhaber oder Vertretung, steht dort „kein Zugang“ (A).
- „Niemand zuständig“ heißt: Es gibt weder Zuständige noch Vertretung mit Zugang. Die **Übersicht des Vereins** nennt die Anzahl solcher offenen Aufgaben neben den unbesetzten Ämtern und führt zum passenden Filter. So fällt Liegengebliebenes auch nach einem Amtswechsel auf (A).
- Wer eine Aufgabe bearbeiten darf, darf auch die möglichen Zuständigen ihres Bereichs auswählen. Heute braucht das `tasks.create` oder `tasks.manage`.
- Bestandsaufgaben enthalten oft Amt **und** Person, weil das heutige Formular den Inhaber mit einträgt. Dann gilt die Person, und die Aufgabe wandert noch nicht mit. Beim Bearbeiten weist das Formular darauf hin und bietet die Umstellung auf das Amt an. Neu speichern lässt sich in der Oberfläche nur eines von beiden (A).
- Erledigte und verworfene Aufgaben zeigen nur den Namen des Amts, nicht dessen heutigen Inhaber. Sonst würde Vergangenes dem Nachfolger zugeschrieben (A).

### Teilschritte

- Ein Teilschritt kann ein Amt oder eine Person und eine Frist haben (E). Beides ist freiwillig. Ohne eigene Zuständige gilt, wer für die Aufgabe zuständig ist; eine eigene Frist zählt trotzdem, auch im Kalender und bei privaten Aufgaben.
- Wer für einen Schritt zuständig ist, sieht ihn in „Meine Vereinsaufgaben“ und „Jetzt dran“ und **hakt ihn selbst ab (E)**, auch ohne die Aufgabe sonst bearbeiten zu dürfen. Den eigenen Haken darf man auch wieder entfernen. Titel, Zuständige und Frist ändert nur, wer die Aufgabe bearbeiten darf. Wie heute setzt der erste erledigte Schritt eine offene Aufgabe auf „In Arbeit“.
- Zuständige für die Aufgabe sehen den Fortschritt und bleiben für das Ganze verantwortlich (E).
- Schritte haben keine feste Reihenfolge. In persönlichen Listen steht je Aufgabe **ein** Eintrag mit den eigenen offenen Schritten, der nächsten Frist und Haken zum Abhaken, damit viele Schritte die Liste nicht füllen. Wer für die ganze Aufgabe zuständig ist, sieht nur die Aufgabe (A).
- Sind alle Schritte erledigt, schließt sich die Aufgabe nicht selbst; die App bietet es an. Schließt jemand eine Aufgabe mit offenen Schritten, fragt sie nach. Danach stehen die Schritte in keiner persönlichen Liste mehr (A).
- Abgrenzung: Teilschritte sind für einmalige Aufgaben. Was sich wiederholt oder eine feste Reihenfolge braucht, wird ein Prozess.

### Labels

- Im Verein pflegen wenige, alle nutzen sie (E). Das neue Recht `tasks.labels` „Labels pflegen“ hat zu Beginn die Vorstandschaft. Vergeben darf ein Label, wer die Aufgabe bearbeiten darf.
- Pflegen heißt: anlegen, umbenennen, zusammenführen, löschen. Vor dem Zusammenführen und Löschen steht da, wie viele Aufgaben betroffen sind. Das wirkt im ganzen Verein, auch in Bereichen, die man selbst nicht sieht; genannt wird nur die Anzahl (A).
- Namen sind je Verein eindeutig, Groß- und Kleinschreibung zählt nicht. Labels haben keine Farben, weil die App nur Navy, Weiß und Gold verwendet (A).
- Mehrere gewählte Labels grenzen ein: Gezeigt werden Aufgaben, die alle tragen (A).
- Privat legt jeder eigene Labels an, die nur er sieht (E).

### Meine Vereinsaufgaben

Dasselbe Board über alle eigenen Vereine und den Bezirk, mit dem Vereinsnamen auf der Karte und einem Vereinsfilter. Es zeigt Aufgaben, für die man selbst, über ein Amt oder als Vertretung zuständig ist, dazu eigene Teilschritte und fällige Prozessschritte.

Eigene Teilschritte (ein Eintrag je Aufgabe) und Prozessschritte stehen in „Offen“, tragen den Namen ihrer Aufgabe oder ihres Prozesses und lassen sich nicht ziehen. Ein Klick öffnet die Aufgabe oder den Durchgang (A).

Der Labelfilter nennt zu jedem Label den Verein, weil gleiche Namen Verschiedenes bedeuten können (A).

Die Übersicht eines Vereins zeigt weiter die eigenen Aufgaben. „Alle“ führt dort zu dieser Seite, gefiltert auf den Verein.

### Privat

Dasselbe Board nur für einen selbst. Bereich, Amt, Zuständige und Vertretung fehlen, zuständig ist man immer selbst. Auf der Seite steht: „Andere sehen diese Aufgaben nicht. Wer dein Passwort zurücksetzen darf oder den Server verwaltet, könnte aber technisch darauf zugreifen.“ Ein Hilfetext nennt, wer das ist: Admins des Vereins und Betreiber der App.

Eine private Aufgabe lässt sich nicht in den Verein verschieben und umgekehrt (A).

### Startseite: „Jetzt dran“

Die Liste ersetzt „Deine Aufgaben“ und zeigt Verein, Bezirk und Privates gemeinsam (E). Privates trägt ein Schloss.

- **Drin:** eigene Aufgaben in Offen und In Arbeit, eigene Teilschritte, eigene Prozessschritte. Aufgaben in „Wartet auf“ stehen darunter in einer eigenen Gruppe mit „wartet auf …“, damit sie auch ohne Frist nicht verschwinden; ab der Frist rücken sie nach oben (A).
- **Nicht drin:** Ideen (A).
- **Reihenfolge:** Frist, dann Priorität; ohne Frist zuletzt. Überfälliges steht damit oben.
- „Jetzt dran“ und „Privat“ gibt es auch, wenn kein eigener Verein Aufgaben eingeschaltet hat.
- Der Kalender zeigt zusätzlich Fristen eigener Teilschritte und privater Aufgaben, Letztere mit Schloss.

## Ansätze

| Ansatz | Vorteil | Nachteil |
|---|---|---|
| **A: Privater Raum als Mandant mit genau einem Mitglied (gewählt, E)** | Board, Labels und später Prozesse funktionieren ohne zweite Fassung; die Datenbank trennt Privates wie Vereine | Der Raum darf nirgends als Verein auftauchen |
| B: Eigene Art „private Aufgabe“ | Mandanten bleiben unberührt | Alles doppelt, für private Prozesse noch einmal |
| C: Private Aufgaben im Verein ausblenden | Wenig Aufwand | Ein vergessener Filter macht Privates sichtbar. Verworfen |

## Regeln für den privaten Raum

**Grundsatz: Der private Raum steht nicht in der Liste der Mitgliedschaften, sondern getrennt daneben.** Wer ihn braucht, muss ihn ausdrücklich ansprechen. Vergisst jemand das, fehlt Privates, statt irgendwo aufzutauchen.

| Thema | Regel |
|---|---|
| Entstehen | Erst beim ersten privaten Speichern, höchstens einer je Konto, auch bei zwei gleichzeitigen Anfragen |
| Zugriff | Nur das Konto, dem er gehört. Für alle anderen, auch Betreiber, antwortet die API wie bei einer unbekannten Adresse oder einem fremden Verein |
| Inhalt | Nur die App-Funktion „Aufgaben“. Alle übrigen Vereinsendpunkte (Mitglieder, Ressorts, Ämter, Prozesse, Umfragen, Postfach, Kanäle, Ersteinrichtung, Protokoll) weisen den Raum ab, auch für den Eigentümer |
| Art | `private` vergibt nur die App selbst. Ersteinrichtung und Betreiberverwaltung nehmen diese Art nicht an |
| Anzeige | Fehlt in Betreiberliste, Vereinswechsel, „Deine Vereine“ und jeder Zählung, etwa „gehört nur zu einem Verein“ |
| Name | Der eindeutige Vereinsname gilt nicht für private Räume |
| Anmelden | Der Raum allein reicht nicht. Wer in keinem Verein mehr aktiv ist, kommt wie heute nicht hinein, ausgenommen Betreiber; seine privaten Aufgaben bleiben gespeichert und sind nach einer Wiederaufnahme wieder da (A) |
| Passwort | Bleibt wie heute (E): Der private Raum zählt nicht als weiterer Verein, Vereins-Admins und Betreiber setzen weiter zurück. Damit könnten sie sich als diese Person anmelden und Privates lesen. Die Person merkt es, weil ihr altes Passwort nicht mehr geht; das Zurücksetzen steht im Protokoll |
| Protokoll | Auch Anlage und Freischaltung erzeugen keinen Eintrag für Verein oder Betreiber. Einträge liegen im privaten Raum und enthalten wie überall nur Kennungen, keine Titel |
| Löschen | Sobald [ADR-0016](../../adr/0016-lebenszyklus-und-loeschung.md) umgesetzt ist: erst den Raum samt Mitgliedschaft und Protokoll löschen, dann das Konto anonymisieren. Ein Vereinsaustritt löscht nichts |

Diese Stellen lesen Mitgliedschaften oder Mandanten direkt und sind einzeln zu prüfen: `ListAccessibleTenants`, `ListAccessiblePermissions`, `DeleteSessionsWithoutAccess`, `in_other_tenants`, `TouchMemberships`, `TouchOtherMemberships`, `ListTenants`, `GetTenant`, `LockTenant`, `ShareAvailableAppFunction`, `UpdateTenantSetup` sowie die Abfragen in `mail.sql` und `departments.sql`.

## Technischer Rahmen

- **Datenbank:** neue Migration, vorhandene bleiben unverändert. Status `idea`; Zuständige und Frist an `tasks.steps`; Labels und ihre Zuordnung mit Row-Level Security; Mandantenart `private` mit eindeutigem Eigentümer. Die laufende Vorgängerversion muss mit dem neuen Schema weiterarbeiten.
- **Zurück zur alten Version:** Die Vorgängerversion kennt private Räume nicht und würde sie dem Eigentümer und den Betreibern als Verein anzeigen (mit Namen, ohne Inhalte für andere). Beim automatischen Zurückrollen eines gescheiterten Deployments gibt es praktisch noch keine. Danach wird diese Änderung nicht mehr rückgängig gemacht, sondern nach vorn korrigiert.
- **Bereich:** `tasks.area_id` bleibt Pflicht. Der private Raum bekommt einen Bereich, den die Oberfläche nicht zeigt.
- **Rechte im privaten Raum:** Sie müssen sowohl in `access.Principal` als auch in `users.Directory` ankommen, weil Aufgaben beide befragen.
- **API:** zuerst `openapi.yaml`. `/api/auth/me` nennt den privaten Raum getrennt von `tenants`. `/api/my-tasks` liefert Privates nur auf ausdrückliche Anfrage und kennzeichnet es, damit ein noch offenes altes Frontend es nicht als Verein anzeigt.
- **Aufteilung:** Kern und App-Funktionen bleiben getrennt. Aufgaben und Prozessschritte führt wie heute `app/` im Frontend zusammen.
- **Gleichzeitiges Bearbeiten:** Teilschritte und Labels einer Aufgabe teilen deren `version`. Passt sie beim Verschieben nicht mehr, springt die Karte zurück und die übliche Meldung erscheint.

Dem Bau überlassen: Namen von Tabellen, Endpunkten und Komponenten, Aufteilung der Migrationen, Feinheiten der Gestaltung innerhalb von [gestaltung.md](../../gestaltung.md).

## Reihenfolge

Ein Branch, ein Pull Request, in Schritten, die einzeln geprüft werden:

1. Zuständigkeit über Ämter und Status „Idee“
2. Teilschritte mit Zuständigen und Frist
3. Labels
4. Board, Liste und Navigation im Verein
5. Privater Raum mit Zugriffstests
6. „Meine Vereinsaufgaben“, Hinweis auf der Übersicht, „Privat“, „Jetzt dran“ und Kalender

## Fertig, wenn

- Integrationstests zeigen: Weder ein anderes Mitglied noch Vereins-Admin oder Betreiber kommt mit dem eigenen Konto an einen fremden privaten Raum; er erscheint in keiner Liste und Zählung; Anmeldung und Passwort folgen den Regeln oben.
- Tests zeigen: Nach einem Amtswechsel steht die Aufgabe beim neuen Inhaber und nicht mehr beim alten. Schrittzuständige haken nur den eigenen Schritt ab. Falsche Rolle, fremder Bereich und fremder Verein werden abgewiesen.
- Board und Menü sind am Handy (360 px) und per Tastatur bedienbar.
- `make check` läuft durch, und die Dokumentation ist angepasst: `architektur.md`, `berechtigungen.md`, `fachlicher-umfang.md`.
- Eine Person ohne Einweisung legt am Handy eine Aufgabe an, verschiebt sie und findet sie unter „Jetzt dran“.

## Offen

- Zustimmung im Team zu ADR-0020. Der Auftraggeber hat am 31.12.2026 entschieden, das Board schon vorher live zu stellen.
- Abgrenzung Teilschritt und Prozess mit den Verantwortlichen der Prozess-Schablone abstimmen.
- Vor dem Echtbetrieb: Datenschutzhinweise um private Aufgaben ergänzen.
