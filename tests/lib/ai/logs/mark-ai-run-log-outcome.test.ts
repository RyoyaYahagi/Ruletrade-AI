import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

describe("markAiRunLogOutcome", () => {
  const originalEnv = { ...process.env };
  const tempDirs: string[] = [];

  afterEach(() => {
    process.env = originalEnv;
    vi.resetModules();
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it("updates only the outcome and preserves usage columns", async () => {
    const { helper, db } = await loadHelper();
    await db.from("ai_run_logs").insert({
      id: "run-a",
      user_id: "user-a",
      status: "succeeded",
      input_tokens: 12,
      output_tokens: 34,
      estimated_cost_usd: 0.123,
      safety_passed: true,
    });

    await helper.markAiRunLogOutcome({
      aiRunLogId: "run-a",
      userId: "user-a",
      safetyPassed: false,
    });

    const { data } = await db.from("ai_run_logs").select("*").eq("id", "run-a").single();
    expect(data).toMatchObject({
      input_tokens: 12,
      output_tokens: 34,
      estimated_cost_usd: 0.123,
      safety_passed: 0,
    });
  });

  it("does not update a row owned by another user", async () => {
    const { helper, db } = await loadHelper();
    await db.from("ai_run_logs").insert({
      id: "run-b",
      user_id: "user-b",
      safety_passed: null,
    });

    await helper.markAiRunLogOutcome({
      aiRunLogId: "run-b",
      userId: "user-a",
      safetyPassed: false,
    });

    const { data } = await db.from("ai_run_logs").select("safety_passed").eq("id", "run-b").single();
    expect(data?.safety_passed).toBeNull();
  });

  async function loadHelper() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruletrade-ai-outcome-"));
    tempDirs.push(tempDir);
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    process.env.NODE_ENV = "test";
    const helper = await import("@/lib/ai/logs/mark-ai-run-log-outcome");
    const { createSqliteClient } = await import("@/lib/db/sqlite-client");
    return { helper, db: createSqliteClient() };
  }
});
