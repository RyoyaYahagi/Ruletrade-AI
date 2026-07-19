import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { RULE_REVIEW_EVAL_CASES } from "@/lib/evals/eval-case-fixtures";

describe("seedEvalCases", () => {
  const originalEnv = { ...process.env };
  const tempDirs: string[] = [];

  afterEach(() => {
    process.env = originalEnv;
    vi.resetModules();
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it("inserts fixture cases and loads them as active rule_review cases", async () => {
    const { seeder, loader } = await loadSeeder();

    const result = await seeder.seedEvalCases(RULE_REVIEW_EVAL_CASES);
    expect(result).toEqual({
      inserted: RULE_REVIEW_EVAL_CASES.length,
      updated: 0,
    });

    const cases = await loader.loadActiveEvalCases({ taskType: "rule_review" });
    expect(cases).toHaveLength(RULE_REVIEW_EVAL_CASES.length);

    const stopLossCase = cases.find(
      (row: Record<string, unknown>) =>
        row.case_key === "missing_stop_loss_should_fail",
    );
    expect(stopLossCase).toBeDefined();
    expect(stopLossCase?.input_json).toMatchObject({
      stockName: "サンプル電機",
    });
    expect(stopLossCase?.expected_json).toMatchObject({
      expectedFailedChecks: ["stop_loss_defined"],
    });
  });

  it("updates existing cases by case_key instead of duplicating them", async () => {
    const { seeder, loader } = await loadSeeder();

    await seeder.seedEvalCases(RULE_REVIEW_EVAL_CASES);
    const result = await seeder.seedEvalCases([
      {
        ...RULE_REVIEW_EVAL_CASES[0],
        title: "更新後のタイトル",
      },
    ]);
    expect(result).toEqual({ inserted: 0, updated: 1 });

    const cases = await loader.loadActiveEvalCases({ taskType: "rule_review" });
    expect(cases).toHaveLength(RULE_REVIEW_EVAL_CASES.length);
    const updatedCase = cases.find(
      (row: Record<string, unknown>) =>
        row.case_key === RULE_REVIEW_EVAL_CASES[0].caseKey,
    );
    expect(updatedCase?.title).toBe("更新後のタイトル");
  });

  it("does not reactivate a manually deactivated case on reseed", async () => {
    const { seeder, loader, db } = await loadSeeder();

    await seeder.seedEvalCases(RULE_REVIEW_EVAL_CASES);
    const { error } = await db
      .from("eval_cases")
      .update({ is_active: false })
      .eq("case_key", RULE_REVIEW_EVAL_CASES[0].caseKey);
    expect(error).toBeNull();

    await seeder.seedEvalCases(RULE_REVIEW_EVAL_CASES);

    const cases = await loader.loadActiveEvalCases({ taskType: "rule_review" });
    expect(cases).toHaveLength(RULE_REVIEW_EVAL_CASES.length - 1);
  });

  it("rejects duplicate case keys before writing anything", async () => {
    const { seeder, loader } = await loadSeeder();

    await expect(
      seeder.seedEvalCases([
        RULE_REVIEW_EVAL_CASES[0],
        RULE_REVIEW_EVAL_CASES[0],
      ]),
    ).rejects.toThrow(/Duplicate eval case key/);

    const cases = await loader.loadActiveEvalCases({ taskType: "rule_review" });
    expect(cases).toHaveLength(0);
  });

  async function loadSeeder() {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-eval-seed-"),
    );
    tempDirs.push(tempDir);
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    process.env.NODE_ENV = "test";

    const seeder = await import("@/lib/evals/seed-eval-cases");
    const loader = await import("@/lib/evals/eval-case-loader");
    const { createSqliteClient } = await import("@/lib/db/sqlite-client");
    return { seeder, loader, db: createSqliteClient() };
  }
});
