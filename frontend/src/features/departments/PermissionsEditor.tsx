import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { DepartmentDetail, PermissionInfo } from "../../api/gen";
import { getDepartmentOptions, setDepartmentPermissionsMutation } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";
import { useTenant } from "../auth/session";
import { PermissionChecklist } from "./PermissionChecklist";
import { standardOf } from "./suggestions";

type Props = { detail: DepartmentDetail; catalog: PermissionInfo[]; onClose?: () => void };

/** With onClose the editor sits in a dialog that closes after saving. */
export function PermissionsEditor({ detail, catalog, onClose }: Props) {
  const { id: tenantId } = useTenant();
  const queryClient = useQueryClient();
  const path = { tenantId, department: detail.department.key };
  // The ticks replace the whole list, so they keep the version they started from: the page may reload underneath them.
  const [draft, setDraft] = useState<{ base: number; permissions: string[] }>();
  const edit = (permissions: string[]) => setDraft((d) => ({ base: d?.base ?? detail.department.version, permissions }));
  const value = draft?.permissions ?? detail.permissions;
  const names = (keys: string[]) => catalog.filter((p) => keys.includes(p.key)).map((p) => p.name);

  const saved = { version: draft?.base ?? detail.department.version, permissions: detail.permissions };
  const { version, latest, onError, forget } = useEditBase(saved, async () => {
    const now = await queryClient.fetchQuery({ ...getDepartmentOptions({ path }), staleTime: 0 });
    return { version: now.department.version, permissions: now.permissions };
  });
  const save = useMutation({
    ...setDepartmentPermissionsMutation(),
    onError,
    // The own permissions may have changed with it, and with them what the menu offers.
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      setDraft(undefined);
      forget();
      onClose?.();
    },
  });

  const discard = () => {
    setDraft(undefined);
    forget();
    save.reset();
  };

  const standard = detail.department.standard ? standardOf(catalog, detail.department.key) : undefined;
  const differing = standard ? catalog.filter((p) => value.includes(p.key) !== standard.includes(p.key)).length : 0;
  const changed = value.length !== detail.permissions.length || value.some((k) => !detail.permissions.includes(k));

  return (
      <Stack spacing={2.5}>
        <Typography color="textSecondary">
          Wer in diesem Ressort ist, darf, was hier angehakt ist. Das gilt auch für Admins: Sie verwalten Konten, Ressorts und Rechte, alles andere dürfen sie nur über ihre Ressorts.
        </Typography>
        {standard && (
          <Stack direction="row" useFlexGap sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
            <Typography role="status">{differing === 0 ? "Entspricht unserem Standard." : `Weicht in ${differing === 1 ? "einem Recht" : `${differing} Rechten`} von unserem Standard ab.`}</Typography>
            <Button size="small" disabled={differing === 0} onClick={() => edit(standard)}>
              Auf Standard zurücksetzen
            </Button>
          </Stack>
        )}
        <PermissionChecklist catalog={catalog} value={value} onChange={edit} standard={standard} />
        <ErrorAlert error={save.error} />
        {latest && <LatestState fields={{ Rechte: names(latest.permissions).join(", ") || "keine" }} />}
        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          {onClose ? (
            <Button onClick={onClose} disabled={save.isPending}>
              Abbrechen
            </Button>
          ) : (
            (changed || latest) && (
              <Button onClick={discard} disabled={save.isPending}>
                Verwerfen
              </Button>
            )
          )}
          <Button variant="contained" disabled={!changed && !latest} loading={save.isPending} onClick={() => save.mutate({ path, body: { version, permissions: value } })}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </Stack>
      </Stack>
  );
}
