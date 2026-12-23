// Runs the SQL on stdin on the named person's database, with the app's SQL functions, in one
// transaction with foreign keys on, and prints what each statement gave as a line of JSON. Then has
// the app draw any missing icons.

import { existsSync, readFileSync } from "node:fs";
import { blobSizes, openDb, runSql } from "./db.ts";
import { dbPath, EMAIL_HEADER, readPeople } from "./people.ts";

const name = process.argv[2];
const path = name && dbPath(name);
// A misspelled name would otherwise make a new, empty database.
if (!path || !existsSync(path)) {
  console.error("Name a person who has a database, like `node server/sql.ts ann`.");
  process.exit(1);
}

const db = openDb(path);
try {
  for (const result of runSql(db, readFileSync(0, "utf8"))) {
    console.log(JSON.stringify(result, blobSizes));
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}

// PEOPLE is set only in production. An app that isn't running draws them when it starts.
if (!process.exitCode && process.env.PEOPLE) {
  try {
    const url = `http://localhost:${process.env.PORT ?? 8765}/api/icons/draw-missing`;
    const response = await fetch(url, {
      method: "POST",
      headers: { [EMAIL_HEADER]: readPeople()[name] },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`the app answered ${response.status}`);
  } catch (error) {
    console.error(
      `The SQL ran, but checking for missing icons failed: ${(error as Error).message}`,
    );
  }
}
