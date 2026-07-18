import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callAi: vi.fn(),
}));

vi.mock("@/lib/ai/provider-gateway", () => ({
  callAi: mocks.callAi,
}));

describe("experiment note draft service", () => {
  const originalEnv = { ...process.env };
  const tempDirs: string[] = [];

  afterEach(() => {
    process.env = originalEnv;
    vi.resetModules();
    vi.clearAllMocks();
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it("only sends the authenticated user's material to the draft provider", async () => {
    const { service, db } = await loadService();
    const startedAt = new Date().toISOString();
    await db.from("ai_run_logs").insert([
      {
        user_id: "user-a",
        task_type: "rule_review",
        prompt_version: "rule-reviewer-v1",
        status: "failed",
        error_code: "A_ONLY",
        error_message: "user-a diagnostic",
        started_at: startedAt,
      },
      {
        user_id: "user-b",
        task_type: "rule_review",
        prompt_version: "rule-reviewer-v1",
        status: "failed",
        error_code: "B_ONLY",
        error_message: "user-b diagnostic",
        started_at: startedAt,
      },
    ]);
    mocks.callAi.mockResolvedValue({
      ok: true,
      data: {
        title: "draft",
        hypothesis: "hypothesis",
        changeSummary: "change",
        result: "result",
        nextStep: "next",
        tags: [],
        promptVersion: "rule-reviewer-v1",
      },
    });

    await service.draftAiExperimentNote("user-a");

    const material = JSON.stringify(mocks.callAi.mock.calls[0][0].inputJson);
    expect(material).toContain("A_ONLY");
    expect(material).toContain("user-a diagnostic");
    expect(material).not.toContain("B_ONLY");
    expect(material).not.toContain("user-b diagnostic");
  });

  async function loadService() {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-ai-draft-service-"),
    );
    tempDirs.push(tempDir);
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    process.env.NODE_ENV = "test";

    const service = await import(
      "@/features/ai/services/experiment-note-draft-service"
    );
    const { createSqliteClient } = await import("@/lib/db/sqlite-client");
    return { service, db: createSqliteClient() };
  }
});
