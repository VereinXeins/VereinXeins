# Offene Fragen

Fragen, die mit Devs und PMs zu klären sind. Antworten hier eintragen. Architekturentscheidungen stehen in den [ADRs](adr/README.md); ist eine Frage entschieden, wandert sie in die Tabelle „Entschieden“.

## Betriebsmodell und Mandanten

[ADR-0013](adr/0013-mandantenfaehigkeit.md), eine Anwendung und eine Datenbank für alle Vereine, jeder Verein ein Mandant, Trennung durch Row-Level Security. Der Pilot hielt mehrere Vereine und den Bezirk in einer Instanz, weil seine Hauptnutzer Ämter in Verein und Bezirk zugleich haben.

### F1: Tragen wir ADR-0013 mit?

- Verlangen Verbände, Sportbund oder große Vereine eine eigene Datenbank oder einen bestimmten Serverstandort? Als Standard würde das die Entscheidung kippen; als Ausnahme deckt es die eigene Instanz ab.
- Wer kauft: einzelne Vereine, Bezirke oder Verbände, die ihre Vereine mitbringen?
- Ist der Bezirk ein eigener Mandant?

**Antwort:** Ja. Jeder Verein und jeder Bezirk ist ein eigener Mandant.

### F2: Brauchen Personen mit mehreren Ämtern eine gemeinsame Übersicht?

Im Pilot war das eine Abnahmebedingung (ABN-8). Mit Mandanten gibt es zwei Stufen: Vereinswechsel nach der Anmeldung (einfach) oder eine Startseite über alle eigenen Vereine (mehr Aufwand, prägt die Datenbank-Policy).

**Antwort:** Ja, wie im Pilot: eine Startseite über alle eigenen Vereine, dazu ein Wechsel zwischen ihnen.

### F3: Welche Rollen gibt es?

Im Pilot gab es Admin und Zuarbeit. Mit Mandanten kommt eine Betreiber-Rolle auf Plattformebene dazu. Braucht es innerhalb eines Vereins weitere Rollen, etwa nur lesend, oder Rechte je App-Funktion?

**Antwort:** Vorerst Admin und Zuarbeit je Verein, dazu die Betreiber-Rolle. Später ein Berechtigungssystem mit mitgelieferten Standardrollen, die sich um eigene Rollen und Rechte erweitern lassen; Vorbild ist Schablone. Beschlossen in [ADR-0019](adr/0019-rechte-je-ressort.md): Die Ressorts sind die Rollen, Admin bleibt ein fester Schalter am Konto. Vereine legen eigene Ressorts an und stellen unter „Ressorts & Rechte“ ein, was jedes Ressort darf ([berechtigungen.md](berechtigungen.md#rechte-ressorts-und-admins)). Die Rolle Zuarbeit gibt es nicht mehr: Ein Konto ist Admin oder nicht, alles andere bestimmen die Ressorts.

### F4: Womit meldet man sich an?

Mit einem Konto über mehrere Vereine muss der Anmeldename plattformweit eindeutig sein. Vorschlag: E-Mail-Adresse, das passt auch zur späteren Anmeldung über Microsoft 365 / Entra ID. Haben alle Ehrenamtlichen eine Adresse, die sie dafür nutzen wollen?

**Antwort:** Mit der E-Mail-Adresse.

### F5: Was muss beim Ausscheiden eines Vereins möglich sein?

Export aller Daten, vollständige Löschung, Fristen. Bestimmt, wie früh das Werkzeug für Export und Löschung je Mandant gebaut wird.

[ADR-0016](adr/0016-lebenszyklus-und-loeschung.md): Sperren, 30 Tage Export, dann alles einschließlich Protokoll löschen; es bleibt nur ein Nachweis ohne Inhalte.

**Antwort:** Regeln nach ADR-0016. Fristen vor echten Daten rechtlich prüfen.

## Fachlicher Umfang und App-Funktionen

Vorschlag: [ADR-0014](adr/0014-modularer-monolith.md), ein Kern und zuschaltbare App-Funktionen je Verein.

### F6: Was ist Kern, was App-Funktion?

Im Pilot waren Aufgaben, Vorgangsvorlagen, Jahreskalender, Eingang, Ablage, Entwürfe, Automatisierungen, Auskunft, Kennzahlen und Sponsoren fest eingebaut. Zuschaltbar waren Vorstandsarbeit, Ehrenamt & Gemeinschaft, Öffentlichkeitsarbeit, Newsletter & Jahrbuch und Platzbuchung. Soll das so bleiben, oder werden auch bisherige Kernteile (z. B. Automatisierungen, Sponsoren, Spielbetrieb) zu App-Funktionen, die man einzeln verkaufen kann?

**Antwort:** Umfragen und Aufgaben sind zuschaltbare App-Funktionen. Die übrigen Fachbereiche sind noch offen.

### F7: In welcher Reihenfolge wird portiert?

Vorschlag: Aufgaben mit Vorgangsvorlagen, Jahreskalender, Ablage und Entwürfe, Eingang und Automatisierungen mit Freigabe, danach die zuschaltbaren App-Funktionen einzeln, zuletzt Microsoft 365 und Entra ID. Was braucht der erste echte Verein zuerst?

**Antwort:** Zuerst Umfragen (Prozess S01, [Plan](superpowers/plans/2026-12-27-s01-umfrage.md)), danach Aufgaben.

### F8: Was aus dem Pilot wird nicht übernommen?

Kandidaten: Simulator, KI-Assistent, Asana-Import, Anbindung an den Jugendplaner, Sportart-Profile über Tischtennis hinaus.

**Antwort:**

## Prozesse

### F10: Tragen wir ADR-0017 mit?

[ADR-0017](adr/0017-prozessschicht.md): Prozesse stehen im Code, einzelne Durchgänge in der Datenbank, Prozesse nutzen App-Funktionen. Als erster Prozess ist S02 Bewirtung vorgeschlagen, danach K01 Heimspieltag.

**Antwort:** Ja. Die Schicht ist gebaut, Kanäle je Verein und die Grundlage für Hintergrundaufträge auch. Der Mailversand folgt vor S02.

### F11: Wer sieht einen laufenden Prozess, und wer übernimmt ihn?

Vorschlag: Ihn sehen die verantwortliche Person, das verantwortliche Ressort und alle Ressorts mit einem Schritt, Admins nicht automatisch. Soll die Vorstandschaft alle sehen? Und wer übernimmt, wenn die verantwortliche Person ausfällt oder ihren Zugang verliert? Vorschlag: jemand aus dem verantwortlichen Ressort.

**Antwort:** Fällt die verantwortliche Person aus, übernimmt jemand aus dem verantwortlichen Ressort. Ob die Vorstandschaft alle Durchgänge sieht, ist noch offen; bis dahin gilt der Vorschlag.

### F12: Unter welchen Bedingungen schreibt die App Mitglieder an?

[ADR-0018](adr/0018-hintergrundauftraege-und-mails.md): Jeder Verein trägt sein eigenes Postfach ein, die App verschickt darüber Einladungen und Erinnerungen.

- Auf welcher Rechtsgrundlage schreiben Vereine ihre Mitglieder an, und wie können diese Mails abbestellen?
- Welches Postfach nutzen die Pilotvereine?
- Mit welchem Konto registriert VereinXeins die App bei Microsoft? Ohne Registrierung bleibt Microsoft 365 nur die Anmeldung mit Passwort, und die muss ab Februar 2027 ausdrücklich eingeschaltet sein. Schritte: [deployment.md](deployment.md#anmeldung-bei-microsoft).

**Antwort:** Vereine schreiben ihre Mitglieder schon heute per E-Mail an, das darf auch die App. Ist eine E-Mail-Adresse hinterlegt, gilt das als erlaubt; bei jedem Mitglied lässt es sich abschalten. Microsoft 365 geht mit Passwort und, sobald die App bei Microsoft registriert ist, mit „Mit Microsoft verbinden“.

## Kommerzialisierung

### F9: Wie sieht das Preismodell aus?

Pauschale je Verein, Pakete nach Konten oder App-Funktionen, eigene Instanz als Zusatzangebot? Abrechnung wird erst modelliert, wenn das feststeht. Mandanten und die Freischaltung von App-Funktionen sind die Grundlage dafür.

**Antwort:**

## Entschieden

| Thema | Entscheidung | Datum |
| --- | --- | --- |
| Login | Vorerst eigene Konten; Microsoft 365 / Entra ID kommt später ([ADR-0008](adr/0008-eigene-konten-und-sessions.md)) | 2026-12-17 |
| Pilotdaten | Werden vorerst nicht importiert | 2026-12-17 |
| Deployment | Eine Azure-VM mit Docker Compose, jeder Merge geht live; ersetzt den Pilot ([ADR-0015](adr/0015-deployment-auf-eine-vm.md)) | 2026-12-27 |
| Umfragen | Zuschaltbare App-Funktion je Verein | 2026-12-27 |
| App-Funktionen einschalten | Nur Betreiber, nicht die Admins der Vereine | 2026-12-28 |
| Aufgaben | Zuschaltbare App-Funktion je Verein; Rechte wie im Pilot ([berechtigungen.md](berechtigungen.md#aufgaben)) | 2026-12-28 |
| Link bei Umfragen | Ein allgemeiner Link je Umfrage statt persönlicher Links. Name und E-Mail-Adresse sind Pflicht, außer die Umfrage ist anonym | 2026-12-27 |
| Formular bei Umfragen | Aufbau wie Microsoft Forms: mehrere Fragen, Fragetypen, Abschnitte, Verzweigungen. Ohne Datei-Upload | 2026-12-27 |
| Mails bei Umfragen | Die App soll Einladungen und Erinnerungen selbst verschicken; Umsetzung später, bis dahin von Hand | 2026-12-27 |
| Abrechnung im Datenmodell | Noch nicht; erst mit feststehendem Preismodell | 2026-12-21 |
