import ExtensionOutlinedIcon from "@mui/icons-material/ExtensionOutlined";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";

import type { ManagedTenant } from "../../api/gen";
import { listTenantAppFunctionsOptions, listTenantsOptions, updateTenantAppFunctionMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { PageHeader } from "../../shared/PageHeader";

export function TenantAppFunctionsPage() {
  const { verein } = useSearch({ from: "/authed/betrieb/app-funktionen" });
  const navigate = useNavigate();
  const tenants = useQuery(listTenantsOptions());
  const only = tenants.data?.length === 1 ? tenants.data[0] : undefined;
  const tenant = verein === undefined ? only : tenants.data?.find((t) => t.id === verein);
  const hint = verein === undefined ? "Wähle zuerst einen Verein aus." : "Diesen Verein gibt es nicht. Wähle einen anderen aus.";

  return (
    <>
      <PageHeader
        icon={<ExtensionOutlinedIcon />}
        title="App-Funktionen"
        description="App-Funktionen sind größere Teile der App, zum Beispiel Umfragen. Lege hier fest, welche ein Verein nutzen kann."
      />
      <Stack spacing={3}>
        <ErrorAlert error={tenants.error} />
        {tenants.isPending && <CircularProgress />}
        {tenants.data && (
          <TextField
            select
            label="Verein"
            value={tenant?.id ?? ""}
            onChange={(e) => void navigate({ to: "/betrieb/app-funktionen", search: { verein: e.target.value } })}
            helperText={tenant ? undefined : hint}
            sx={{ maxWidth: 480 }}
          >
            {tenants.data.map((t) => (
              <MenuItem key={t.id} value={t.id}>
                {t.active ? t.name : `${t.name} (gesperrt)`}
              </MenuItem>
            ))}
          </TextField>
        )}
        {tenant && <AppFunctionSwitches key={tenant.id} tenant={tenant} />}
      </Stack>
    </>
  );
}

function AppFunctionSwitches({ tenant }: { tenant: ManagedTenant }) {
  const path = { tenantId: tenant.id };
  const queryClient = useQueryClient();
  const appFunctions = useQuery(listTenantAppFunctionsOptions({ path }));
  const update = useMutation({
    ...updateTenantAppFunctionMutation(),
    // The operator may be a member, so the own session and navigation can change too.
    onSuccess: () => queryClient.invalidateQueries(),
  });

  return (
    <Stack spacing={2}>
      <ErrorAlert error={appFunctions.error ?? update.error} />
      {appFunctions.isPending && <CircularProgress />}
      {appFunctions.data && (
        <>
          <Card>
            <List>
              {appFunctions.data.map((m) => (
                <ListItem
                  key={m.key}
                  secondaryAction={
                    <Switch
                      edge="end"
                      checked={m.enabled}
                      disabled={update.isPending}
                      onChange={(e) => update.mutate({ path: { ...path, appFunctionKey: m.key }, body: { enabled: e.target.checked } })}
                      slotProps={{ input: { "aria-label": `${m.name} für ${tenant.name}` } }}
                    />
                  }
                >
                  <ListItemText primary={m.name} secondary={m.description} />
                </ListItem>
              ))}
            </List>
          </Card>
          <Typography variant="body2" color="textSecondary">
            Änderungen gelten sofort. Beim Ausschalten bleiben die Daten erhalten.
          </Typography>
        </>
      )}
    </Stack>
  );
}
