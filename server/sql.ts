// Runs the SQL on stdin with the app's SQL functions, in one transaction with foreign keys on, and
// prints what each statement gave as a line of JSON.

import { readFileSync } from "node:fs";
import { blobSizes, openDb, runSql } from "./db.ts";

const db = openDb(process.env.DB_PATH ?? "health.db");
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
