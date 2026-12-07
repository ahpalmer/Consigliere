import { describe, expect, it } from "vitest";
import { when } from "./pages/Adventures";

describe("when", () => {
  it("says today and tomorrow, with the time", () => {
    expect(when("2026-12-05", "", "2026-12-05")).toBe("Today");
    expect(when("2026-12-06", "19:30", "2026-12-05")).toBe("Tomorrow at 7:30pm");
    expect(when("2026-12-06", "09:00", "2026-12-05")).toBe("Tomorrow at 9am");
    expect(when("2026-12-06", "00:15", "2026-12-05")).toBe("Tomorrow at 12:15am");
  });
  it("names other days", () => {
    expect(when("2026-12-12", "", "2026-12-05")).toMatch(/Dec 12/);
    expect(when("2027-01-02", "", "2026-12-05")).toMatch(/2027/);
  });
});

describe("help as notes", () => {
  it("keeps the summary, steps, links and message", async () => {
    const { helpAsNotes } = await import("./pages/IdeaPage");
    const text = helpAsNotes({
      summary: "Call two schools.",
      steps: ["Search", "Call"],
      searches: [{ label: "Schools", kind: "maps", query: "kite school", url: "https://www.google.com/maps/search/kite%20school" }],
      draft: { to: "an instructor", message: "Hi!" },
      weekend: "",
    });
    expect(text).toBe("Call two schools.\n\n1. Search\n2. Call\n\nSchools: https://www.google.com/maps/search/kite%20school\n\nMessage to an instructor:\nHi!");
  });
});
