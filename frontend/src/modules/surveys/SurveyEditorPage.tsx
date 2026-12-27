import AddIcon from "@mui/icons-material/Add";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate, useParams } from "@tanstack/react-router";
import { useRef, useState, type FormEvent } from "react";

import { dataWhileAllowed } from "../../api/errors";
import type { Department, Survey, SurveyItem, SurveyItemType, TargetGroup } from "../../api/gen";
import {
  createSurveyMutation,
  getSurveyOptions,
  getSurveyQueryKey,
  listSurveysQueryKey,
  updateSurveyMutation,
} from "../../api/gen/@tanstack/react-query.gen";
import { useMe, useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { departmentLabel, targetGroupLabel } from "../../shared/format";
import { LatestState } from "../../shared/LatestState";
import { PageHeader } from "../../shared/PageHeader";
import { useEditBase } from "../../shared/useEditBase";
import { describeItem, dropImpossibleTargets, duplicate, itemName, itemTypeLabel, maxItems, newItem } from "./form";
import { FormFiller } from "./FormFiller";
import { ItemEditor } from "./ItemEditor";

const allTargetGroups = Object.keys(targetGroupLabel) as TargetGroup[];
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
  const { id: tenantId, departments } = useTenant();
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

  const filled = (text: string) => text.trim() !== "";
  const formValid =
    items.some((i) => i.type !== "section") &&
    items.every((i) => filled(i.title) && (i.options ?? []).every((o) => filled(o.label)) && (i.statements ?? []).every((s) => filled(s.label)));
  const valid = filled(name) && filled(description) && department !== "" && targetGroups.length > 0 && formValid;

  return (
    <>
      <form onSubmit={submit} noValidate>
        <PageHeader title={base ? "Umfrage bearbeiten" : "Umfrage anlegen"} />
        <Stack spacing={2} sx={{ maxWidth: 800 }} inert={mutation.isPending}>
          <Card>
            <CardContent>
              <Stack spacing={2.5}>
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
                      {departmentLabel[d]}
                    </MenuItem>
                  ))}
                </TextField>
                <Autocomplete
                  multiple
                  options={allTargetGroups}
                  getOptionLabel={(g) => targetGroupLabel[g]}
                  value={targetGroups}
                  onChange={(_, selected) => setTargetGroups(selected)}
                  renderInput={(params) => <TextField {...params} label="Zielgruppen" required />}
                />
                <FormControlLabel
                  control={<Switch checked={mandatory} disabled={anonymous} onChange={(e) => setMandatory(e.target.checked)} />}
                  label="Teilnahme ist Pflicht"
                />
                <div>
                  <FormControlLabel
                    control={<Switch checked={anonymous} disabled={mandatory} onChange={(e) => setAnonymous(e.target.checked)} />}
                    label="Anonym"
                  />
                  <FormHelperText>
                    {anonymous
                      ? "Ohne Namen lässt sich nicht erkennen, wer noch fehlt oder mehrfach antwortet. Erinnerungen gehen an alle. Frag dann auch nicht nach Namen."
                      : "Wer antwortet, muss Name und E-Mail-Adresse angeben. Eine Umfrage mit Teilnahmepflicht kann nicht anonym sein."}
                  </FormHelperText>
                </div>
              </Stack>
            </CardContent>
          </Card>
          <Typography variant="h6" component="h2">
            Fragen
          </Typography>
          <Typography variant="body2" color="textSecondary">
            Ein Abschnitt beginnt eine neue Seite. Mit „Verzweigung“ legst du fest, welche Frage auf eine Antwort folgt.
          </Typography>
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
            <Button startIcon={<AddIcon />} disabled={items.length >= maxItems} onClick={(e) => setMenu(e.currentTarget)}>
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
                  {itemTypeLabel[type]}
                </MenuItem>
              ))}
            </Menu>
          </div>
          <ErrorAlert error={mutation.error} />
          {latest && (
            <LatestState
              fields={{
                Name: latest.name,
                Beschreibung: latest.description,
                Ressort: departmentLabel[latest.department],
                ...Object.fromEntries(latest.items.map((_, i) => [itemName(latest.items, i), describeItem(latest.items, i)])),
                Teilnahmepflicht: latest.mandatory ? "ja" : "nein",
                Anonym: latest.anonymous ? "ja" : "nein",
                Zielgruppen: latest.targetGroups.map((g) => targetGroupLabel[g]).join(", "),
              }}
            />
          )}
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            <Button type="submit" variant="contained" loading={mutation.isPending} disabled={!valid}>
              {latest ? "Trotzdem speichern" : "Speichern"}
            </Button>
            <Button disabled={!formValid} onClick={() => setPreview(true)}>
              Vorschau
            </Button>
            <Button onClick={() => void toList()}>Abbrechen</Button>
          </Stack>
        </Stack>
      </form>
      {/* Outside of the form, because React passes the submit event of the preview on to it. */}
      {preview && <Preview items={items} onClose={() => setPreview(false)} />}
    </>
  );
}

function Preview({ items, onClose }: { items: SurveyItem[]; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Vorschau</DialogTitle>
      <DialogContent>
        <FormFiller items={items} submitLabel="Vorschau beenden" onSubmit={onClose} />
      </DialogContent>
    </Dialog>
  );
}
