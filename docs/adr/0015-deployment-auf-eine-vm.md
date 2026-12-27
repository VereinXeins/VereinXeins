# 0015: Deployment auf eine Azure-VM mit Docker Compose

- **Status:** angenommen
- **Datum:** 2026-12-27

## Kontext

Die App soll für Tests öffentlich erreichbar sein und den Pilot ablösen. Eine Azure-VM ist vorhanden. Echte Daten gibt es noch nicht, das Team ist klein, eine Instanz reicht.

## Entscheidung

Frontend, Backend und PostgreSQL laufen mit Docker Compose auf einer VM. **Caddy** nimmt Anfragen an und verwaltet die TLS-Zertifikate. Jeder Merge auf `main` geht nach grüner CI über GitHub Actions und SSH live. Images liegen in der GitHub Container Registry, getaggt mit dem Commit.

Migrationen laufen im Deployment als eigener Schritt (`/server migrate`) mit der Rolle `vereinxeins_owner`. Das Backend verbindet sich als `vereinxeins_app`, der die Tabellen nicht gehören, und migriert dort nicht beim Start (`MIGRATE_ON_START=false`). Lokal bleibt die Migration beim Start.

## Konsequenzen

- Geringe Kosten und wenig bewegliche Teile; Betriebssystem, Datenbank und Sicherungen betreuen wir selbst.
- Beim Deployment gibt es eine kurze Unterbrechung.
- Eine fehlgeschlagene Version wird automatisch zurückgenommen, das Schema nicht. Migrationen müssen zur vorherigen Version passen.
- Die App kann den Schutz des Protokolls ([ADR-0012](0012-protokoll.md)) nicht entfernen, und die Rollentrennung aus [ADR-0013](0013-mandantenfaehigkeit.md) ist vorbereitet.
- Fällt die VM aus, fehlen bis zur Einrichtung externer Sicherungen auch die Sicherungen. Vor echten Daten zu lösen, siehe [deployment.md](../deployment.md).

## Verworfene Alternativen

- **Azure Database for PostgreSQL** – nimmt Sicherung und Updates ab, kostet aber mehr. Umzug später per Dump möglich.
- **Azure Container Apps / Kubernetes** – mehr Infrastruktur, als eine Instanz braucht.
- **Zugriff über Azure Run Command mit OIDC** – kein offener SSH-Port und kein Schlüssel, aber mehr Einrichtung in Azure. Kandidat für die Absicherung vor echten Daten.
- **nginx mit certbot** – Zertifikate wären ein eigener, zusätzlich zu betreibender Baustein.
