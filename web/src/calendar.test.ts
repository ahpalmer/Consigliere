import { describe, expect, it } from "vitest";
import type { Weekend } from "./api";
import { countWeekends, monthGrid } from "./pages/WeekendCalendar";

const weekend = (saturday: string, sunday: string, state: Weekend["state"], extra: Partial<Weekend> = {}): Weekend => ({
  saturday,
  sunday,
  state,
  events: [],
  adventures: [],
  ...extra,
});

describe("weekend calendar", () => {
  const view = {
    today: "2026-12-06", // a Sunday: this weekend still counts
    weekends: [
      weekend("2026-12-05", "2026-12-06", "partly", {
        events: [{ calendar: "A", title: "Soccer", start: "", end: "", allDay: false, free: false, days: ["2026-12-05"] }],
      }),
      weekend("2026-12-12", "2026-12-13", "free"),
      weekend("2026-12-19", "2026-12-20", "booked"),
      weekend("2027-01-02", "2027-01-03", "free"),
    ],
  };

  it("lays out Monday-first months through the last weekend", () => {
    const months = monthGrid(view);
    expect(months.map((m) => m.key)).toEqual(["2026-11", "2027-0"]);
    const dec = months[0]!;
    // December 2026 starts on a Tuesday, so the first row begins with Monday, November 30.
    expect(dec.weeks[0]![0]).toMatchObject({ date: "2026-11-30", inMonth: false, weekend: false });
    const sat5 = dec.weeks.flat().find((c) => c.date === "2026-12-05")!;
    expect(sat5).toMatchObject({ weekend: true, past: true });
    expect(sat5.events.map((e) => e.title)).toEqual(["Soccer"]);
    const sun6 = dec.weeks.flat().find((c) => c.date === "2026-12-06")!;
    expect(sun6.events).toEqual([]); // the event is only on Saturday
    expect(sun6.info?.state).toBe("partly");
    expect(dec.weeks.every((w) => w.length === 7)).toBe(true);
  });

  it("counts the free weekends still ahead", () => {
    expect(countWeekends(view)).toEqual({ free: 2, partly: 1, total: 4 });
  });
});
