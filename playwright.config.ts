import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  globalSetup: "./tests/global-setup.ts",
  fullyParallel: true,
  workers: "100%",
  reporter: "dot",
  timeout: 10_000,
  expect: { timeout: 3000 },
  use: {
    channel: "chrome",
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    actionTimeout: 3000,
    navigationTimeout: 3000,
  },
});
