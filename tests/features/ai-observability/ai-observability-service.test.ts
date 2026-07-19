import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

describe("AI observability service", () => {
  const originalEnv = { ...process.env };
  const tempDirs: string[] = [];

  afterEach(() => {
    process.env = originalEnv;
    vi.resetModules();
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it("returns only the requesting user's runs and experiment notes", async () => {
    const { service, db } = await loadService();

    await db.from("ai_run_logs").insert([
      {
        user_id: "user-a",
        task_type: "rule_review",
        provider: "mock",
        model: "mock-model",
        prompt_version: "rule-reviewer-v1",
        status: "succeeded",
        schema_valid: true,
        safety_passed: true,
        input_tokens: 10,
        output_tokens: 20,
        estimated_cost_usd: 0.01,
        latency_ms: 120,
        input_json: { answer: "private-a" },
        output_json: { result: "ok" },
        error_message: "provider details: sk-test-secret",
        started_at: "2026-07-18T01:00:00.000Z",
      },
      {
        user_id: "user-b",
        task_type: "holistic_review",
        provider: "mock",
        model: "mock-model",
        prompt_version: "holistic-review-v1",
        status: "failed",
        started_at: "2026-07-18T02:00:00.000Z",
      },
    ]);
    await db.from("ai_experiment_notes").insert([
      {
        user_id: "user-a",
        title: "Aの実験",
        hypothesis: "Aの仮説",
        change_summary: "Aの変更",
        tags_json: ["a"],
      },
      {
        user_id: "user-b",
        title: "Bの実験",
        hypothesis: "Bの仮説",
        change_summary: "Bの変更",
      },
    ]);

    const dashboard = await service.getAiDeveloperDashboard("user-a");

    expect(dashboard.runs).toHaveLength(1);
    expect(dashboard.runs[0]).toMatchObject({
      taskType: "rule_review",
      promptVersion: "rule-reviewer-v1",
      inputPreview: null,
      promptPreview: null,
      outputPreview: null,
      errorMessage: "provider details: [REDACTED]",
    });
    expect(dashboard.experiments).toHaveLength(1);
    expect(dashboard.experiments[0]).toMatchObject({
      title: "Aの実験",
      tags: ["a"],
    });
    expect(dashboard.summary).toMatchObject({
      runCount: 1,
      successRate: 100,
      totalCostUsd: 0.01,
      averageLatencyMs: 120,
      promptVersionCount: 1,
    });
  });

  it("redacts sensitive-looking experiment note values before saving", async () => {
    const { service, db } = await loadService();

    await service.createAiExperimentNote("user-a", {
      title: "API key handling",
      hypothesis: "Bearer secret-token should never persist",
      changeSummary: "Used sk-test-secret in a local experiment",
      result: "done",
      blockedOn: "",
      nextStep: "",
      status: "validated",
      promptVersion: "rule-reviewer-v1",
      provider: "mock",
      model: "mock-model",
      tags: ["security"],
    });

    const { data } = await db
      .from("ai_experiment_notes")
      .select("title, hypothesis, change_summary")
      .eq("user_id", "user-a");

    expect(data[0]).toEqual({
      title: "API key handling",
      hypothesis: "[REDACTED] should never persist",
      change_summary: "Used [REDACTED] in a local experiment",
    });
  });

  it("keeps all-time totals separate from the recent display window", async () => {
    const { service, db } = await loadService();
    const now = Date.now();
    await db.from("ai_run_logs").insert(
      Array.from({ length: 120 }, (_, index) => ({
        user_id: "user-a",
        task_type: "rule_review",
        provider: "mock",
        model: "mock-model",
        prompt_version: index < 60 ? "rule-reviewer-v1" : "thesis-draft-v2",
        status: index < 90 ? "succeeded" : "failed",
        latency_ms: 100 + index,
        estimated_cost_usd: 0.001,
        started_at: new Date(now - index * 60 * 60 * 1000).toISOString(),
      })),
    );
    await db.from("ai_run_logs").insert({
      user_id: "user-b",
      task_type: "rule_review",
      prompt_version: "rule-reviewer-v1",
      status: "succeeded",
      started_at: new Date(now).toISOString(),
    });

    const dashboard = await service.getAiDeveloperDashboard("user-a");
    expect(dashboard.summary.totals.runCount).toBe(120);
    expect(dashboard.summary.recent.runCount).toBe(100);
    expect(dashboard.promptVersionStats).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ promptVersion: "rule-reviewer-v1", runCount: 60 }),
        expect.objectContaining({ promptVersion: "thesis-draft-v2", runCount: 60 }),
      ]),
    );
    expect(dashboard.dailySeries.length).toBeGreaterThan(0);
  });

  it("round-trips mood fields and defaults legacy values", async () => {
    const { service, db } = await loadService();
    await service.createAiExperimentNote("user-a", {
      title: "Mood test",
      hypothesis: "記録すると振り返りやすい",
      changeSummary: "感情フィールドを追加",
      result: "保存できた",
      blockedOn: "",
      nextStep: "続ける",
      status: "validated",
      mood: "frustrated",
      moodNote: "評価ケース不足で詰まった",
      promptVersion: "rule-reviewer-v1",
      provider: "mock",
      model: "mock-model",
      tags: [],
    });
    await db.from("ai_experiment_notes").insert({
      user_id: "user-a",
      title: "Legacy mood",
      hypothesis: "legacy",
      change_summary: "legacy",
      mood: "old-value",
    });

    const dashboard = await service.getAiDeveloperDashboard("user-a");
    expect(dashboard.experiments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          mood: "frustrated",
          moodNote: "評価ケース不足で詰まった",
        }),
        expect.objectContaining({
          title: "Legacy mood",
          mood: "neutral",
          moodNote: "",
        }),
      ]),
    );
  });

  it("exposes a redacted output for developer diagnosis when payload logging is enabled", async () => {
    const { service, db } = await loadService();

    await db.from("privacy_settings").insert({
      user_id: "user-a",
      ai_memory_enabled: true,
      ai_logging_enabled: true,
      ai_payload_logging_enabled: true,
    });
    await db.from("ai_run_logs").insert({
      user_id: "user-a",
      task_type: "rule_review",
      status: "succeeded",
      safety_passed: false,
      input_json: { prompt: "visible for the opted-in developer" },
      prompt_json: { system: "system prompt text", user: "rendered user prompt" },
      output_json: { unsafe: "must stay hidden" },
      started_at: "2026-07-18T03:00:00.000Z",
    });

    const dashboard = await service.getAiDeveloperDashboard("user-a");

    expect(dashboard.runs[0]).toMatchObject({
      inputPreview: expect.stringContaining(
        "visible for the opted-in developer",
      ),
      promptPreview: expect.stringContaining("rendered user prompt"),
      outputPreview: expect.stringContaining("must stay hidden"),
    });
  });

  it("aggregates shared evals and user-scoped trace outcomes", async () => {
    const { service, db } = await loadService();
    await db.from("eval_runs").insert({
      id: "eval-a",
      run_name: "rule review smoke",
      task_type: "rule_review",
      provider: "mock",
      model: "mock-model",
      prompt_version: "rule-reviewer-v1",
      status: "completed",
      f1: 0.8,
      safety_pass_rate: 1,
      schema_valid_rate: 0.9,
      passed_cases: 8,
      total_cases: 10,
      completed_at: "2026-07-18T04:00:00.000Z",
    });
    await db.from("rule_ai_trace_records").insert([
      {
        id: "trace-a-cache",
        user_id: "user-a",
        session_id: "session-a",
        status: "cache_hit",
        trace_type: "rule_review",
        answer_context_hash: "hash-cache",
        input_hash: "input-cache",
        output_hash: "output-cache",
        compliance_passed: true,
        redaction_version: "v1",
        expires_at: "2026-08-18T04:00:00.000Z",
        created_at: "2026-07-18T04:00:00.000Z",
      },
      {
        id: "trace-a-blocked",
        user_id: "user-a",
        session_id: "session-a",
        status: "blocked",
        trace_type: "rule_review",
        answer_context_hash: "hash-blocked",
        input_hash: "input-blocked",
        output_hash: "output-blocked",
        compliance_passed: false,
        redaction_version: "v1",
        expires_at: "2026-08-18T05:00:00.000Z",
        question_key: "risk",
        prompt_version: "rule-reviewer-v1",
        created_at: "2026-07-18T05:00:00.000Z",
      },
      {
        id: "trace-b-blocked",
        user_id: "user-b",
        session_id: "session-b",
        status: "blocked",
        trace_type: "rule_review",
        answer_context_hash: "hash-b",
        input_hash: "input-b",
        output_hash: "output-b",
        compliance_passed: false,
        redaction_version: "v1",
        expires_at: "2026-08-18T06:00:00.000Z",
        created_at: "2026-07-18T06:00:00.000Z",
      },
    ]);

    const dashboard = await service.getAiDeveloperDashboard("user-a");

    expect(dashboard.evalRuns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "eval-a",
          promptVersion: "rule-reviewer-v1",
          f1: 0.8,
        }),
      ]),
    );
    expect(dashboard.traceStats).toEqual({
      cacheHitCount: 1,
      cacheHitRate: 50,
      blockedCount: 1,
      compliancePassRate: 50,
      totalCount: 2,
    });
    expect(dashboard.blockedTraces).toEqual([
      expect.objectContaining({ id: "trace-a-blocked" }),
    ]);
  });

  async function loadService() {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-ai-observability-"),
    );
    tempDirs.push(tempDir);
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    process.env.NODE_ENV = "test";

    const service =
      await import("@/features/ai/services/ai-observability-service");
    const { createSqliteClient } = await import("@/lib/db/sqlite-client");
    return { service, db: createSqliteClient() };
  }
});
