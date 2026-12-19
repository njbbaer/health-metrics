import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openDb } from "../server/db.ts";
import { howLong } from "../server/memories.ts";

test("how long ago or until a day is counts years once it's been a year, else weeks and days", () => {
  const today = "2026-12-18";
  expect(howLong("1990-05-02", today)).toBe("36 years ago");
  expect(howLong("1990-12-19", today)).toBe("35 years ago");
  expect(howLong("2025-12-18", today)).toBe("1 year ago");
  expect(howLong("2025-12-19", today)).toBe("52 weeks ago");
  expect(howLong("2026-07-08", today)).toBe("23 weeks 2 days ago");
  expect(howLong("2026-12-04", today)).toBe("2 weeks ago");
  expect(howLong("2026-12-10", today)).toBe("1 week 1 day ago");
  expect(howLong("2026-12-17", today)).toBe("1 day ago");
  expect(howLong(today, today)).toBe("today");
  expect(howLong("2027-03-01", today)).toBe("in 10 weeks 3 days");
  expect(howLong("2028-01-01", today)).toBe("in 1 year");
});

test("a Claude Code session starts with each person's memories, saying who it's talking with", () => {
  const dir = mkdtempSync(join(tmpdir(), "memories-"));
  try {
    const ann = openDb(join(dir, "ann.db"));
    ann.exec("INSERT INTO memories (text) VALUES ('Wants simpler terms')");
    ann.close();
    openDb(join(dir, "bob.db")).close();
    const people = JSON.stringify({ ann: "ann@example.com", bob: "bob@example.com" });
    const output = execFileSync("node", ["server/session-start.ts", "ann"], {
      env: { ...process.env, DATA_DIR: dir, PEOPLE: people },
      encoding: "utf8",
    });
    expect(output).toContain("You're always talking with Ann, never anyone else.");
    expect(output).toContain("are for that person's chat, not for you.");
    expect(output).toMatch(/### Ann\n\n- Wants simpler terms\n\n### Bob\n\nNone yet\.\n$/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
