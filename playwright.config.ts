import "./tests/fixtures/agent-config-isolation.ts";
import { defineConfig } from "@playwright/test";
import { ciTime } from "./tests/fixtures/time-scale.ts";

const ci = Boolean(process.env.CI);
// One worker by default: the latency budgets are measured on an otherwise idle machine. CI splits the suite across
// runners with --shard instead (.github/workflows/e2e.yml). MOGURI_E2E_WORKERS runs spec files side by side for a
// faster local pass; budgets missed that way say nothing about the product.
const workers = Math.max(1, Math.trunc(Number(process.env.MOGURI_E2E_WORKERS)) || 1);

export default defineConfig({
  testDir: "./tests/e2e",
  workers,
  fullyParallel: false,
  // A committed test.only would silently skip the rest of the suite.
  forbidOnly: ci,
  timeout: ciTime(30_000),
  expect: { timeout: ciTime(10_000) },
  // github adds each failure to the run summary, so a failed shard names its test without opening the log.
  reporter: ci ? [["list"], ["github"]] : "list",
  use: { trace: "retain-on-failure" },
});
