import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { Channel, Me, Process, ProcessField, ProcessRunDetail, ProcessStep, Tenant } from "../api/gen";
import { getProcessRunQueryKey } from "../api/gen/@tanstack/react-query.gen";
import { client } from "../api/gen/client.gen";
import { Providers } from "../app/Providers";
import { createAppRouter } from "../app/router";
import { dayFromToday } from "../shared/calendarDay";

const eva = { id: 1, displayName: "Eva" };
const emil = { id: 2, displayName: "Emil" };

const step = (title: string, change: Partial<ProcessStep> = {}): ProcessStep => ({
  id: title, title, instruction: "", light: "red", state: "open", department: "events", canAct: true, canReopen: false, waitingFor: [], checksOwnWork: false, resultFields: [], ...change,
});
const run: ProcessRunDetail = {
  canManage: true,
  canTakeOver: false,
  inputFields: [],
  inputs: {},
  foreseenChannels: [],
  availableChannels: [],
  run: {
    id: "r1", version: 4, processName: "Vereinsausflug", title: "Sommerausflug", eventDate: "2027-06-12", state: "running", responsible: eva,
    stepsClosed: 1, stepsTotal: 3, nextStep: { title: "Kosten freigeben", department: "board", dueDate: dayFromToday(-2) },
  },
  steps: [step("Ziel festlegen", { state: "done", closedBy: emil, closedAt: "2026-12-02T10:00:00Z", canReopen: true }), step("Kosten schätzen", { dueDate: dayFromToday(-2) }), step("Bus buchen")],
};
const withSteps = (...steps: ProcessStep[]): ProcessRunDetail => ({ ...run, steps });
const trip: Process = { key: "trip", name: "Vereinsausflug", description: "Vom Ziel bis zur Abrechnung.", unstaffedDepartments: ["finance"], inputs: [], channels: [] };

const participants: ProcessField = { key: "participants", label: "Wie viele fahren mit?", kind: "number", required: true };
const overnight: ProcessField = { key: "overnight", label: "Mit Übernachtung?", kind: "yes_no", required: false };
const amount: ProcessField = { key: "amount", label: "Kosten in Euro", kind: "number", required: true };
const decision: ProcessField = {
  key: "decision", label: "Entscheidung", kind: "choice", required: true,
  options: [{ key: "approved", label: "Freigegeben" }, { key: "changed", label: "Mit Änderungen" }],
};
const note: ProcessField = { key: "note", label: "Anmerkung", kind: "text", required: false, help: "Was sich ändern soll." };
const settledOn: ProcessField = { key: "settledOn", label: "Abgerechnet am", kind: "date", required: false };
const via: ProcessField = { key: "via", label: "Worüber eingeladen?", kind: "channels", required: true };

type Options = { single?: ProcessRunDetail; startable?: Process[]; access?: Partial<Tenant>; failing?: string; channels?: Channel[] };

function open(at: string, { single = run, startable = [trip], access = {}, failing, channels = [] }: Options = {}) {
  const tenant: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: ["events"], grants: [], appFunctions: ["processes"], ...access };
  const me: Me = { user: { ...eva, version: 1, username: "eva@example.org", operator: false, mustChangePassword: false }, tenants: [tenant] };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const path = new URL(input.url).pathname.replace("/api/tenants/t1", "");
      const failed = failing === `${input.method} ${path}`;
      const bodies: Record<string, unknown> = { "/api/auth/me": me, "/processes": startable, "/channels": channels.map((channel) => ({ channel, version: 1, used: true, note: "" })), "/process-runs": input.method === "GET" ? [single.run] : single };
      const body = failed ? { code: "outdated", message: "Jemand war schneller." } : (bodies[path] ?? (path.startsWith("/process-runs/") ? single : []));
      return Promise.resolve(new Response(JSON.stringify(body), { status: failed ? 409 : 200, headers: { "Content-Type": "application/json" } }));
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [at] }));
  clients.set(router, queryClient);
  render(
    <Providers queryClient={queryClient}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
}

const clients = new WeakMap<object, QueryClient>();
const queryClient = (router: object) => clients.get(router)!;

const requests = (method: string) => vi.mocked(fetch).mock.calls.map(([input]) => input as Request).filter((r) => r.method === method);
const lastSent = async (method: string) => {
  const request = requests(method).at(-1);
  return { path: request && new URL(request.url).pathname, body: await request?.clone().json() };
};
const card = async (title: string) => within(await screen.findByRole("listitem", { name: title }));

const list = "/vereine/t1/prozesse";
const page = `${list}/r1`;

beforeAll(() => client.setConfig({ baseUrl: "http://localhost" }));
afterAll(() => client.setConfig({ baseUrl: undefined }));
afterEach(() => vi.unstubAllGlobals());

describe("process list", () => {
  it("says how far a run is and who is next", async () => {
    open(list);
    const row = await screen.findByRole("link", { name: /Sommerausflug/ });
    expect(row).toHaveAttribute("href", page);
    expect(row).toHaveTextContent("1 von 3 Schritten");
    expect(row).toHaveTextContent("Als Nächstes: Kosten freigeben (Vorstandschaft)");
    expect(row).toHaveTextContent("seit 2 Tagen überfällig");
  });

  it("loads finished runs only when asked", async () => {
    const router = open(list);
    await screen.findByRole("link", { name: /Sommerausflug/ });
    expect(requests("GET").some((r) => r.url.includes("includeClosed=true"))).toBe(false);
    fireEvent.click(screen.getByRole("switch", { name: "Beendete zeigen" }));
    await waitFor(() => expect(requests("GET").some((r) => r.url.includes("includeClosed=true"))).toBe(true));
    expect(router.state.location.search).toEqual({ beendet: true });
  });

  it("offers to start only what the person may start", async () => {
    open(list, { startable: [] });
    await screen.findByRole("link", { name: /Sommerausflug/ });
    expect(screen.queryByRole("button", { name: "Prozess starten" })).not.toBeInTheDocument();
  });

  it("warns about departments without a person and starts anyway", async () => {
    const router = open(list);
    fireEvent.click(await screen.findByRole("button", { name: "Prozess starten" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("alert")).toHaveTextContent("Finanzen");
    const start = dialog.getByRole("button", { name: "Starten" });
    expect(start).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/Titel/), { target: { value: "Herbstausflug" } });
    fireEvent.change(dialog.getByLabelText(/Stichtag/), { target: { value: "2027-10-02" } });
    fireEvent.click(start);
    await waitFor(() => expect(router.state.location.pathname).toBe(page));
    expect((await lastSent("POST")).body).toEqual({ process: "trip", title: "Herbstausflug", eventDate: "2027-10-02", inputs: {} });
  });

  it("asks what the process needs to know before it starts", async () => {
    open(list, { startable: [{ ...trip, inputs: [participants, overnight] }] });
    fireEvent.click(await screen.findByRole("button", { name: "Prozess starten" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/Titel/), { target: { value: "Herbstausflug" } });
    fireEvent.change(dialog.getByLabelText(/Stichtag/), { target: { value: "2027-10-02" } });
    const start = dialog.getByRole("button", { name: "Starten" });
    expect(start).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/Wie viele fahren mit/), { target: { value: "vierzig" } });
    expect(start).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/Wie viele fahren mit/), { target: { value: "40" } });
    fireEvent.click(start);
    await waitFor(() => expect(requests("POST")).toHaveLength(1));
    expect((await lastSent("POST")).body).toEqual({ process: "trip", title: "Herbstausflug", eventDate: "2027-10-02", inputs: { participants: 40 } });
  });

  it("offers the channels of the club when the start asks for some", async () => {
    open(list, { startable: [{ ...trip, inputs: [via], channels: ["email", "whatsapp"] }], channels: ["whatsapp", "signal"] });
    fireEvent.click(await screen.findByRole("button", { name: "Prozess starten" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(await dialog.findByRole("checkbox", { name: "WhatsApp" })).toBeInTheDocument();
    expect(dialog.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("is not reachable while the app function is off", async () => {
    const router = open(list, { access: { appFunctions: [] } });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});

describe("process run", () => {
  it("lets people take over and finish their steps", async () => {
    open(page);
    const costs = await card("Kosten schätzen");
    expect(costs.getByText("seit 2 Tagen überfällig")).toBeInTheDocument();
    expect(costs.queryByRole("button", { name: "Trifft nicht zu" })).not.toBeInTheDocument();
    fireEvent.click(costs.getByRole("button", { name: "Übernehmen" }));
    await waitFor(() => expect(requests("POST")).toHaveLength(1));
    expect(await lastSent("POST")).toEqual({ path: "/api/tenants/t1/process-runs/r1/steps/Kosten%20sch%C3%A4tzen/actions", body: { version: 4, action: "claim" } });
    await waitFor(() => expect(costs.getByRole("button", { name: "Erledigt" })).toBeEnabled());
    fireEvent.click(costs.getByRole("button", { name: "Erledigt" }));
    await waitFor(() => expect(requests("POST")).toHaveLength(2));
    expect((await lastSent("POST")).body).toEqual({ version: 4, action: "complete" });
  });

  it("asks for the result before a step is finished", async () => {
    open(page, { single: withSteps(step("Kosten freigeben", { resultFields: [amount, decision, note, settledOn] })) });
    fireEvent.click((await card("Kosten freigeben")).getByRole("button", { name: "Erledigt" }));
    const dialog = within(screen.getByRole("dialog", { name: /Kosten freigeben/ }));
    expect(requests("POST")).toHaveLength(0);
    expect(dialog.getByText("Was sich ändern soll.")).toBeInTheDocument();
    const done = dialog.getByRole("button", { name: "Erledigt" });
    expect(done).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/Kosten in Euro/), { target: { value: "1234,5" } });
    expect(done).toBeDisabled();
    fireEvent.mouseDown(dialog.getByRole("combobox", { name: /Entscheidung/ }));
    fireEvent.click(screen.getByRole("option", { name: "Mit Änderungen" }));
    fireEvent.change(dialog.getByLabelText(/Anmerkung/), { target: { value: " Bus statt Bahn " } });
    fireEvent.click(done);
    await waitFor(() => expect(requests("POST")).toHaveLength(1));
    expect((await lastSent("POST")).body).toEqual({ version: 4, action: "complete", result: { amount: 1234.5, decision: "changed", note: "Bus statt Bahn" } });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("offers only the channels the club uses", async () => {
    open(page, { single: { ...withSteps(step("Jugend einladen", { resultFields: [via] })), foreseenChannels: ["email", "whatsapp", "notice_board"], availableChannels: ["whatsapp", "notice_board"] } });
    fireEvent.click((await card("Jugend einladen")).getByRole("button", { name: "Erledigt" }));
    const dialog = within(screen.getByRole("dialog"));
    const group = within(dialog.getByRole("group", { name: /Worüber eingeladen/ }));
    expect(group.getAllByRole("checkbox").map((box) => box.getAttribute("name"))).toEqual(["whatsapp", "notice_board"]);
    expect(dialog.getByRole("button", { name: "Erledigt" })).toBeDisabled();
    fireEvent.click(group.getByRole("checkbox", { name: "Aushang" }));
    fireEvent.click(dialog.getByRole("button", { name: "Erledigt" }));
    await waitFor(() => expect(requests("POST")).toHaveLength(1));
    expect((await lastSent("POST")).body).toEqual({ version: 4, action: "complete", result: { via: ["notice_board"] } });
  });

  it("says so when the club uses none of the channels of the process", async () => {
    open(page, { single: { ...withSteps(step("Jugend einladen", { resultFields: [via] })), foreseenChannels: ["email", "whatsapp"], availableChannels: [] } });
    expect(await screen.findByText(/Euer Verein nutzt keinen der Kanäle, die dieser Prozess vorsieht \(E-Mail, WhatsApp\)/)).toBeInTheDocument();
    fireEvent.click((await card("Jugend einladen")).getByRole("button", { name: "Erledigt" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Erledigt" })).toBeDisabled();
  });

  it("shows the module of a step and what came out of it", async () => {
    const result = { amount: 1234.5, decision: "changed", settledOn: "2027-06-19", via: ["whatsapp", "notice_board"], overnight: false };
    open(page, {
      single: withSteps(
        step("Kosten freigeben", {
          state: "done", closedBy: emil, closedAt: "2026-12-02T10:00:00Z", module: { key: "M-12", name: "Prüfen & freigeben" },
          resultFields: [amount, decision, note, settledOn, via, overnight], result,
        }),
        step("Bus buchen", { module: { key: "M-23", name: "Manuelle Tätigkeit" } }),
      ),
    });
    const done = await card("Kosten freigeben");
    expect(done.getByText("Prüfen & freigeben")).toBeInTheDocument();
    const shown = (label: string) => done.getByText(label).nextElementSibling;
    expect(shown("Kosten in Euro")).toHaveTextContent("1.234,5");
    expect(shown("Entscheidung")).toHaveTextContent("Mit Änderungen");
    expect(shown("Abgerechnet am")).toHaveTextContent("19.06.2027");
    expect(shown("Worüber eingeladen?")).toHaveTextContent("WhatsApp, Aushang");
    expect(shown("Mit Übernachtung?")).toHaveTextContent("Nein");
    expect(done.queryByText("Anmerkung")).not.toBeInTheDocument();
    expect((await card("Bus buchen")).getByText("Manuelle Tätigkeit")).toBeInTheDocument();
  });

  it("shows the inputs of the run and lets the responsible person correct them", async () => {
    open(page, { single: { ...run, inputFields: [participants, overnight], inputs: { participants: 40 } } });
    const inputs = within(await screen.findByRole("region", { name: "Angaben" }));
    expect(inputs.getByText("Wie viele fahren mit?").nextElementSibling).toHaveTextContent("40");
    expect(inputs.getByText("Mit Übernachtung?").nextElementSibling).toHaveTextContent("–");
    fireEvent.click(screen.getByRole("button", { name: "Bearbeiten" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByLabelText(/Wie viele fahren mit/)).toHaveValue("40");
    fireEvent.change(dialog.getByLabelText(/Wie viele fahren mit/), { target: { value: "" } });
    expect(dialog.getByRole("button", { name: "Speichern" })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/Wie viele fahren mit/), { target: { value: "35" } });
    fireEvent.mouseDown(dialog.getByRole("combobox", { name: /Mit Übernachtung/ }));
    fireEvent.click(screen.getByRole("option", { name: "Nein" }));
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect((await lastSent("PUT")).body).toEqual({ version: 4, title: "Sommerausflug", eventDate: "2027-06-12", inputs: { participants: 35, overnight: false } });
  });

  it("keeps a chosen channel that the club has dropped since", async () => {
    open(page, { single: { ...run, inputFields: [via], inputs: { via: ["email"] }, foreseenChannels: ["email", "whatsapp", "signal"], availableChannels: ["whatsapp"] } });
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("checkbox").map((box) => box.getAttribute("name"))).toEqual(["email", "whatsapp"]);
    expect(dialog.getByRole("checkbox", { name: "E-Mail" })).toBeChecked();
    fireEvent.change(dialog.getByLabelText(/Titel/), { target: { value: "Herbstausflug" } });
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect((await lastSent("PUT")).body).toEqual({ version: 4, title: "Herbstausflug", eventDate: "2027-06-12", inputs: { via: ["email"] } });
  });

  it("does not show the error of another action in the result dialog", async () => {
    open(page, { single: withSteps(step("Kosten schätzen", { resultFields: [amount] })), failing: "POST /process-runs/r1/steps/Kosten%20sch%C3%A4tzen/actions" });
    const costs = await card("Kosten schätzen");
    fireEvent.click(costs.getByRole("button", { name: "Übernehmen" }));
    expect(await costs.findByText("Jemand war schneller.")).toBeInTheDocument();
    fireEvent.click(costs.getByRole("button", { name: "Erledigt" }));
    const dialog = within(screen.getByRole("dialog"));
    await waitFor(() => expect(screen.queryByText("Jemand war schneller.")).not.toBeInTheDocument());
    fireEvent.change(dialog.getByLabelText(/Kosten in Euro/), { target: { value: "12" } });
    fireEvent.click(dialog.getByRole("button", { name: "Erledigt" }));
    expect(await dialog.findByText("Jemand war schneller.")).toBeInTheDocument();
    expect(screen.getAllByText("Jemand war schneller.")).toHaveLength(1);
  });

  it("does not come back with the result dialog after somebody else finished the step", async () => {
    const open_ = step("Kosten schätzen", { resultFields: [amount] });
    const router = open(page, { single: withSteps(open_) });
    fireEvent.click((await card("Kosten schätzen")).getByRole("button", { name: "Erledigt" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const done: ProcessRunDetail = withSteps({ ...open_, state: "done", closedBy: emil, closedAt: "2026-12-02T10:00:00Z", canReopen: true, result: { amount: 5 } });
    act(() => void queryClient(router).setQueryData(getProcessRunQueryKey({ path: { tenantId: "t1", runId: "r1" } }), done));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    act(() => void queryClient(router).setQueryData(getProcessRunQueryKey({ path: { tenantId: "t1", runId: "r1" } }), withSteps(open_)));
    expect((await card("Kosten schätzen")).getByRole("button", { name: "Erledigt" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows who did a step and lets it be reopened", async () => {
    open(page);
    const done = await card("Ziel festlegen");
    expect(done.getByText(/erledigt von Emil/)).toBeInTheDocument();
    expect(done.getByRole("button", { name: "Wieder öffnen" })).toBeInTheDocument();
    expect(done.queryByRole("button", { name: "Erledigt" })).not.toBeInTheDocument();
  });

  it("explains why a step cannot be finished yet", async () => {
    open(page, {
      single: withSteps(
        step("Bus buchen", { department: undefined, condition: "Nur ohne eigene Autos", waitingFor: ["Kosten freigeben"] }),
        step("Kosten freigeben", { checksOwnWork: true }),
      ),
    });
    const bus = await card("Bus buchen");
    expect(bus.getByText("Nur ohne eigene Autos")).toBeInTheDocument();
    expect(bus.getByText("Wartet auf: Kosten freigeben")).toBeInTheDocument();
    expect(bus.getByRole("button", { name: "Erledigt" })).toBeDisabled();
    expect(bus.getByRole("button", { name: "Trifft nicht zu" })).toBeDisabled();
    const approval = await card("Kosten freigeben");
    expect(approval.getByText(/muss eine andere Person prüfen/)).toBeInTheDocument();
    expect(approval.queryByRole("button", { name: "Erledigt" })).not.toBeInTheDocument();
  });

  it("only gives back what the person has taken over", async () => {
    open(page, { single: withSteps(step("Meiner", { claimedBy: eva }), step("Seiner", { claimedBy: emil })) });
    expect((await card("Meiner")).getByRole("button", { name: "Zurückgeben" })).toBeInTheDocument();
    const his = await card("Seiner");
    expect(his.getByText(/Emil kümmert sich/)).toBeInTheDocument();
    expect(his.getByRole("button", { name: "Selbst übernehmen" })).toBeInTheDocument();
  });

  it("has no buttons for people who only watch", async () => {
    open(page, { single: { ...withSteps(step("Kosten schätzen", { canAct: false })), canManage: false } });
    expect((await card("Kosten schätzen")).queryByRole("button")).not.toBeInTheDocument();
    for (const name of ["Bearbeiten", "Abbrechen", "Abschließen"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("completes only without open steps and asks before cancelling", async () => {
    open(page);
    expect(await screen.findByRole("button", { name: "Abschließen" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/nicht rückgängig/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Durchgang abbrechen" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(await lastSent("PUT")).toEqual({ path: "/api/tenants/t1/process-runs/r1/state", body: { version: 4, state: "cancelled" } });
  });

  it("does not count the steps of a cancelled run as progress", async () => {
    const cancelled: ProcessRunDetail = { ...run, canManage: false, run: { ...run.run, state: "cancelled", stepsClosed: 3, nextStep: undefined } };
    const router = open(page, { single: cancelled });
    expect(await screen.findByText(/^Abgebrochen/)).toBeInTheDocument();
    expect(screen.queryByText(/3 von 3/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    await act(() => router.navigate({ to: list }));
    expect(await screen.findByRole("link", { name: /Sommerausflug/ })).not.toHaveTextContent("3 von 3");
  });

  it("lets somebody from the owning department take over", async () => {
    open(page, { single: { ...run, canManage: false, canTakeOver: true, run: { ...run.run, responsible: emil } } });
    fireEvent.click(await screen.findByRole("button", { name: "Verantwortung übernehmen" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/Bisher ist Emil verantwortlich/)).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Übernehmen" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect(await lastSent("PUT")).toEqual({ path: "/api/tenants/t1/process-runs/r1/responsible", body: { version: 4 } });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("moves the event date", async () => {
    open(page);
    fireEvent.click(await screen.findByRole("button", { name: "Bearbeiten" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/Stichtag/), { target: { value: "2027-06-19" } });
    fireEvent.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    expect((await lastSent("PUT")).body).toEqual({ version: 4, title: "Sommerausflug", eventDate: "2027-06-19", inputs: {} });
  });

  it("loads the current state when somebody else was faster", async () => {
    open(page, { failing: "POST /process-runs/r1/steps/Bus%20buchen/actions" });
    const bus = await card("Bus buchen");
    const loaded = requests("GET").filter((r) => r.url.endsWith("/process-runs/r1")).length;
    fireEvent.click(bus.getByRole("button", { name: "Erledigt" }));
    expect(await bus.findByText("Jemand war schneller.")).toBeInTheDocument();
    await waitFor(() => expect(requests("GET").filter((r) => r.url.endsWith("/process-runs/r1")).length).toBeGreaterThan(loaded));
  });
});
