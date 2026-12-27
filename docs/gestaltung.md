# Gestaltung

Verbindlich für die ganze App: jede Seite, jeder Dialog und jede neue Komponente nutzt diese Farben und Logos.

## Farben

Es gibt genau drei Farben, abgeleitet aus dem Logo:

| Farbe | Auf hellem Grund | Auf dunklem Grund | Verwendung |
| --- | --- | --- | --- |
| Navy | `#14203a` | `#14203a` | hell: Text und Hauptaktionen; dunkel: Hintergrund |
| Weiß | `#ffffff` | `#ffffff` | hell: Hintergrund; dunkel: Text und Hauptaktionen |
| Gold | `#b8934f` | `#cbab6c` | Akzent: aktive Navigation, Bereichstyp Bezirk, Warnungen, Statuspunkte |

- Graustufen, Rahmen und Flächen sind Mischungen oder Transparenzen dieser Farben, keine eigenen Töne.
- Fehler, Erfolg und Hinweise haben keine eigene Farbe. Sie müssen über Icon und Text erkennbar sein.
- Gold nicht für kleinen Text auf Weiß: Der Kontrast reicht nicht.
- Hexwerte stehen nur in `frontend/src/app/theme.ts`. Komponenten nutzen Theme-Tokens:

| Token in `sx` | Bedeutung |
| --- | --- |
| `primary.main` | Navy auf hell, Weiß auf dunkel |
| `secondary.main` | Gold |
| `text.primary`, `text.secondary` | Text, zurückgenommener Text |
| `background.default`, `background.paper` | Seite, Karten und Dialoge |
| `divider`, `action.hover`, `action.selected` | Rahmen, Hover, Auswahl |

Die `color`-Prop von `Typography` heißt dagegen `textSecondary`; `text.secondary` wird dort stillschweigend ignoriert.

Ausnahme: `index.html`, `site.webmanifest` und die Logodateien können keine Theme-Tokens nutzen und enthalten dieselben Hexwerte direkt.

## Hell und Dunkel

Standard ist die Geräteeinstellung. Die Auswahl über `ColorModeToggle` liegt je Browser in `localStorage` (`mui-mode`); `index.html` liest sie vor dem Start von React, damit die Seite nicht im falschen Modus aufblitzt. Neue Oberflächen in beiden Modi prüfen.

Die linke Fläche der Anmeldeseite ist in beiden Modi dunkel (`data-color-scheme="dark"` am Element).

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
