# Gestaltung

Verbindlich für die ganze App: jede Seite, jeder Dialog und jede neue Komponente nutzt diese Farben und Logos.

## Farben

Es gibt genau drei Farben, abgeleitet aus dem Logo:

| Farbe | Auf hellem Grund | Auf dunklem Grund | Verwendung |
| --- | --- | --- | --- |
| Navy | `#14203a` | `#14203a` | hell: Text, Navigation, Dialogköpfe; dunkel: Navigation, aufgehellt Hintergrund und Karten |
| Weiß | `#ffffff` | `#ffffff` | hell: Karten, mit etwas Gold der Seitenhintergrund; dunkel: Text |
| Gold | `#b8934f` | `#cbab6c` | Hauptaktionen (goldene Fläche, Navy als Schrift), Balken, Schalter, Icon-Flächen, aktive Navigation, Bereichstyp Bezirk, Warnungen, Statuspunkte |

- Graustufen, Rahmen und Flächen sind Mischungen oder Transparenzen dieser Farben, keine eigenen Töne.
- Fehler, Erfolg und Hinweise haben keine eigene Farbe. Sie müssen über Icon und Text erkennbar sein.
- Gold nicht für kleinen Text auf Weiß: Der Kontrast reicht nicht.
- Text erreicht mindestens 4,5:1, auch zurückgenommener Text, Platzhalter, `text.disabled` und inaktive Zeilen (85 % Deckkraft). Rahmen von Eingabefeldern erreichen mindestens 3:1. Ausgenommen sind gesperrte Bedienelemente und `text.disabled` innerhalb inaktiver Zeilen. Wer Mischungen in `theme.ts` ändert, rechnet das in beiden Modi nach.
- Goldene Knöpfe werden beim Überfahren etwas heller und beim Drücken etwas dunkler, die Schrift bleibt Navy. Der Tastaturfokus auf Knöpfen ist ein Rahmen in der Textfarbe.
- Hexwerte stehen nur in `frontend/src/app/theme.ts`. Komponenten nutzen Theme-Tokens:

| Token in `sx` | Bedeutung |
| --- | --- |
| `primary.main` | Navy auf hell, Weiß auf dunkel |
| `secondary.main` | Gold |
| `meter` | Füllung von Balken, eingeschaltete Schalter und gesetzte Häkchen: Gold, auf hell abgedunkelt, damit der Kontrast reicht |
| `highlight` | Gold mit 18 % Deckkraft: Flächen für Icons, Auswahl, Chips |
| `text.primary`, `text.secondary`, `text.disabled` | Text, zurückgenommener Text, Text für fehlende Angaben |
| `background.default`, `background.paper` | Seite (Weiß mit 10 % Gold bzw. Navy mit 7 % Weiß), Karten und Dialoge |
| `AppBar.defaultBg` | Navigation, Kopfleiste, Dialogköpfe, Banner und linke Fläche der Anmeldeseite: reines Navy |
| `board` | Fläche hinter den Spalten eines Boards: reines Navy in beiden Modi |
| `raised` | Fläche, die sich von Karte und Spalte abhebt: Karten auf einem Board, kurze Meldungen. Weiß auf hell, Navy mit 17 % Weiß auf dunkel |
| `divider`, `action.hover`, `action.selected` | Rahmen, Hover, Auswahl |

Die `color`-Prop von `Typography` heißt dagegen `textSecondary`; `text.secondary` wird dort stillschweigend ignoriert.

Ausnahme: `index.html`, `site.webmanifest` und die Logodateien können keine Theme-Tokens nutzen und enthalten dieselben Hexwerte direkt.

## Hell und Dunkel

Standard ist die Geräteeinstellung. Die Auswahl über `ColorModeToggle` liegt je Browser in `localStorage` (`mui-mode`); `index.html` liest sie vor dem Start von React, damit die Seite nicht im falschen Modus aufblitzt. Neue Oberflächen in beiden Modi prüfen.

Wer im Gerät „Bewegung reduzieren“ eingestellt hat, sieht die Übergänge von MUI nicht (`motion` im Theme). Eigene Animationen müssen das ebenfalls beachten.

Die Navigation, die mobile Kopfleiste, Dialogköpfe, Banner und die linke Fläche der Anmeldeseite sind in beiden Modi dunkel (`data-color-scheme="dark"` am Element). Sie sind reines Navy und setzen sich damit in beiden Modi von der Seite ab. Menüs, die sich daraus öffnen, folgen dem gewählten Modus.

## Navigation und Karten

- Die Navigation im Verein besteht aus Start, „Meine Vereinsaufgaben“ (wenn ein Verein Aufgaben oder Prozesse zeigt), Vereinswechsel, Übersicht und zwei beschrifteten Abschnitten: „Verein“ für die Vereinsarbeit und „Verwaltung“ für Admins des Vereins (Konten, Kanäle, Protokoll und, bis sie abgeschlossen ist, die Ersteinrichtung).
- „Verein“ enthält aufklappbare Kategorien mit Unterpunkten. Es ist immer höchstens eine Kategorie offen; beim Seitenwechsel öffnet sich die der aktuellen Seite. Hat eine Kategorie nur eine Seite und heißt sie wie diese, führt sie direkt dorthin („Aufgaben“). „Verwaltung“ zeigt ihre Seiten direkt. Neue Seiten kommen in `app/tenantPages.tsx` dazu.
- Der Admin-Bereich für Betreiber (`/betrieb`) hat eine eigene Navigation (`app/AdminNavigation.tsx`) und teilt keine Einträge mit dem Verein. Ein golden umrandetes Feld „Admin-Bereich“ kennzeichnet ihn, auf dem Handy auch in der Kopfleiste. Hinein führt der Knopf „Admin-Bereich“ unten in der Navigation, an derselben Stelle zurück „Zurück zu den Vereinen“.
- Icons haben alle Einträge der obersten Ebene und die Kategorien, Unterpunkte nicht. Der aktive Punkt hat einen goldenen Balken am linken Rand, seine Kategorie ein goldenes Icon.
- Inhalte liegen auf `Card`: ohne Rahmen, auf hell mit weichem Schatten, auf dunkel durch die hellere Fläche und eine feine helle Kante abgesetzt. Beides kommt aus dem Theme.
- Ein gestrichelter Rahmen ohne Schatten steht für noch nicht Verfügbares.

## Wiederkehrende Bausteine

Alle liegen in `frontend/src/shared/`. Neue Seiten und Dialoge nutzen sie, statt eigene Varianten zu bauen.

| Baustein | Verwendung |
| --- | --- |
| `HeroBanner` | Kopf von Start, Übersicht eines Vereins und öffentlicher Umfrage: Navy mit goldenen Ringen |
| `PageHeader` | Kopf aller übrigen Seiten, mit eigenem Icon |
| `ListPage`, `PagedList` | Seite, die aus einer Liste besteht, und die Liste darin ([Listen](#listen)) |
| `ActionBar` | Schmale Leiste über langen Formularen, bisher beim Bauen einer Umfrage: Speichern und weitere Aktionen, dazu was noch fehlt. Bleibt beim Scrollen stehen, der `PageHeader` darüber nicht. Kurze Seiten brauchen keine; dort steht jeder Knopf bei seinen Feldern |
| `DialogHeader` | Kopf von Dialogen mit Formular: Navy mit goldenem Icon. Das [Fenster einer Aufgabe](#fenster-einer-aufgabe) hat einen eigenen, schmaleren |
| `Panel`, `StatTile` | Karte mit Titel, Karte mit Kennzahl |
| `PieChart` | Torte für Anteile, die zusammen ein Ganzes ergeben, höchstens sechs Stücke in Mischungen der Logofarben (`palette.chart`). Buchstaben auf den Stücken verbinden sie über `PieKey` mit den Zahlen daneben, damit niemand Farben vergleichen muss |
| `Meter` | Anteil als goldener Balken, Zahl immer als Text daneben. Nicht für die Beteiligung an Umfragen: Mehrfache und nicht zugeordnete Antworten zählen mit |
| `IconBadge`, `EmptyState` | Icon auf goldener Fläche, leere Liste mit nächstem Schritt |
| `TablePager` | Seitenwechsel unter jeder Liste, die wachsen kann; bis 10 Einträge ausgeblendet. Wird immer über `PagedList` eingebunden. Mit `usePages` für vollständig geladene Listen, beim Protokoll mit dem Cursor der API |
| `LinkRow` | Große Zeile, die als Ganzes zu einer Seite oder dem Fenster einer Aufgabe führt: Aufgabe, Verein, Eintrag im Kalender |
| `ShortList` | Liste, die nur die ersten Einträge zeigt und den Rest an Ort und Stelle aufklappt |
| `MonthCalendar` | Monatskalender mit Liste daneben: erst die nächsten Einträge, nach Auswahl eines Tages dessen Einträge. Nur Tage mit Einträgen sind Knöpfe. Auf dem Handy nur die Liste |
| `TargetGroupPicker` | Auswahl von Zielgruppen als Chips |

### Listen

Kopf der Seite, Filter, Spaltenköpfe und Seitenwechsel sind immer zu sehen. Nur die Einträge scrollen. Das gilt für jede Liste, die wachsen kann.

- Eine Seite, die aus einer Liste besteht, nutzt `ListPage` statt `PageHeader`. Sie füllt genau das Fenster; auf dem Handy entfällt die Beschreibung. Bleiben für die Liste weniger als 240 px oder ist das Fenster unter 500 px hoch, scrollt die ganze Seite.
- Die Liste liegt in `PagedList`: als Karte, mit `variant="stack"` für Stapel eigener Karten, mit `variant="embedded"` für Listen zwischen anderen Inhalten und in Dialogen. Eingebettete Listen haben eine Höchsthöhe.
- Tabellen darin bekommen `stickyHeader` und keinen `TableContainer`, sonst bleiben die Spaltenköpfe nicht stehen.
- Nach einem Seitenwechsel oder mit anderen Filtern beginnt die Liste oben; Listen mit Filtern in der Adresse bekommen dafür einen `scrollKey`. Zurück von einer Unterseite steht sie wieder, wo sie war.

Ein Board ist die Ausnahme: Es hat keinen Seitenwechsel, und jede Spalte scrollt für sich.

Die Startseite ist bewusst schlicht, auch für Menschen, die selten am Computer sitzen: wenige Abschnitte, Text ab 16 px, große Klickflächen, Fristen in Worten, nichts Technisches und keine Ankündigungen.

Je Ansicht gibt es eine goldene Hauptaktion; weitere Aktionen sind umrandet oder reiner Text.

### Board

`Board` und `TaskCard` (`frontend/src/appfunctions/tasks/`) zeigen Aufgaben nach Status. Vorbild ist Trello, in den Farben der App:

- **Fläche:** eine abgerundete Navy-Fläche (`board`) so breit wie das Fenster, also `ListPage` mit `wide`. Das verkleinert auch den Seitenrand und hält den Knopf im Kopf auf dem Handy neben dem Titel, dort ohne Icon. Das Board selbst hat keine Beschreibung unter dem Titel, die Liste schon. Auf der Fläche stehen die Spalten, 272 px breit, in `background.default` und ohne Rahmen. Eine Spalte ist nur so hoch wie ihre Karten; passen die Spalten nicht nebeneinander, scrollt die Fläche seitlich. Kopf und „Aufgabe hinzufügen“ bleiben stehen.
- **Karte:** in `raised`, oben Labels als Chips in `highlight`, darunter der Titel in normaler Schrift, dann eine Zeile kleiner Angaben mit Icon: Frist, Priorität, „wartet auf …“, Teilschritte, Kommentare, Amt oder „Niemand zuständig“. Fristen ab übermorgen und vergangene Fristen erledigter Aufgaben stehen kurz da („Do 14.01.“), mit Jahr erst, wenn sie mehr als ein halbes Jahr entfernt sind; Screenreader lesen die volle Angabe. Personen stehen rechts unten als `UserAvatar`: Zuständige gefüllt, Vertretungen nur umrandet, ohne Zugang blass. Was leer ist, fehlt. Überfällig ist golden gefüllt, heute fällig und alle Teilschritte erledigt in Navy, immer mit Text.
- **Bedienung:** Die ganze Karte öffnet das [Fenster der Aufgabe](#fenster-einer-aufgabe). Beim Überfahren bekommt sie einen goldenen Rahmen, beim Tastaturfokus einen in der Textfarbe. Verschieben geht durch Ziehen und über den Knopf oben rechts, der beim Überfahren und beim Fokus erscheint und auf Touchgeräten immer da ist. Beim Ziehen kippt die Karte leicht, und eine Lücke zeigt, wo sie landet; die zurückgebliebene Karte ist blass, ohne Rahmen und Knopf. Karten lassen sich frei sortieren, auch innerhalb einer Spalte; auf dem Kopf einer Spalte abgelegt, kommen sie nach oben. Im Menü stehen dafür „Nach oben“ und „Nach unten“ über „Verschieben nach …“. Mit Filtern zählen die sichtbaren Karten. Die Liste bleibt nach Frist sortiert.
- **Spalten:** Wer sie ändern darf, benennt eine Spalte durch Klick auf ihren Namen um und verschiebt sie am Kopf; die ganze Spalte kippt dabei leicht, und eine Lücke zeigt, wo sie landet. Dasselbe steht im Menü „…“ im Kopf: „Umbenennen“, „Nach links“, „Nach rechts“. Enter und das Verlassen des Felds speichern, Escape bricht ab, ein leeres Feld stellt den Standardnamen wieder her. Bei „Wartet auf“ und „Erledigt“ steht dabei, dass sich nur der Name ändert. Namen und Reihenfolge gelten überall im Verein, wo Status stehen; „Verworfen“ ist keine Spalte und heißt immer so.
- **Meldung:** Nach dem Verschieben nennt eine `Snackbar` oben im Kopf der Seite Karte und Spalte („… ist jetzt in …“), drei Sekunden lang und in einer Zeile; ist sie zu schmal, wird nur der Titel gekürzt. Sie verdeckt „Aufgabe hinzufügen“ nicht, lässt Klicks durch und ist zugleich die einzige Ansage für Screenreader. Eine neue Reihenfolge von Karten oder Spalten sieht man, sie wird deshalb nur angesagt.
- **Schnell anlegen:** „Aufgabe hinzufügen“ öffnet unten in der Spalte ein Feld. Enter speichert, das Feld bleibt für die nächste Aufgabe offen, Escape schließt es. Getipptes bleibt stehen, auch wenn man auf dem Handy den Reiter wechselt. Scheitert das Anlegen, nennt eine Meldung über dem Board die Aufgabe. Der goldene Knopf darin ist neben „Aufgabe“ im Kopf erlaubt.
- **Über mehrere Vereine** („Meine Vereinsaufgaben“): Der Vereinsname steht klein über dem Titel, eigene Teilschritte stehen zum Abhaken unten auf der Karte. Hier gelten die Standardnamen und die Standardreihenfolge der Spalten, und die Karten bleiben nach Frist sortiert: Sie landen in einer Spalte, nicht an einer Stelle darin. Statt der Lücke bekommt die Spalte einen goldenen Rahmen.
- **Handy:** eine Spalte nach der anderen, umgeschaltet über Reiter auf der Navy-Fläche. Gezogen wird dort nicht, alles geht über die Menüs; das der Spalte steht mit ihrem Namen über den Karten und scrollt mit. Die Filter liegen hinter einem Knopf „Filter“, der ihre Anzahl nennt, dort steht auch „Labels verwalten“; „Nur meine“ bleibt sichtbar.

### Fenster einer Aufgabe

`TaskWindow` (`frontend/src/appfunctions/tasks/`) zeigt eine geöffnete Karte, nach dem Vorbild von Trello. Die Seite dahinter bleibt stehen, eine eigene Seite und einen Knopf „Bearbeiten“ gibt es nicht.

- **Aufbau:** oben eine schmale Navy-Leiste mit dem Verein oder „Privat“, dem Stand des Speicherns und dem Kreuz. Links Titel, Labels, Beschreibung, Teilschritte und Kommentare, jeder Abschnitt mit Icon (`Section`). Rechts auf `background.default` die Eckdaten: Status, Zuständig, Vertretung, Frist, Priorität, Bereich, Angelegt. Unter `md` füllt das Fenster den Bildschirm, und die Eckdaten stehen zwischen Labels und Beschreibung.
- **Felder:** Titel, Labels und Beschreibung sehen aus wie Text und zeigen ihren Rahmen erst beim Überfahren und beim Fokus. Knöpfe zum Speichern oder Senden erscheinen erst, wenn etwas eingegeben ist.
- **Speichern:** Auswahlfelder, Labels und Häkchen speichern sofort, der Titel mit Enter oder beim Verlassen, die Beschreibung über „Speichern“. Ein Datum speichert mit Enter oder beim Verlassen, weil beim Tippen und am Handy beim Drehen der Räder andere Daten vorbeikommen; nur ein Mausklick im Kalender speichert sofort. Die Leiste meldet „Wird gespeichert …“ und „Gespeichert“, auch für Screenreader. Fehler und Rückfragen stehen direkt unter ihrem Feld, die Eingabe bleibt stehen.
- **Schließen:** mit Kreuz, Escape, Zurück oder einem Klick daneben. Bei nicht gespeicherten Eingaben fragt das Fenster und nennt sie, auch bei einem gescheiterten Häkchen oder Status. Der Fokus kehrt zur Karte zurück, und wenn es sie auf der Seite nicht mehr gibt, zur Überschrift der Seite. Beim Öffnen liegt er auf dem Fenster, nicht in einem Feld, damit auf dem Handy keine Tastatur aufgeht. Der Dialog „Aufgabe anlegen“ fragt bei Escape und einem Klick daneben genauso, sobald etwas getippt ist. Er und die Dialoge für Status und Labels lassen sich nicht schließen, solange sie speichern.
- **Ohne Recht zum Bearbeiten:** dasselbe Fenster mit Text statt Feldern; kommentieren geht. Wer eine Aufgabe übergibt und sie danach nicht mehr bearbeiten darf, liest das bei „Zuständig“. Was noch nicht gespeichert war, bleibt zum Kopieren stehen und lässt sich nur noch verwerfen. Dasselbe gilt, wenn es die Aufgabe nicht mehr gibt.
- **Erledigte Aufgaben eines Amts** nennen nur das Amt, nicht wer es heute innehat.

## Logo

In der App immer `BrandMark` aus `frontend/src/shared/` verwenden. Die Komponente wählt die passende Datei für den Modus.

| Datei | Verwendung |
| --- | --- |
| `src/assets/brand/logo-klein-*.svg` | `<BrandMark />`: Navigation, Kopfleiste |
| `src/assets/brand/logo-quer-*.svg` | `<BrandMark size="large" />`: große Flächen wie die Anmeldeseite |
| `public/favicon.svg`, `public/favicon.ico` | Browser-Tab |
| `public/handysymbol-*.png` | Startbildschirm auf dem Handy |

Pfade relativ zu `frontend/`. `-hell` ist für hellen, `-dunkel` für dunklen Hintergrund.

- Logo nicht nachbauen, umfärben, verzerren oder durch ein anderes Icon ersetzen.
- Schreibweise des Namens: **VereinXeins**.
