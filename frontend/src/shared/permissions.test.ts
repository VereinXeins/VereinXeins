import { describe, expect, it } from "vitest";

import type { Tenant } from "../api/gen";
import { can, canIn, departmentsWith } from "./permissions";

const tenant: Tenant = {
  id: "t1",
  name: "TTV",
  kind: "club",
  role: "contributor", admin: false,
  departments: ["youth", "d1"],
  grants: [
    { department: "youth", permissions: ["members.read", "surveys.create"] },
    { department: "d1", permissions: ["audit.read"] },
  ],
  modules: [],
};

describe("permissions", () => {
  it("allows what one of the departments allows", () => {
    expect(can(tenant, "audit.read")).toBe(true);
    expect(can(tenant, "members.manage")).toBe(false);
  });

  it("is content with one of several permissions", () => {
    expect(can(tenant, "members.read", "members.manage")).toBe(true);
    expect(can(tenant, "tasks.read", "tasks.manage")).toBe(false);
  });

  it("asks the department itself where a permission only counts there", () => {
    expect(canIn(tenant, "youth", "surveys.create")).toBe(true);
    expect(canIn(tenant, "d1", "surveys.create")).toBe(false);
    expect(departmentsWith(tenant, "surveys.create")).toEqual(["youth"]);
  });

  it("allows nothing without departments, also for admins", () => {
    const admin: Tenant = { ...tenant, role: "admin", admin: true, departments: [], grants: [] };
    expect(can(admin, "members.read")).toBe(false);
    expect(departmentsWith(admin, "surveys.create")).toEqual([]);
  });
});
