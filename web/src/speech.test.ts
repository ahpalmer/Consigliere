import { describe, expect, it } from "vitest";
import { chunk, forListening } from "./speech";

describe("forListening", () => {
  it("drops code, tables, links and markdown, and keeps file names", () => {
    const reply = [
      "## Done",
      "I fixed the bug in `internal/web/server.go:42` and **added a test**.",
      "",
      "```go",
      "func x() {}",
      "```",
      "",
      "| a | b |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "- CI passes",
      "- See [PR #12](https://github.com/x/y/pull/12) and https://example.com/z",
    ].join("\n");
    expect(forListening(reply)).toBe(
      "Done. I fixed the bug in server.go and added a test. (code) (a table) CI passes. See PR #12 and a link.",
    );
  });

  it("stops at a sentence when it's long", () => {
    const long = Array.from({ length: 50 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const out = forListening(long, 200);
    expect(out.endsWith("is here. The rest is in the app.")).toBe(true);
    expect(out.length).toBeLessThan(240);
  });
});

describe("chunk", () => {
  it("splits at sentences, and long sentences at words", () => {
    expect(chunk("One. Two! Three?", 8)).toEqual(["One.", "Two!", "Three?"]);
    const words = chunk("a ".repeat(200).trim(), 50);
    expect(words.every((c) => c.length <= 50)).toBe(true);
    expect(words.join(" ")).toBe("a ".repeat(200).trim());
  });
});
