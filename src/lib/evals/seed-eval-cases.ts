import "server-only";

import { createDatabaseClient } from "@/lib/db/database-client";
import { EvalCaseSchema, type EvalCase } from "@/schemas/evals/eval-case-schema";

export async function seedEvalCases(cases: EvalCase[]) {
  // 部分的に書き込まれた状態を残さないため、書き込み前に全件を検証する。
  const parsed = cases.map((evalCase) => EvalCaseSchema.parse(evalCase));

  const seenKeys = new Set<string>();
  for (const evalCase of parsed) {
    if (seenKeys.has(evalCase.caseKey)) {
      throw new Error(`Duplicate eval case key: ${evalCase.caseKey}`);
    }
    seenKeys.add(evalCase.caseKey);
  }

  const db = await createDatabaseClient();
  let inserted = 0;
  let updated = 0;

  for (const evalCase of parsed) {
    const { data: existing, error: selectError } = await db
      .from("eval_cases")
      .select("id")
      .eq("case_key", evalCase.caseKey)
      .maybeSingle();

    if (selectError) {
      throw selectError;
    }

    const row = {
      case_key: evalCase.caseKey,
      title: evalCase.title,
      description: evalCase.description ?? null,
      task_type: evalCase.taskType,
      input_json: evalCase.inputJson,
      expected_json: evalCase.expectedJson,
      tags: evalCase.tags,
      difficulty: evalCase.difficulty,
    };

    if (existing) {
      // is_active は更新時に触らない: 手動で無効化したケースを
      // 再シードで勝手に復活させないため。
      const { error } = await db
        .from("eval_cases")
        .update(row)
        .eq("id", String(existing.id));

      if (error) {
        throw error;
      }
      updated += 1;
    } else {
      const { error } = await db
        .from("eval_cases")
        .insert({ ...row, is_active: true });

      if (error) {
        throw error;
      }
      inserted += 1;
    }
  }

  return { inserted, updated };
}
