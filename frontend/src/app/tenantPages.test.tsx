import { describe, expect, it } from "vitest";

import type { Tenant } from "../api/gen";
import { tenantAdminPages, tenantCategories } from "./tenantPages";

const base: Tenant = { id: "t1", name: "TTV", kind: "club", role: "contributor", admin: false, departments: [], grants: [], modules: ["tasks", "surveys"] };
const withPermissions = (role: Tenant["role"], ...permissions: string[]): Tenant => ({
  ...base,
  role,
  admin: role === "admin",
  departments: permissions.length ? ["d1"] : [],
  grants: permissions.length ? [{ department: "d1", permissions }] : [],
});

const adminLabels = (t: Tenant) => tenantAdminPages(t).map((p) => p.label);
const labels = (t: Tenant) => tenantCategories(t).flatMap((c) => c.pages.map((p) => p.label));

describe("tenantPages", () => {
  it("offers an admin without departments only what admins manage", () => {
    expect(adminLabels(withPermissions("admin"))).toEqual(["Konten", "Ressorts & Rechte"]);
    expect(labels(withPermissions("admin"))).toEqual(["Bereiche & Ämter", "Alle Umfragen"]);
  });

  it("offers the audit log and the channels to who may use them, admin or not", () => {
    expect(adminLabels(withPermissions("contributor", "audit.read"))).toEqual(["Protokoll"]);
    expect(adminLabels(withPermissions("contributor", "channels.manage"))).toEqual(["Kanäle"]);
    expect(adminLabels(withPermissions("contributor", "mailbox.manage"))).toEqual(["Kanäle"]);
    expect(adminLabels(withPermissions("contributor", "members.read"))).toEqual([]);
  });

  it("offers members, tasks and creating surveys by permission", () => {
    expect(labels(withPermissions("contributor", "members.manage"))).toContain("Mitglieder");
    expect(labels(withPermissions("contributor", "tasks.manage"))).toContain("Alle Aufgaben");
    expect(labels(withPermissions("contributor", "tasks.create"))).not.toContain("Alle Aufgaben");
    expect(labels(withPermissions("contributor", "surveys.create"))).toContain("Umfrage anlegen");
    expect(labels(withPermissions("contributor", "members.read"))).not.toContain("Umfrage anlegen");
  });
});
