import { shiftMonth, weeksOfMonth } from "./calendarDay";

describe("shiftMonth", () => {
  it("crosses the turn of the year", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });
});

describe("weeksOfMonth", () => {
  it("starts weeks on Monday and leaves days of other months empty", () => {
    const weeks = weeksOfMonth("2027-01");
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toEqual([null, null, null, null, "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(weeks[4]).toEqual(["2027-01-25", "2027-01-26", "2027-01-27", "2027-01-28", "2027-01-29", "2027-01-30", "2027-01-31"]);
  });

  it("knows leap years and months that fit into four weeks", () => {
    expect(weeksOfMonth("2028-02").flat()).toContain("2028-02-29");
    expect(weeksOfMonth("2027-02")).toHaveLength(4);
    expect(weeksOfMonth("2027-02").flat()).not.toContain(null);
  });
});
