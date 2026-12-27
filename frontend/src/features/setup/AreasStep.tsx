import AddIcon from "@mui/icons-material/Add";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { Area } from "../../api/gen";
import { listAreasOptions } from "../../api/gen/@tanstack/react-query.gen";
import { tenantKindLabel } from "../../shared/format";
import { AreaDialog } from "../areas/AreaDialog";
import { useMe, useTenant } from "../auth/session";
import { EntryList } from "./EntryList";

const suggestions = ["Vorstand", "Jugend", "Erwachsene", "Veranstaltungen"];

export function AreasStep({ open }: { open: boolean }) {
  const me = useMe();
  const tenant = useTenant();
  const areas = useQuery(listAreasOptions({ path: { tenantId: tenant.id } }));
  const [editing, setEditing] = useState<{ area?: Area; suggestedName?: string } | null>(null);

  const taken = areas.data?.map((a) => a.name.toLowerCase()) ?? [];
  const missing = suggestions.filter((s) => !taken.includes(s.toLowerCase()));

  return (
    <Stack spacing={4}>
      <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
        <Typography variant="h6" component="h3">
          Stimmt der Name?
        </Typography>
        <Typography sx={{ fontSize: "1.25rem", fontWeight: 600, overflowWrap: "anywhere" }}>{tenant.name}</Typography>
        <Typography color="textSecondary">
          {tenantKindLabel[tenant.kind]}. Ist etwas falsch geschrieben, melde dich bitte beim Betreiber der App. Nur dort lässt sich der Name ändern.
        </Typography>
        {me.user.operator && (
          <Button size="large" component={Link} to="/betrieb/vereine">
            Namen im Admin-Bereich ändern
          </Button>
        )}
      </Stack>

      <Stack spacing={2}>
        <div>
          <Typography variant="h6" component="h3">
            Welche Bereiche gibt es?
          </Typography>
          <Typography color="textSecondary">Bereiche sind Abteilungen, Sparten oder Teams. Zu jedem Bereich gehören später Ämter. Ein Bereich genügt für den Anfang.</Typography>
        </div>
        <EntryList
          label="Bereiche"
          entries={(areas.data ?? []).map((area) => ({
            key: area.id,
            title: area.name,
            text: area.active ? undefined : "nicht aktiv",
            action: (
              <Button size="large" aria-label={`${area.name} ändern`} onClick={() => setEditing({ area })}>
                Ändern
              </Button>
            ),
          }))}
        />
        <Button variant={open ? "contained" : "outlined"} size="large" startIcon={<AddIcon />} onClick={() => setEditing({})} sx={{ alignSelf: "flex-start" }}>
          Bereich anlegen
        </Button>
        {missing.length > 0 && (
          <div>
            <Typography color="textSecondary" sx={{ mb: 1 }}>
              Oder einen Vorschlag übernehmen:
            </Typography>
            <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5 }}>
              {missing.map((name) => (
                <Button key={name} variant="outlined" size="large" startIcon={<AddIcon />} onClick={() => setEditing({ suggestedName: name })}>
                  {name}
                </Button>
              ))}
            </Stack>
          </div>
        )}
      </Stack>
      {editing && <AreaDialog {...editing} onClose={() => setEditing(null)} />}
    </Stack>
  );
}
