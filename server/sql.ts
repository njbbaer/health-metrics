// Runs the SQL on stdin on the named person's database, with the app's SQL functions, in one
// transaction with foreign keys on, and prints what each statement gave as a line of JSON.

import { existsSync, readFileSync } from "node:fs";
import { blobSizes, openDb, runSql } from "./db.ts";
import { dbPath } from "./people.ts";

const name = process.argv[2];
const path = name && dbPath(process.env.DATA_DIR ?? ".", name);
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
