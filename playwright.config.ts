import "./tests/fixtures/agent-config-isolation.ts";
import { defineConfig } from "@playwright/test";
import { ciTime } from "./tests/fixtures/time-scale.ts";

const ci = Boolean(process.env.CI);
// One worker by default: the latency budgets are measured on an otherwise idle machine. MOGURI_E2E_WORKERS runs
// spec files side by side, on CI (two workers on its one macOS runner; Linux and Windows also split the suite with --shard) or for a faster
// local pass; budgets missed that way say nothing about the product.
const workers = Math.max(1, Math.trunc(Number(process.env.MOGURI_E2E_WORKERS)) || 1);
// These specs each run a real sshd and SSH worker against the service's fixed 15 s deadline, which two at once can miss
// on a small CI runner. They sort next to each other, so without a limit two workers would run them together.
const sshSpecs = "**/remote*.spec.ts";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/fixtures/electron-setup.ts",
  workers,
  fullyParallel: false,
  // A committed test.only would silently skip the rest of the suite.
  forbidOnly: ci,
  timeout: ciTime(30_000),
  expect: { timeout: ciTime(10_000) },
  // github adds each failure to the run summary, so a failed shard names its test without opening the log.
  reporter: ci ? [["list"], ["github"]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "desktop", testIgnore: sshSpecs },
    { name: "ssh", testMatch: sshSpecs, workers: 1 },
  ],
});
