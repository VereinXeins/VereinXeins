import AddIcon from "@mui/icons-material/Add";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { Area, Office, UserWithTemporaryPassword } from "../../api/gen";
import { listAreasOptions, listAssignableAreasOptions, listOfficesOptions, listUsersOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { standardDepartmentLabel } from "../../shared/format";
import { OfficeDialog } from "../areas/OfficeDialog";
import { useTenant } from "../auth/session";
import { TemporaryPasswordDialog } from "../users/TemporaryPasswordDialog";
import { UserDialog } from "../users/UserDialog";
import { EntryList } from "./EntryList";

export function PeopleStep({ open, onAreas }: { open: boolean; onAreas: () => void }) {
  const tenant = useTenant();
  const tenantId = tenant.id;
  const assignable = useQuery(listAssignableAreasOptions({ path: { tenantId } }));
  // The second admin stands in for this one, so starts with the same departments of the club. Standard ones carry steps in processes.
  const ownDepartments = tenant.departments.filter((d) => !(d in standardDepartmentLabel));
  const users = useQuery(listUsersOptions({ path: { tenantId } }));
  const areas = useQuery(listAreasOptions({ path: { tenantId } }));
  const [creating, setCreating] = useState<"admin" | "account" | null>(null);
  const [issued, setIssued] = useState<UserWithTemporaryPassword | null>(null);

  const accounts = users.data?.filter((u) => u.active) ?? [];
  const activeAreas = areas.data?.filter((a) => a.active) ?? [];
  const needsSecondAdmin = users.isSuccess && accounts.filter((u) => u.admin).length < 2;

  return (
    <Stack spacing={4}>
      <Stack spacing={2}>
        <div>
          <Typography variant="h6" component="h3">
            Wer soll mitarbeiten?
          </Typography>
          <Typography color="textSecondary">
            Jede Person, die sich hier anmelden soll, braucht ein Konto. Was jemand darf, bestimmen die Ressorts, auch bei Admins. Aufgaben und Ämter sind in den zugeordneten Bereichen sichtbar. Einfache Mitglieder brauchen kein Konto.
          </Typography>
        </div>
        <ErrorAlert error={users.error} />
        {users.isPending && <CircularProgress />}
        <EntryList label="Konten" entries={accounts.map((u) => ({ key: u.id, title: u.displayName, text: u.admin ? "Admin" : undefined }))} />
        <Button variant={open ? "contained" : "outlined"} size="large" startIcon={<AddIcon />} onClick={() => setCreating("account")} sx={{ alignSelf: "flex-start" }}>
          Konto anlegen
        </Button>
        {needsSecondAdmin && (
          <Alert severity="info" sx={{ fontSize: "1rem" }}>
            Unser Rat: Legt einen zweiten Admin fest. Dann geht es auch weiter, wenn du einmal ausfällst.
            <br />
            <Button size="large" variant="outlined" sx={{ mt: 1.5 }} onClick={() => setCreating("admin")}>
              Zweiten Admin anlegen
            </Button>
          </Alert>
        )}
      </Stack>

      <Stack spacing={2.5}>
        <div>
          <Typography variant="h6" component="h3">
            Wer hat welches Amt?
          </Typography>
          <Typography color="textSecondary">Trage zu jedem Amt ein, wer es innehat und wer vertritt. Zur Auswahl stehen alle Personen mit Konto.</Typography>
        </div>
        {areas.isSuccess && activeAreas.length === 0 && (
          <>
            <Typography>Ämter gehören immer zu einem Bereich. Lege deshalb zuerst einen Bereich an.</Typography>
            <Button variant="outlined" size="large" onClick={onAreas} sx={{ alignSelf: "flex-start" }}>
              Zu den Bereichen
            </Button>
          </>
        )}
        {activeAreas.map((area) => (
          <AreaOffices key={area.id} area={area} />
        ))}
      </Stack>

      {creating && <UserDialog initialAdmin={creating === "admin"} initialDepartments={creating === "admin" ? ownDepartments : []} areas={assignable.data ?? []} onClose={() => setCreating(null)} onCreated={setIssued} />}
      {issued && <TemporaryPasswordDialog issued={{ ...issued.user, temporaryPassword: issued.temporaryPassword }} onClose={() => setIssued(null)} />}
    </Stack>
  );
}

function AreaOffices({ area }: { area: Area }) {
  const { id: tenantId } = useTenant();
  const offices = useQuery(listOfficesOptions({ path: { tenantId, areaId: area.id } }));
  const [editing, setEditing] = useState<Office | "new" | null>(null);

  return (
    <Stack spacing={1.5}>
      <Typography component="h4" sx={{ fontWeight: 600, fontSize: "1.1rem", overflowWrap: "anywhere" }}>
        {area.name}
      </Typography>
      <EntryList
        label={`Ämter in ${area.name}`}
        entries={(offices.data ?? []).map((office) => ({
          key: office.id,
          title: office.name,
          text: `Inhaber: ${office.holder?.displayName ?? "noch niemand"} · Vertretung: ${office.deputy?.displayName ?? "noch niemand"}`,
          action: (
            <Button size="large" aria-label={`${office.name} ändern`} onClick={() => setEditing(office)}>
              Ändern
            </Button>
          ),
        }))}
      />
      <Button variant="outlined" size="large" startIcon={<AddIcon />} aria-label={`Amt in ${area.name} hinzufügen`} onClick={() => setEditing("new")} sx={{ alignSelf: "flex-start" }}>
        Amt hinzufügen
      </Button>
      {editing && <OfficeDialog areaId={area.id} office={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </Stack>
  );
}
