import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

describe("saveAiRunLog prompt payload", () => {
  const originalEnv = { ...process.env };
  const tempDirs: string[] = [];

  afterEach(() => {
    process.env = originalEnv;
    vi.resetModules();
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it("stores a redacted rendered prompt when payload logging is enabled", async () => {
    const { saveAiRunLog, db } = await loadModule();
    await db.from("privacy_settings").insert({
      user_id: "user-a",
      ai_payload_logging_enabled: true,
    });

    const { aiRunLogId } = await saveAiRunLog({
      userId: "user-a",
      taskType: "rule_review",
      provider: "mock",
      model: "mock-model",
      promptJson: {
        system: "あなたは投資ルール設計を支援するAIです。",
        user: "token sk-test-secret を含む入力",
      },
    });

    const { data } = await db
      .from("ai_run_logs")
      .select("prompt_json")
      .eq("id", aiRunLogId)
      .single();
    expect(data?.prompt_json).toMatchObject({
      system: "あなたは投資ルール設計を支援するAIです。",
    });
    expect(JSON.stringify(data?.prompt_json)).not.toContain("sk-test-secret");
  });

  it("stores no prompt payload when payload logging is disabled", async () => {
    const { saveAiRunLog, db } = await loadModule();

    const { aiRunLogId } = await saveAiRunLog({
      userId: "user-a",
      taskType: "rule_review",
      provider: "mock",
      model: "mock-model",
      inputJson: { ticker: "0000" },
      promptJson: { system: "system", user: "user content" },
    });

    const { data } = await db
      .from("ai_run_logs")
      .select("input_json, prompt_json")
      .eq("id", aiRunLogId)
      .single();
    expect(data?.input_json).toBeNull();
    expect(data?.prompt_json).toBeNull();
  });

  async function loadModule() {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-save-run-log-"),
    );
    tempDirs.push(tempDir);
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    process.env.NODE_ENV = "test";

    const { saveAiRunLog } = await import("@/lib/ai/logs/save-ai-run-log");
    const { createSqliteClient } = await import("@/lib/db/sqlite-client");
    return { saveAiRunLog, db: createSqliteClient() };
  }
});
