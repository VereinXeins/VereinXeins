import type { Task, TaskOfficeOption, UserRef } from "../../api/gen";
import type { Assignee } from "./AssigneeSelect";

/** Who is in charge, as it is stored. With both an office and a person, the person counts. */
export type People = { officeId?: number; responsibleId?: number; deputyId?: number };

const find = <T extends { id: number }>(all: T[], id: number | undefined) => all.find((entry) => entry.id === id);

export function storedPeople({ office, officeInCharge, responsible, deputy }: Task, offices: TaskOfficeOption[] = []): People {
  if (!officeInCharge) {
    return { officeId: office?.id, responsibleId: responsible?.id, deputyId: deputy?.id };
  }
  // What the office decides must not be sent back as stored people, or the task would stop following the office.
  // Only a deputy who fills the gap of an office without one is stored on the task.
  return { officeId: office?.id, deputyId: find(offices, office?.id)?.deputy ? undefined : deputy?.id };
}

export const inChargeOf = ({ officeId, responsibleId }: People): Assignee =>
  responsibleId !== undefined ? { kind: "person", id: responsibleId } : officeId !== undefined ? { kind: "office", id: officeId } : undefined;

export function assign(people: People, chosen: Assignee, offices: TaskOfficeOption[]): People {
  if (chosen?.kind === "office") {
    const fillsGap = chosen.id === people.officeId && !find(offices, chosen.id)?.deputy;
    return { officeId: chosen.id, deputyId: fillsGap ? people.deputyId : undefined };
  }
  return { responsibleId: chosen?.id, deputyId: inChargeOf(people)?.kind === "office" ? undefined : people.deputyId };
}

/** Leaves out whoever is not among those an area offers. */
export const offered = ({ officeId, responsibleId, deputyId }: People, offices: TaskOfficeOption[], persons: UserRef[]): People => ({
  officeId: find(offices, officeId)?.id,
  responsibleId: find(persons, responsibleId)?.id,
  deputyId: find(persons, deputyId)?.id,
});

export const isSamePerson = ({ responsibleId, deputyId }: People) => responsibleId !== undefined && responsibleId === deputyId;
