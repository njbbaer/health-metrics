import { execFileSync } from "node:child_process";

/** Builds the stylesheet once per run, before any tests start. */
export default function globalSetup() {
  execFileSync("npm", ["run", "--silent", "css"], { stdio: "pipe" });
}
