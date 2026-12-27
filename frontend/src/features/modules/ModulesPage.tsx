import ExtensionOutlinedIcon from "@mui/icons-material/ExtensionOutlined";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { listModulesOptions, listModulesQueryKey, updateModuleMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { PageHeader } from "../../shared/PageHeader";
import { meQueryKey, useTenant } from "../auth/session";

export function ModulesPage() {
  const { id: tenantId, name } = useTenant();
  const queryClient = useQueryClient();
  const modules = useQuery(listModulesOptions({ path: { tenantId } }));
  const update = useMutation({
    ...updateModuleMutation(),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: listModulesQueryKey({ path: { tenantId } }) }),
        queryClient.invalidateQueries({ queryKey: meQueryKey }),
      ]),
  });

  return (
    <>
      <PageHeader icon={<ExtensionOutlinedIcon />} title="Module" description={`Was ${name} zusätzlich nutzt. Beim Ausschalten bleiben die Daten erhalten.`} />
      <Stack spacing={2}>
        <ErrorAlert error={modules.error ?? update.error} />
        {modules.isPending && <CircularProgress />}
        {modules.data && (
          <Card>
            <List>
              {modules.data.map((m) => (
                <ListItem
                  key={m.key}
                  secondaryAction={
                    <Switch
                      edge="end"
                      checked={m.enabled}
                      disabled={update.isPending}
                      onChange={(e) => update.mutate({ path: { tenantId, moduleKey: m.key }, body: { enabled: e.target.checked } })}
                      slotProps={{ input: { "aria-label": m.name } }}
                    />
                  }
                >
                  <ListItemText primary={m.name} secondary={m.description} />
                </ListItem>
              ))}
            </List>
          </Card>
        )}
      </Stack>
    </>
  );
}
