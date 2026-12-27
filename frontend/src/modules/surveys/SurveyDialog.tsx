import AddIcon from "@mui/icons-material/Add";
import DeleteOutlinedIcon from "@mui/icons-material/DeleteOutlined";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { Department, Survey, TargetGroup } from "../../api/gen";
import { createSurveyMutation, getSurveyOptions, listSurveysQueryKey, updateSurveyMutation } from "../../api/gen/@tanstack/react-query.gen";
import { useTenant } from "../../features/auth/session";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { departmentLabel, targetGroupLabel } from "../../shared/format";
import { LatestState } from "../../shared/LatestState";
import { useEditBase } from "../../shared/useEditBase";

const allTargetGroups = Object.keys(targetGroupLabel) as TargetGroup[];

export function SurveyDialog({ survey, onClose }: { survey?: Survey; onClose: () => void }) {
  const { id: tenantId, departments } = useTenant();
  const queryClient = useQueryClient();
  const [name, setName] = useState(survey?.name ?? "");
  const [description, setDescription] = useState(survey?.description ?? "");
  const [department, setDepartment] = useState<Department | "">(() => {
    const initial = survey?.department ?? departments[0];
    return initial && departments.includes(initial) ? initial : "";
  });
  const [options, setOptions] = useState(survey?.options.map((o) => o.label) ?? ["", ""]);
  const [multipleChoice, setMultipleChoice] = useState(survey?.multipleChoice ?? false);
  const [mandatory, setMandatory] = useState(survey?.mandatory ?? false);
  const [anonymous, setAnonymous] = useState(survey?.anonymous ?? false);
  const [targetGroups, setTargetGroups] = useState<TargetGroup[]>(survey?.targetGroups ?? []);

  const onSuccess = async () => {
    await queryClient.invalidateQueries({ queryKey: listSurveysQueryKey({ path: { tenantId } }) });
    onClose();
  };
  const create = useMutation({ ...createSurveyMutation(), onSuccess });
  const { version, latest, onError } = useEditBase(survey, async () =>
    survey && queryClient.fetchQuery({ ...getSurveyOptions({ path: { tenantId, surveyId: survey.id } }), staleTime: 0 }),
  );
  const update = useMutation({ ...updateSurveyMutation(), onError, onSuccess });
  const mutation = survey ? update : create;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!department) {
      return;
    }
    const body = { name, description, department, options, multipleChoice, mandatory, anonymous, targetGroups };
    if (survey) {
      update.mutate({ path: { tenantId, surveyId: survey.id }, body: { ...body, version } });
    } else {
      create.mutate({ path: { tenantId }, body });
    }
  };

  const valid =
    name.trim() !== "" && description.trim() !== "" && department !== "" && targetGroups.length > 0 && options.every((o) => o.trim() !== "");

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate>
        <DialogTitle>{survey ? "Umfrage bearbeiten" : "Umfrage anlegen"}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <ErrorAlert error={mutation.error} />
            {latest && (
              <LatestState
                fields={{
                  Name: latest.name,
                  Beschreibung: latest.description,
                  Ressort: departmentLabel[latest.department],
                  Antwortoptionen: latest.options.map((o) => o.label).join(", "),
                  "Mehrere Antworten": latest.multipleChoice ? "ja" : "nein",
                  Teilnahmepflicht: latest.mandatory ? "ja" : "nein",
                  Anonym: latest.anonymous ? "ja" : "nein",
                  Zielgruppen: latest.targetGroups.map((g) => targetGroupLabel[g]).join(", "),
                }}
              />
            )}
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
            {options.map((option, i) => (
              <Stack key={i} direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <TextField
                  label={`Antwortoption ${i + 1}`}
                  required
                  fullWidth
                  value={option}
                  onChange={(e) => setOptions(options.with(i, e.target.value))}
                  slotProps={{ htmlInput: { maxLength: 200 } }}
                />
                <IconButton
                  aria-label={`Antwortoption ${i + 1} entfernen`}
                  disabled={options.length <= 2}
                  onClick={() => setOptions(options.toSpliced(i, 1))}
                >
                  <DeleteOutlinedIcon />
                </IconButton>
              </Stack>
            ))}
            <Button startIcon={<AddIcon />} disabled={options.length >= 50} onClick={() => setOptions([...options, ""])} sx={{ alignSelf: "flex-start" }}>
              Antwortoption hinzufügen
            </Button>
            <FormControlLabel
              control={<Switch checked={multipleChoice} onChange={(e) => setMultipleChoice(e.target.checked)} />}
              label="Mehrere Antworten möglich"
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
                  ? "Ohne Namen lässt sich nicht erkennen, wer noch fehlt oder mehrfach antwortet. Erinnerungen gehen an alle."
                  : "Wer antwortet, muss Name und E-Mail-Adresse angeben. Eine Umfrage mit Teilnahmepflicht kann nicht anonym sein."}
              </FormHelperText>
            </div>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" variant="contained" loading={mutation.isPending} disabled={!valid}>
            {latest ? "Trotzdem speichern" : "Speichern"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
