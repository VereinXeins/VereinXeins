# 0013: Mandantenfähigkeit mit gemeinsamer Datenbank und Row-Level Security

- **Status:** angenommen
- **Datum:** 2026-12-21

## Kontext

Die App soll später viele Vereine und Bezirke bedienen und kommerziell angeboten werden. Der Pilot hielt mehrere Vereine als „Bereiche“ in einer Datenbank und trennte sie nur im Servercode. Das aktuelle Fundament kennt eine einzige Organisation: eine globale Rolle je Konto (`users.role`), Bereiche als Verein oder Bezirk, ein globales Protokoll.

Anforderungen:

- Ein weiterer Verein darf kein Deployment und keine Schemaänderung erfordern.
- Vereinsdaten müssen sicher voneinander getrennt sein, auch wenn im Code ein Filter fehlt.
- Personen mit Ämtern in mehreren Vereinen oder im Bezirk sollen ein Konto haben.
- Ein kleines Team muss das System betreiben können.

## Entscheidung

Eine Anwendung und eine PostgreSQL-Datenbank für alle Vereine. Jeder Verein oder Bezirk ist ein **Mandant**.

- **Plattformdaten** ohne Mandantenbezug: Mandanten, Konten, Sessions, Anmeldesperre, Mitgliedschaften.
- **Mitgliedschaft** verbindet Konto und Mandant und trägt die Rolle. Die globale Rolle am Konto entfällt. Inhaber und Vertretung eines Amts müssen Mitglieder desselben Mandanten sein.
- **Bereiche** bleiben innerhalb eines Mandanten als Abteilungen oder Sparten.
- Jede Mandantentabelle hat eine Spalte `tenant_id`. Fremdschlüssel zwischen Mandantentabellen enthalten `tenant_id`, damit Verweise nicht über Mandantengrenzen zeigen können.
- **Row-Level Security** auf allen Mandantentabellen. Die Anwendung setzt den Mandanten pro Transaktion (`set_config('app.tenant_id', …, true)`). Ohne gesetzten Mandanten liefert die Datenbank keine Zeilen.
- Zwei Datenbankrollen: eine für Migrationen (Eigentümerin der Tabellen) und eine für die Anwendung ohne `BYPASSRLS`. Auch Lesezugriffe laufen in einer Transaktion mit Mandantenkontext.
- Der Mandant steht in der URL jeder Anfrage und wird gegen die Mitgliedschaft geprüft. Die Session merkt ihn sich nicht, sonst würden sich zwei Browser-Tabs gegenseitig umschalten.
- Das Protokoll bekommt `tenant_id`. Plattformereignisse (Mandant angelegt, Anmeldung) haben keinen Mandanten.
- Eine **Betreiber-Rolle** auf Plattformebene legt Mandanten an und sperrt sie. Sie ist von Vereins-Admins getrennt.
- Neue Tabellen bekommen UUIDs (Version 7) als Primärschlüssel, Verknüpfungstabellen ihren zusammengesetzten Schlüssel.

Die Berechtigungsprüfung im Service bleibt. Row-Level Security ist die zweite Schutzschicht, nicht der Ersatz.

Der Umbau des bestehenden Fundaments erfolgt vor der ersten weiteren Fachfunktion.

## Konsequenzen

- Ein neuer Verein ist ein Datensatz. Eine Schemaänderung ist eine Migration, unabhängig von der Zahl der Vereine.
- Integrationstests brauchen mindestens zwei Mandanten und prüfen je Endpunkt den Fall „fremder Mandant“.
- Hintergrundjobs, Dateiablage und Caches müssen denselben Mandantenkontext einhalten.
- Export, Löschung und Wiederherstellung eines einzelnen Vereins brauchen ein eigenes Werkzeug. Mit einer Datenbank pro Verein wäre das ein Befehl.
- Alle Vereine teilen sich die Ressourcen der Datenbank. Bei 2–20 Nutzern je Verein ist das unkritisch; Lastspitzen einzelner Mandanten müssen beobachtet werden.
- Der Anmeldename wird plattformweit eindeutig und ist die E-Mail-Adresse.
- Vereins-Admins dürfen Namen und Passwort nur bei Konten ändern, die ausschließlich zu ihrem Verein gehören. Sonst könnten sie fremde Vereine übernehmen.
- Eine Übersicht über mehrere Mandanten einer Person ist nicht automatisch eine Abfrage: Die Policy erlaubt einen Mandanten je Transaktion. Bei Bedarf fragt die Anwendung je Mitgliedschaft ab.
- Verlangt ein Kunde physische Trennung, läuft dieselbe Software als eigene Instanz mit einem Mandanten.
- Abrechnung (Pakete, Abos, Nutzungszähler) wird bewusst noch nicht modelliert. Sie setzt auf Mandanten und der Freischaltung von App-Funktionen ([ADR-0014](0014-modularer-monolith.md)) auf, sobald das Preismodell feststeht.

## Verworfene Alternativen

- **Eine Instanz pro Verein** – physische Trennung und einfache Kostenzuordnung, aber Grundkosten und Betriebsaufwand je Verein, mehrere Logins für Personen mit mehreren Ämtern. Bleibt als Option für einzelne Kunden.
- **Plattform-Datenbank plus eine Datenbank pro Verein** – einfache Sicherung und Löschung je Verein, aber jede Schemaänderung läuft über alle Datenbanken, keine Fremdschlüssel zwischen Plattform und Verein, aufwendige Verbindungsverwaltung. Die Isolation der Leistung ist auf einem gemeinsamen Server gering.
- **Gemeinsame Datenbank nur mit Filtern im Code** (wie im Pilot) – ein vergessener Filter legt fremde Vereinsdaten offen.
