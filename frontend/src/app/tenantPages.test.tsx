import { describe, expect, it } from "vitest";

import type { Tenant } from "../api/gen";
import { tenantAdminPages, tenantCategories } from "./tenantPages";

const base: Tenant = { id: "t1", name: "TTV", kind: "club", admin: false, departments: [], grants: [], appFunctions: ["tasks", "surveys"] };
const withPermissions = (admin: boolean, ...permissions: string[]): Tenant => ({
  ...base,
  admin,
  departments: permissions.length ? ["d1"] : [],
  grants: permissions.length ? [{ department: "d1", permissions }] : [],
});

const adminLabels = (t: Tenant) => tenantAdminPages(t).map((p) => p.label);
const labels = (t: Tenant) => tenantCategories(t).flatMap((c) => c.pages.map((p) => p.label));

describe("tenantPages", () => {
  it("offers an admin without departments only what admins manage", () => {
    expect(adminLabels(withPermissions(true))).toEqual(["Konten", "Ressorts & Rechte"]);
    expect(labels(withPermissions(true))).toEqual(["Bereiche & Ämter", "Alle Umfragen"]);
  });

  it("offers the audit log and the channels to who may use them, admin or not", () => {
    expect(adminLabels(withPermissions(false, "audit.read"))).toEqual(["Protokoll"]);
    expect(adminLabels(withPermissions(false, "channels.manage"))).toEqual(["Kanäle"]);
    expect(adminLabels(withPermissions(false, "mailbox.manage"))).toEqual(["Kanäle"]);
    expect(adminLabels(withPermissions(false, "members.read"))).toEqual([]);
  });

  it("leads straight to the tasks instead of listing pages below them", () => {
    const tasks = tenantCategories(withPermissions(false, "tasks.read")).find((c) => c.label === "Aufgaben");
    expect(tasks?.pages).toEqual([{ path: "aufgaben", label: "Aufgaben" }]);
  });

  it("offers members, tasks and creating surveys by permission", () => {
    expect(labels(withPermissions(false, "members.manage"))).toContain("Mitglieder");
    expect(labels(withPermissions(false, "tasks.manage"))).toContain("Aufgaben");
    expect(labels(withPermissions(false, "tasks.create"))).not.toContain("Aufgaben");
    expect(labels(withPermissions(false, "surveys.create"))).toContain("Umfrage anlegen");
    expect(labels(withPermissions(false, "members.read"))).not.toContain("Umfrage anlegen");
  });
});
