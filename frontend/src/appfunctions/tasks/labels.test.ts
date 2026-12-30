import type { Task } from "../../api/gen";
import { dayFromToday } from "../../shared/calendarDay";
import { filterTasks, parseTaskFilters } from "./filters";
import { dueLabel } from "./labels";

const task = (change: Partial<Task>): Task => ({
  id: change.title ?? "t", version: 1, title: "Aufgabe", area: { id: 1, name: "Jugend", active: true }, priority: "normal", status: "open",
  stepsDone: 0, stepsTotal: 0, comments: 0, canEdit: true, officeInCharge: false, ...change,
});
const titles = (tasks: Task[]) => tasks.map((t) => t.title);

describe("dueLabel", () => {
  it("counts calendar days in Germany", () => {
    const lateEvening = new Date("2027-01-09T23:30:00Z");
    expect(dueLabel("2027-01-08", lateEvening)).toBe("seit 2 Tagen überfällig");
    expect(dueLabel("2027-01-09", lateEvening)).toBe("seit gestern überfällig");
    expect(dueLabel("2027-01-10", lateEvening)).toBe("heute fällig");
    expect(dueLabel("2027-01-11", lateEvening)).toBe("morgen fällig");
    expect(dueLabel("2027-01-17", lateEvening)).toBe("in 7 Tagen fällig");
    expect(dueLabel("2027-02-01", lateEvening)).toBe("fällig am 01.02.2027");
  });
});

describe("filterTasks", () => {
  const zoe = { id: 2, displayName: "Zoe", hasAccess: true };
  const tasks = [
    task({ title: "überfällig", dueDate: dayFromToday(-1), responsible: zoe }),
    task({ title: "heute", dueDate: dayFromToday(0), deputy: zoe }),
    task({ title: "später", dueDate: dayFromToday(20), status: "waiting", area: { id: 2, name: "Senioren", active: true } }),
    task({ title: "ohne" }),
    task({ title: "erledigt", dueDate: dayFromToday(-1), status: "done" }),
  ];

  it("hides finished tasks unless asked for", () => {
    expect(titles(filterTasks(tasks, {}))).toEqual(["überfällig", "heute", "später", "ohne"]);
    expect(titles(filterTasks(tasks, { status: "done" }))).toEqual(["erledigt"]);
    expect(titles(filterTasks(tasks, { status: "all" }))).toHaveLength(5);
  });

  it("filters by area, person and due date", () => {
    expect(titles(filterTasks(tasks, { bereich: 2 }))).toEqual(["später"]);
    expect(titles(filterTasks(tasks, { person: 2 }))).toEqual(["überfällig", "heute"]);
    expect(titles(filterTasks(tasks, { person: "niemand" }))).toEqual(["heute", "später", "ohne"]);
    expect(titles(filterTasks(tasks, { frist: "overdue", status: "all" }))).toEqual(["überfällig"]);
    expect(titles(filterTasks(tasks, { frist: "week" }))).toEqual(["heute"]);
    expect(titles(filterTasks(tasks, { frist: "month" }))).toEqual(["heute", "später"]);
    expect(titles(filterTasks(tasks, { frist: "none" }))).toEqual(["ohne"]);
  });

  it("ignores unknown values in the address", () => {
    expect(parseTaskFilters({ bereich: "x", person: {}, status: "toString", frist: "nie" })).toEqual({});
  });
});
