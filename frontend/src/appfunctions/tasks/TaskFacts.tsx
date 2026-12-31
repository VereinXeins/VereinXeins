import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { errorMessage } from "../../api/errors";
import type { TaskArea, TaskDetail, TaskPerson } from "../../api/gen";
import { listAreasOptions, listTaskAssigneesOptions, listTaskOfficesOptions } from "../../api/gen/@tanstack/react-query.gen";
import { ErrorAlert } from "../../shared/ErrorAlert";
import { formatDate, formatDateTime } from "../../shared/format";
import { same, useField } from "./changes";
import { DueDate } from "./DueDate";
import { DueInput } from "./DueInput";
import { FieldProblem } from "./FieldProblem";
import { inChargeLabel, isClosed, isOverdue, priorityLabel } from "./labels";
import { isSamePerson, offered, type People } from "./people";
import { useAssigneeOptions } from "./queries";
import { useTaskSpace } from "./space";
import { StatusChip } from "./StatusChip";
import { StatusPanel } from "./StatusPanel";
import { AreaSelect, PeopleFields, PrioritySelect } from "./TaskFields";
import { useColumns } from "./useColumns";

type Props = {
  detail: TaskDetail;
  /** The task can no longer be read, and is only shown for the sake of unsaved inputs. */
  gone: boolean;
};

/** Everything about a task that is chosen instead of written. */
export function TaskFacts({ detail, gone }: Props) {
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
      <Fields detail={detail} gone={gone} />
      <Fact label="Angelegt">
        {isPrivate ? "" : `${createdBy.displayName}, `}
        {formatDateTime(createdAt)}
      </Fact>
      {closedAt && <Fact label={names[task.status]}>{formatDateTime(closedAt)}</Fact>}
    </Box>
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

// Without the right to edit every field turns into text, except for those with an input that is not saved.
function Fields({ detail, gone }: Props) {
  const { task } = detail;
  const { canEdit } = task;
  const { tenantId = "", isPrivate } = useTaskSpace();
  const queryClient = useQueryClient();
  const [couldEdit, setCouldEdit] = useState(canEdit);
  if (canEdit && !couldEdit) {
    setCouldEdit(true);
  }
  const areas = useQuery({ ...listAreasOptions({ path: { tenantId } }), enabled: !isPrivate && canEdit });
  const { offices, assignees } = useAssigneeOptions(isPrivate || !couldEdit ? undefined : task.area.id);
  const place = useField(detail, ["areaId", "inCharge", "deputyId"], offices.data);
  const priority = useField(detail, ["priority"]);
  const people: People = { ...place.value.inCharge, deputyId: place.value.deputyId };
  // Who manages all tasks also changes those of areas that are not their own.
  const areaOptions: TaskArea[] = [...(areas.data?.some((a) => a.id === task.area.id) ? [] : [task.area]), ...(areas.data?.filter((a) => a.active || a.id === task.area.id) ?? [])];

  // Another area can lack who takes care of the task. Then the person decides first.
  const [move, setMove] = useState<{ area: TaskArea; kept?: People; error?: unknown }>();

  const save = ({ deputyId, ...inCharge }: People, areaId = place.value.areaId) => {
    const change = { areaId, inCharge, deputyId };
    (isSamePerson({ ...inCharge, deputyId }) ? place.edit : place.save)(change);
  };
  const saveMove = (area: TaskArea, kept: People) => {
    setMove(undefined);
    save(kept, area.id);
  };
  const chooseArea = async (area: TaskArea) => {
    if (area.id === task.area.id) {
      setMove(undefined);
      place.save({ areaId: area.id });
      return;
    }
    setMove({ area });
    try {
      const [thereOffices, thereAssignees] = await Promise.all([
        queryClient.fetchQuery(listTaskOfficesOptions({ path: { tenantId }, query: { areaId: area.id } })),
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
  const choosesPeople = canEdit || place.changed || moving;
  const handedOver = couldEdit && !canEdit && !gone;
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The select that had the focus is gone.
    if (handedOver && !choosesPeople && document.activeElement === document.body) {
      notice.current?.focus();
    }
  }, [handedOver, choosesPeople]);
  const placeProblem = <FieldProblem field={place} canEdit={canEdit} show={(now) => [now.task.area.name, inChargeLabel(now.task), now.task.deputy && `Vertretung ${now.task.deputy.displayName}`].filter(Boolean).join(", ")} />;

  return (
    <>
      {!isPrivate && (
        <>
          <ErrorAlert error={canEdit && (offices.error ?? assignees.error)} />
          {choosesPeople && offices.data && assignees.data ? (
            <Box inert={moving || !canEdit} data-unsaved={place.changed && !moving ? "Zuständig" : undefined} sx={{ display: "contents" }}>
              <PeopleFields size="small" people={people} offices={offices.data} persons={assignees.data} task={task} onChange={(chosen) => save(chosen)} />
            </Box>
          ) : (
            <InCharge detail={detail} />
          )}
          {!moving && placeProblem}
          {handedOver && (
            <Alert ref={notice} tabIndex={-1} severity="info" sx={{ gridColumn: "1 / -1" }}>
              Die Aufgabe ist übergeben. Du kannst sie nicht mehr bearbeiten.
            </Alert>
          )}
        </>
      )}
      <DueField detail={detail} />
      {canEdit || priority.changed ? (
        <Box inert={!canEdit} data-unsaved={priority.changed ? "Priorität" : undefined}>
          <PrioritySelect size="small" priority={priority.value.priority} onChange={(value) => priority.save({ priority: value })} />
        </Box>
      ) : (
        <Fact label="Priorität">{priorityLabel[task.priority]}</Fact>
      )}
      <FieldProblem field={priority} canEdit={canEdit} show={(now) => priorityLabel[now.task.priority]} />
      {!isPrivate && (
        <>
          <ErrorAlert error={canEdit && areas.error} />
          {(canEdit || moving) && areas.data ? (
            <Box inert={!canEdit} data-unsaved={moving ? "Bereich" : undefined}>
              <AreaSelect size="small" areas={areaOptions} areaId={move?.area.id ?? place.value.areaId} onChange={(area) => void chooseArea(area)} />
            </Box>
          ) : (
            <Fact label="Bereich">{task.area.name}</Fact>
          )}
          {move && (move.kept || !!move.error) && (
            <Alert severity="warning" sx={{ gridColumn: "1 / -1" }}>
              {move.kept ? `Nicht im Bereich ${move.area.name}: ${lost?.join(", ")}. Das entfällt beim Wechsel.` : errorMessage(move.error)}
              <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: "wrap", mt: 1 }}>
                {canEdit && (
                  <Button size="small" variant="outlined" onClick={() => (move.kept ? saveMove(move.area, move.kept) : void chooseArea(move.area))}>
                    {move.kept ? "Trotzdem wechseln" : "Noch einmal versuchen"}
                  </Button>
                )}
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
  // A date passes through others while it is typed in, for example the year 2 on the way to 2027, or while the wheels on
  // a phone are turned. It is saved when the field is left. Only a click in the calendar of a computer is final at once.
  const passing = useRef(true);
  const [incomplete, setIncomplete] = useState(false);

  const finish = (input: HTMLInputElement) => {
    passing.current = true;
    setIncomplete(!input.validity.valid);
    if (input.validity.valid) {
      field.leave();
    }
  };

  // On phones half a row is too short to say since when it is overdue.
  const row = isOverdue(task) ? { gridColumn: "1 / -1" } : undefined;

  if (!task.canEdit && !field.changed) {
    return (
      <Box sx={row}>
        <Fact label="Frist">
          <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
            <span>{task.dueDate ? formatDate(task.dueDate) : "ohne Frist"}</span>
            {isOverdue(task) && <DueDate task={task} />}
          </Stack>
        </Fact>
      </Box>
    );
  }
  return (
    <>
      <Box data-unsaved={field.changed || incomplete ? "Frist" : undefined} sx={row}>
        <DueInput
          size="small"
          value={field.value.dueDate ?? ""}
          incomplete={incomplete}
          readOnly={!task.canEdit}
          onPointerDown={(e) => (passing.current = e.pointerType !== "mouse")}
          onKeyDown={(e) => {
            passing.current = true;
            if (e.key === "Enter") {
              finish(e.target as HTMLInputElement);
            }
          }}
          onChange={(e) => {
            const input = e.target as HTMLInputElement;
            const change = { dueDate: input.value || undefined };
            setIncomplete(false);
            (passing.current || !input.validity.valid ? field.edit : field.save)(change);
          }}
          onBlur={(e) => finish(e.target as HTMLInputElement)}
        />
        {isOverdue(task) && !field.changed && (
          <Box sx={{ mt: 0.75 }}>
            <DueDate task={task} />
          </Box>
        )}
      </Box>
      <FieldProblem field={field} canEdit={task.canEdit} show={(now) => (now.task.dueDate ? formatDate(now.task.dueDate) : "ohne Frist")} />
    </>
  );
}
