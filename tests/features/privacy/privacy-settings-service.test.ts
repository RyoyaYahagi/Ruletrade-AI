import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

describe("updatePrivacySettings payload deletion", () => {
  const originalEnv = { ...process.env };
  const tempDirs: string[] = [];

  afterEach(() => {
    process.env = originalEnv;
    vi.resetModules();
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it("clears stored ai_run_logs and trace payloads when payload logging is turned off", async () => {
    const { service, db } = await loadService();

    await db.from("privacy_settings").insert({
      user_id: "user-a",
      ai_payload_logging_enabled: true,
    });
    await db.from("ai_run_logs").insert([
      {
        user_id: "user-a",
        task_type: "rule_review",
        provider: "mock",
        model: "mock-model",
        status: "succeeded",
        input_json: { ticker: "0000" },
        prompt_json: { system: "system", user: "user content" },
        output_json: { summary: "result" },
        started_at: "2026-07-19T00:00:00.000Z",
      },
      {
        user_id: "user-b",
        task_type: "rule_review",
        provider: "mock",
        model: "mock-model",
        status: "succeeded",
        input_json: { ticker: "1111" },
        prompt_json: { system: "system-b", user: "user-b content" },
        output_json: { summary: "result-b" },
        started_at: "2026-07-19T00:00:00.000Z",
      },
    ]);
    await db.from("rule_ai_trace_records").insert({
      user_id: "user-a",
      session_id: "session-a",
      trace_type: "thesis_draft",
      status: "succeeded",
      answer_context_hash: "hash",
      input_json: JSON.stringify({ q: "input" }),
      output_json: JSON.stringify({ a: "output" }),
      input_hash: "hash-in",
      output_hash: "hash-out",
      redaction_version: "rule-trace-v1",
      expires_at: "2027-01-01T00:00:00.000Z",
    });

    await service.updatePrivacySettings({
      userId: "user-a",
      aiPayloadLoggingEnabled: false,
    });

    const { data: userARun } = await db
      .from("ai_run_logs")
      .select("input_json, prompt_json, output_json")
      .eq("user_id", "user-a")
      .single();
    expect(userARun?.input_json).toBeNull();
    expect(userARun?.prompt_json).toBeNull();
    expect(userARun?.output_json).toBeNull();

    const { data: userBRun } = await db
      .from("ai_run_logs")
      .select("input_json, prompt_json, output_json")
      .eq("user_id", "user-b")
      .single();
    expect(userBRun?.prompt_json).toMatchObject({ system: "system-b" });
    expect(userBRun?.output_json).toMatchObject({ summary: "result-b" });

    const { data: trace } = await db
      .from("rule_ai_trace_records")
      .select("input_json, output_json")
      .eq("user_id", "user-a")
      .single();
    expect(trace?.input_json).toBeNull();
    expect(trace?.output_json).toBeNull();
  });

  it("keeps stored payloads when payload logging stays enabled", async () => {
    const { service, db } = await loadService();

    await db.from("ai_run_logs").insert({
      user_id: "user-a",
      task_type: "rule_review",
      provider: "mock",
      model: "mock-model",
      status: "succeeded",
      prompt_json: { system: "system", user: "user content" },
      started_at: "2026-07-19T00:00:00.000Z",
    });

    await service.updatePrivacySettings({
      userId: "user-a",
      aiPayloadLoggingEnabled: true,
    });

    const { data } = await db
      .from("ai_run_logs")
      .select("prompt_json")
      .eq("user_id", "user-a")
      .single();
    expect(data?.prompt_json).toMatchObject({ system: "system" });
  });

  it("can disable payload logging before any AI run log exists", async () => {
    const { service, db } = await loadService();

    await db.from("privacy_settings").insert({
      user_id: "user-a",
      ai_payload_logging_enabled: true,
    });

    await expect(
      service.updatePrivacySettings({
        userId: "user-a",
        aiPayloadLoggingEnabled: false,
      }),
    ).resolves.toBeDefined();
  });

  it("updates the existing settings row so enabling payload logging survives reload", async () => {
    const { service, db } = await loadService();

    await db.from("privacy_settings").insert({
      user_id: "user-a",
      ai_payload_logging_enabled: false,
    });

    await service.updatePrivacySettings({
      userId: "user-a",
      aiPayloadLoggingEnabled: true,
    });

    const { settings } = await service.getOrCreatePrivacySettings({
      userId: "user-a",
    });
    expect(settings.ai_payload_logging_enabled).toBe(1);
  });

  async function loadService() {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-privacy-settings-"),
    );
    tempDirs.push(tempDir);
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    process.env.NODE_ENV = "test";

    const service = await import(
      "@/features/privacy/services/privacy-settings-service"
    );
    const { createSqliteClient } = await import("@/lib/db/sqlite-client");
    return { service, db: createSqliteClient() };
  }
});
