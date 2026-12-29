import AddIcon from "@mui/icons-material/Add";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PollOutlinedIcon from "@mui/icons-material/PollOutlined";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import type { Theme } from "@mui/material/styles";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Department, Survey, SurveyItem, SurveyItemType, TargetGroup } from "../../api/gen";
import {
  createSurveyMutation,
  getSurveyOptions,
  getSurveyQueryKey,
  listMembersOptions,
  listSurveysQueryKey,
  updateSurveyMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { canSeeMembers } from "../../features/members/access";
import { ActionBar } from "../../shared/ActionBar";
import { DialogHeader } from "../../shared/DialogHeader";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { useDepartments } from "../../features/departments/useDepartments";
import { targetGroupLabel } from "../../shared/format";
import { LatestState } from "../../shared/LatestState";
import { PageHeader } from "../../shared/PageHeader";
import { departmentsWith } from "../../shared/permissions";
import { TargetGroupPicker } from "../../shared/TargetGroupPicker";
import { useEditBase } from "../../shared/useEditBase";
import { describeItem, dropImpossibleTargets, duplicate, itemName, itemTypeLabel, maxItems, missingInItems, newItem } from "./form";
import { FormFiller } from "./FormFiller";
import { ItemEditor } from "./ItemEditor";
import { itemTypeIcon } from "./itemTypeIcon";
import { RuleSwitch } from "./RuleSwitch";

const itemTypes = Object.keys(itemTypeLabel) as SurveyItemType[];

export function NewSurveyPage() {
  return <SurveyEditor />;
}

export function EditSurveyPage() {
  const me = useMe();
  const { id: tenantId } = useTenant();
  const { surveyId } = useParams({ from: "/authed/vereine/$tenantId/umfragen/$surveyId/bearbeiten" });
  const query = useQuery(getSurveyOptions({ path: { tenantId, surveyId } }));
  const survey = dataWhileAllowed(query);

  if (!survey) {
    return query.isPending ? <CircularProgress /> : <ErrorAlert error={query.error} />;
  }
  if (survey.status !== "draft" || survey.responsible.id !== me.user.id) {
    return <Alert severity="info">Bearbeiten kann eine Umfrage nur die verantwortliche Person, und nur vor dem Start.</Alert>;
  }
  return <SurveyEditor key={survey.id} survey={survey} />;
}

function SurveyEditor({ survey }: { survey?: Survey }) {
  // Later refetches must not raise the version these inputs are based on.
  const [base] = useState(survey);
  const tenant = useTenant();
  const tenantId = tenant.id;
  const departments = departmentsWith(tenant, "surveys.create");
  const { nameOf } = useDepartments(tenantId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(base?.name ?? "");
  const [description, setDescription] = useState(base?.description ?? "");
  const [department, setDepartment] = useState<Department | "">(() => {
    const initial = base?.department ?? departments[0];
    return initial && departments.includes(initial) ? initial : "";
  });
  const [items, setItems] = useState<SurveyItem[]>(() => base?.items ?? [newItem("choice")]);
  const [mandatory, setMandatory] = useState(base?.mandatory ?? false);
  const [anonymous, setAnonymous] = useState(base?.anonymous ?? false);
  const [targetGroups, setTargetGroups] = useState<TargetGroup[]>(base?.targetGroups ?? []);
  const [targetsDropped, setTargetsDropped] = useState(false);
  const [preview, setPreview] = useState(false);
  const hasLivePreview = useMediaQuery((t: Theme) => t.breakpoints.up("lg"));
  const members = useQuery({ ...listMembersOptions({ path: { tenantId } }), enabled: canSeeMembers(tenant) });
  const invited = members.data?.filter((m) => m.active && m.targetGroups.some((g) => targetGroups.includes(g))).length;
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  const body = { name, description, department: department || undefined, items, mandatory, anonymous, targetGroups };
  const [initial] = useState(() => JSON.stringify(body));
  const saved = useRef(false);
  const isDirty = () => !saved.current && JSON.stringify(body) !== initial;
  useBlocker({
    shouldBlockFn: () => isDirty() && !window.confirm("Deine Änderungen sind noch nicht gespeichert. Seite trotzdem verlassen?"),
    enableBeforeUnload: isDirty,
  });

  const toList = () => navigate({ to: `/vereine/${tenantId}/umfragen` });
  const onSuccess = async (stored: Survey) => {
    saved.current = true;
    queryClient.setQueryData(getSurveyQueryKey({ path: { tenantId, surveyId: stored.id } }), stored);
    await queryClient.invalidateQueries({ queryKey: listSurveysQueryKey({ path: { tenantId } }) });
    await toList();
  };
  const create = useMutation({ ...createSurveyMutation(), onSuccess });
  const { version, latest, onError } = useEditBase(base, async () =>
    base && queryClient.fetchQuery({ ...getSurveyOptions({ path: { tenantId, surveyId: base.id } }), staleTime: 0 }),
  );
  const update = useMutation({ ...updateSurveyMutation(), onError, onSuccess });
  const mutation = base ? update : create;
  const formId = useId();
  const latestState = useRef<HTMLDivElement>(null);

  // Saving works from anywhere on the page, so what someone else saved may be out of sight.
  useEffect(() => {
    if (latest) {
      latestState.current?.scrollIntoView();
    }
  }, [latest]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!department) {
      return;
    }
    const input = { ...body, department };
    if (base) {
      update.mutate({ path: { tenantId, surveyId: base.id }, body: { ...input, version } });
    } else {
      create.mutate({ path: { tenantId }, body: input });
    }
  };

  const rearrange = (next: SurveyItem[]) => {
    const { items: cleaned, dropped } = dropImpossibleTargets(next);
    setItems(cleaned);
    setTargetsDropped(dropped);
  };
  const move = (i: number, by: -1 | 1) => {
    const item = items[i];
    if (item) {
      rearrange(items.toSpliced(i, 1).toSpliced(i + by, 0, item));
    }
  };

  const missingInForm = missingInItems(items);
  const missing =
    (!name.trim() && "Der Name fehlt noch.") ||
    (!description.trim() && "Die Beschreibung fehlt noch.") ||
    (!department && "Das Ressort fehlt noch.") ||
    (targetGroups.length === 0 && "Es fehlt noch eine Zielgruppe.") ||
    missingInForm;

  return (
    <>
      <PageHeader
        icon={<PollOutlinedIcon />}
        title={base ? "Umfrage bearbeiten" : "Umfrage anlegen"}
        description="Wird als Entwurf gespeichert. Eingeladen wird erst nach dem Start."
      />
      <ActionBar
        label="Speichern und Vorschau"
        title={name.trim() || "Neue Umfrage"}
        hint={missing || "Alles Nötige ist ausgefüllt."}
        busy={mutation.isPending}
        error={Boolean(mutation.error) && <ErrorAlert error={mutation.error} />}
      >
        <Button onClick={() => void toList()}>Abbrechen</Button>
        {!hasLivePreview && (
          <Button variant="outlined" startIcon={<VisibilityOutlinedIcon />} disabled={Boolean(missingInForm)} onClick={() => setPreview(true)}>
            Vorschau
          </Button>
        )}
        <Button type="submit" form={formId} variant="contained" loading={mutation.isPending} disabled={Boolean(missing)}>
          {latest ? "Trotzdem speichern" : "Speichern"}
        </Button>
      </ActionBar>
      <Box sx={{ display: "grid", gap: 3, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1fr) 360px" } }}>
        <form id={formId} onSubmit={submit} noValidate>
          <Stack spacing={2} inert={mutation.isPending} sx={{ "& :is(input, textarea, button, [role=combobox])": { scrollMarginTop: 180 } }}>
            {latest && (
              <Box ref={latestState} sx={{ scrollMarginTop: 220 }}>
                <LatestState
                  fields={{
                    Name: latest.name,
                    Beschreibung: latest.description,
                    Ressort: nameOf(latest.department),
                    ...Object.fromEntries(latest.items.map((_, i) => [itemName(latest.items, i), describeItem(latest.items, i)])),
                    Teilnahmepflicht: latest.mandatory ? "ja" : "nein",
                    Anonym: latest.anonymous ? "ja" : "nein",
                    Zielgruppen: latest.targetGroups.map((g) => targetGroupLabel[g]).join(", "),
                  }}
                />
              </Box>
            )}
            <Step number={1} title="Worum geht es?">
              <TextField
                label="Name"
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                helperText="Eindeutig, zum Beispiel: Anmeldung Weihnachtsfeier 2026"
                slotProps={{ htmlInput: { maxLength: 120 } }}
              />
              <TextField
                label="Beschreibung"
                required
                multiline
                minRows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                helperText="Nenne immer das Ziel: Was soll die Umfrage erreichen, und was passiert mit den Ergebnissen?"
                slotProps={{ htmlInput: { maxLength: 4000 } }}
              />
              <TextField select label="Ressort" required value={department} onChange={(e) => setDepartment(e.target.value as Department)}>
                {departments.map((d) => (
                  <MenuItem key={d} value={d}>
                    {nameOf(d)}
                  </MenuItem>
                ))}
              </TextField>
            </Step>
            <Step number={2} title="Wer wird gefragt?">
              <TargetGroupPicker label="Zielgruppen, mindestens eine" value={targetGroups} onChange={setTargetGroups} />
              {targetGroups.length > 0 && invited !== undefined && (
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }} role="status">
                  <GroupsOutlinedIcon fontSize="small" />
                  <Typography variant="body2">
                    {invited === 0
                      ? "In diesen Zielgruppen gibt es noch kein aktives Mitglied."
                      : `Zurzeit ${invited === 1 ? "1 aktives Mitglied" : `${invited} aktive Mitglieder`} in diesen Zielgruppen.`}
                  </Typography>
                </Stack>
              )}
            </Step>
            <Step number={3} title="Welche Regeln gelten?">
              <RuleSwitch
                icon={<TaskAltIcon />}
                label="Teilnahme ist Pflicht"
                text={anonymous ? "Geht nicht bei anonymen Umfragen." : "Du siehst, von wem noch eine Antwort fehlt. Die Frist beträgt mindestens 8 Tage."}
                checked={mandatory}
                disabled={anonymous}
                onChange={setMandatory}
              />
              <RuleSwitch
                icon={<VisibilityOffOutlinedIcon />}
                label="Anonym"
                text={
                  mandatory
                    ? "Geht nicht bei Teilnahmepflicht."
                    : anonymous
                      ? "Ohne Namen lässt sich nicht erkennen, wer noch fehlt oder mehrfach antwortet. Erinnerungen gehen an alle. Frag dann auch nicht nach Namen."
                      : "Aus: Wer antwortet, muss Name und E-Mail-Adresse angeben."
                }
                checked={anonymous}
                disabled={mandatory}
                onChange={setAnonymous}
              />
            </Step>
            <Box sx={{ pt: 2, px: 3 }}>
              <StepTitle number={4} title="Welche Fragen stellst du?" />
              <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
                Ein Abschnitt beginnt eine neue Seite. Mit „Verzweigung“ legst du fest, welche Frage auf eine Antwort folgt.
              </Typography>
            </Box>
            {items.map((item, i) => (
              <ItemEditor
                key={item.id}
                items={items}
                index={i}
                onChange={(changed) => setItems(items.with(i, changed))}
                onMove={(by) => move(i, by)}
                onDuplicate={() => rearrange(items.toSpliced(i + 1, 0, duplicate(item)))}
                onDelete={() => rearrange(items.toSpliced(i, 1))}
              />
            ))}
            {targetsDropped && (
              <Alert severity="warning" onClose={() => setTargetsDropped(false)}>
                Verzweigungen, die nach dieser Änderung zurück oder ins Leere führen würden, wurden entfernt. Bitte prüfe sie.
              </Alert>
            )}
            <div>
              <Button variant="outlined" startIcon={<AddIcon />} disabled={items.length >= maxItems} onClick={(e) => setMenu(e.currentTarget)}>
                Frage oder Abschnitt hinzufügen
              </Button>
              <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)}>
                {itemTypes.map((type) => (
                  <MenuItem
                    key={type}
                    onClick={() => {
                      setItems([...items, newItem(type)]);
                      setMenu(null);
                    }}
                  >
                    <ListItemIcon>{itemTypeIcon[type]}</ListItemIcon>
                    {itemTypeLabel[type]}
                  </MenuItem>
                ))}
              </Menu>
            </div>
          </Stack>
        </form>
        {hasLivePreview && <LivePreview items={items} />}
      </Box>
      {/* Outside of the form, because React passes the submit event of the preview on to it. */}
      {preview && <Preview items={items} onClose={() => setPreview(false)} />}
    </>
  );
}

function Preview({ items, onClose }: { items: SurveyItem[]; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogHeader icon={<VisibilityOutlinedIcon />} title="Vorschau" subtitle="So sehen es die Mitglieder. Es wird nichts gespeichert." />
      <DialogContent sx={{ py: 3 }}>
        <FormFiller items={items} embedded submitLabel="Vorschau beenden" onSubmit={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function LivePreview({ items }: { items: SurveyItem[] }) {
  const [round, setRound] = useState(0);
  return (
    <Box component="aside" aria-label="Vorschau" sx={{ position: "sticky", top: 96, maxHeight: "calc(100dvh - 120px)", overflowY: "auto", borderRadius: "14px", border: 1, borderColor: "divider" }}>
      <Box data-color-scheme="dark" sx={{ px: 2.5, py: 2, bgcolor: "AppBar.defaultBg", color: "text.primary", borderBottom: 3, borderColor: "secondary.main" }}>
        <Typography variant="overline" component="h2" sx={{ color: "secondary.main", lineHeight: 1.6 }}>
          Vorschau
        </Typography>
        <Typography variant="body2" color="textSecondary">
          So sehen es die Mitglieder. Probier es aus, es wird nichts gespeichert.
        </Typography>
      </Box>
      <Box sx={{ p: 2 }}>
        <FormFiller key={round} items={items} embedded submitLabel="Von vorn" onSubmit={() => setRound(round + 1)} />
      </Box>
    </Box>
  );
}

function StepTitle({ number, title }: { number: number; title: string }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
      <Box
        aria-hidden
        sx={{
          width: 28,
          height: 28,
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          bgcolor: "secondary.main",
          color: "secondary.contrastText",
          fontWeight: 700,
          fontSize: "0.85rem",
        }}
      >
        {number}
      </Box>
      <Typography variant="h6" component="h2">
        {title}
      </Typography>
    </Stack>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={2.5}>
          <StepTitle number={number} title={title} />
          {children}
        </Stack>
      </CardContent>
    </Card>
  );
}
