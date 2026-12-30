import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";

import { errorMessage } from "../../api/errors";
import type { Area, TaskDetail, TaskPerson } from "../../api/gen";
import { listAreasOptions, listOfficesOptions, listTaskAssigneesOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate, formatDateTime } from "../../shared/format";
import { same, useField } from "./changes";
import { DueDate } from "./DueDate";
import { FieldProblem } from "./FieldProblem";
import { inChargeLabel, isClosed, isOverdue, priorityLabel } from "./labels";
import { isSamePerson, offered, type People } from "./people";
import { useAssigneeOptions } from "./queries";
import { useTaskSpace } from "./space";
import { StatusChip } from "./StatusChip";
import { StatusPanel } from "./StatusPanel";
import { AreaSelect, PeopleFields, PrioritySelect } from "./TaskFields";
import { useColumns } from "./useColumns";

/** Everything about a task that is chosen instead of written. */
export function TaskFacts({ detail }: { detail: TaskDetail }) {
  const { isPrivate } = useTaskSpace();
  const { task, createdBy, createdAt, closedAt } = detail;
  const { names } = useColumns();

  return (
    <Box component="section" aria-label="Eckdaten" sx={{ display: "grid", alignItems: "start", gap: 2, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "minmax(0, 1fr)" } }}>
      {!task.canEdit && (
        <Fact label="Status">
          <StatusChip status={task.status} />
        </Fact>
      )}
      <StatusPanel task={task} />
      {task.canEdit ? <Fields detail={detail} /> : <ReadOnly detail={detail} />}
      <Fact label="Angelegt">
        {isPrivate ? "" : `${createdBy.displayName}, `}
        {formatDateTime(createdAt)}
      </Fact>
      {closedAt && <Fact label={names[task.status]}>{formatDateTime(closedAt)}</Fact>}
    </Box>
  );
}

function ReadOnly({ detail: { task } }: { detail: TaskDetail }) {
  const { isPrivate } = useTaskSpace();
  return (
    <>
      {!isPrivate && <InCharge detail={{ task }} />}
      <Fact label="Frist">
        <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <span>{task.dueDate ? formatDate(task.dueDate) : "ohne Frist"}</span>
          {isOverdue(task) && <DueDate task={task} />}
        </Stack>
      </Fact>
      <Fact label="Priorität">{priorityLabel[task.priority]}</Fact>
      {!isPrivate && <Fact label="Bereich">{task.area.name}</Fact>}
    </>
  );
}

function InCharge({ detail: { task } }: { detail: Pick<TaskDetail, "task"> }) {
  return (
    <>
      <Fact label="Zuständig">{inChargeLabel(task)}</Fact>
      {!(task.officeInCharge && isClosed(task.status)) && <Fact label="Vertretung">{personName(task.deputy)}</Fact>}
    </>
  );
}

const personName = (person: TaskPerson | undefined) => (person ? `${person.displayName}${person.hasAccess ? "" : " (kein Zugang mehr zum Bereich)"}` : "niemand");

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box component="dl" sx={{ m: 0 }}>
      <Typography component="dt" variant="caption" color="textSecondary">
        {label}
      </Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: "anywhere" }}>
        {children}
      </Typography>
    </Box>
  );
}

function Fields({ detail }: { detail: TaskDetail }) {
  const { task } = detail;
  const { tenantId = "", isPrivate } = useTaskSpace();
  const queryClient = useQueryClient();
  const areas = useQuery({ ...listAreasOptions({ path: { tenantId } }), enabled: !isPrivate });
  const { offices, assignees } = useAssigneeOptions(isPrivate ? undefined : task.area.id);
  const place = useField(detail, ["areaId", "inCharge", "deputyId"], offices.data);
  const priority = useField(detail, ["priority"]);
  const people: People = { ...place.value.inCharge, deputyId: place.value.deputyId };

  // Another area can lack who takes care of the task. Then the person decides first.
  const [move, setMove] = useState<{ area: Area; kept?: People; error?: unknown }>();

  const save = ({ deputyId, ...inCharge }: People, areaId = place.value.areaId) => {
    const change = { areaId, inCharge, deputyId };
    (isSamePerson({ ...inCharge, deputyId }) ? place.edit : place.save)(change);
  };
  const saveMove = (area: Area, kept: People) => {
    setMove(undefined);
    save(kept, area.id);
  };
  const chooseArea = async (area: Area) => {
    if (area.id === task.area.id) {
      setMove(undefined);
      place.save({ areaId: area.id });
      return;
    }
    setMove({ area });
    try {
      const [thereOffices, thereAssignees] = await Promise.all([
        queryClient.fetchQuery(listOfficesOptions({ path: { tenantId, areaId: area.id } })),
        queryClient.fetchQuery(listTaskAssigneesOptions({ path: { tenantId }, query: { areaId: area.id } })),
      ]);
      const kept = offered(people, thereOffices, thereAssignees);
      if (same(kept, people)) {
        saveMove(area, people);
      } else {
        setMove({ area, kept });
      }
    } catch (error) {
      setMove({ area, error });
    }
  };

  const nameOf = (id: number | undefined) => [...(assignees.data ?? []), task.responsible, task.deputy].find((p) => p?.id === id)?.displayName;
  const lost = move?.kept && [
    people.officeId !== move.kept.officeId && `Amt ${task.office?.id === people.officeId ? task.office?.name : offices.data?.find((o) => o.id === people.officeId)?.name}`,
    people.responsibleId !== move.kept.responsibleId && nameOf(people.responsibleId),
    people.deputyId !== move.kept.deputyId && nameOf(people.deputyId),
  ].filter(Boolean);

  const moving = move !== undefined || place.value.areaId !== task.area.id;
  const placeProblem = <FieldProblem field={place} show={(now) => [now.task.area.name, inChargeLabel(now.task), now.task.deputy && `Vertretung ${now.task.deputy.displayName}`].filter(Boolean).join(", ")} />;

  return (
    <>
      {!isPrivate && (
        <>
          <ErrorAlert error={offices.error ?? assignees.error} />
          {offices.data && assignees.data ? (
            <Box inert={moving} data-unsaved={place.changed && !moving ? "Zuständig" : undefined} sx={{ display: "contents" }}>
              <PeopleFields size="small" people={people} offices={offices.data} persons={assignees.data} task={task} onChange={(chosen) => save(chosen)} />
            </Box>
          ) : (
            <InCharge detail={detail} />
          )}
          {!moving && placeProblem}
        </>
      )}
      <DueField detail={detail} />
      <Box data-unsaved={priority.changed ? "Priorität" : undefined}>
        <PrioritySelect size="small" priority={priority.value.priority} onChange={(value) => priority.save({ priority: value })} />
      </Box>
      <FieldProblem field={priority} show={(now) => priorityLabel[now.task.priority]} />
      {!isPrivate && (
        <>
          <ErrorAlert error={areas.error} />
          {areas.data ? (
            <Box data-unsaved={moving ? "Bereich" : undefined}>
              <AreaSelect size="small" areas={areas.data.filter((a) => a.active || a.id === task.area.id)} areaId={move?.area.id ?? place.value.areaId} onChange={(area) => void chooseArea(area)} />
            </Box>
          ) : (
            <Fact label="Bereich">{task.area.name}</Fact>
          )}
          {move && (move.kept || !!move.error) && (
            <Alert severity="warning" sx={{ gridColumn: "1 / -1" }}>
              {move.kept ? `Nicht im Bereich ${move.area.name}: ${lost?.join(", ")}. Das entfällt beim Wechsel.` : errorMessage(move.error)}
              <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap", mt: 1 }}>
                <Button size="small" variant="outlined" onClick={() => (move.kept ? saveMove(move.area, move.kept) : void chooseArea(move.area))}>
                  {move.kept ? "Trotzdem wechseln" : "Noch einmal versuchen"}
                </Button>
                <Button size="small" color="inherit" onClick={() => setMove(undefined)}>
                  Abbrechen
                </Button>
              </Stack>
            </Alert>
          )}
          {moving && placeProblem}
        </>
      )}
    </>
  );
}

function DueField({ detail }: { detail: TaskDetail }) {
  const { task } = detail;
  const field = useField(detail, ["dueDate"]);
  // A date that is typed in passes through others, for example the year 2 on the way to 2027.
  const typing = useRef(false);
  const [incomplete, setIncomplete] = useState(false);

  const finish = (input: HTMLInputElement) => {
    typing.current = false;
    if (input.validity.valid) {
      field.leave();
    } else {
      setIncomplete(true);
    }
  };

  return (
    <>
      <Box data-unsaved={field.changed || incomplete ? "Frist" : undefined}>
        <TextField
          fullWidth
          size="small"
          type="date"
          label="Frist"
          value={field.value.dueDate ?? ""}
          error={incomplete}
          helperText={incomplete && "Bitte Tag, Monat und das Jahr mit vier Stellen angeben."}
          onPointerDown={() => (typing.current = false)}
          onKeyDown={(e) => {
            typing.current = e.key !== "Enter";
            if (e.key === "Enter") {
              finish(e.target as HTMLInputElement);
            }
          }}
          onChange={(e) => {
            const input = e.target as HTMLInputElement;
            const change = { dueDate: input.value || undefined };
            setIncomplete(false);
            (typing.current || !input.validity.valid ? field.edit : field.save)(change);
          }}
          onBlur={(e) => finish(e.target as HTMLInputElement)}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: "2000-01-01", max: "9999-12-31" } }}
        />
        {isOverdue(task) && !field.changed && (
          <Box sx={{ mt: 0.75 }}>
            <DueDate task={task} />
          </Box>
        )}
      </Box>
      <FieldProblem field={field} show={(now) => (now.task.dueDate ? formatDate(now.task.dueDate) : "ohne Frist")} />
    </>
  );
}
