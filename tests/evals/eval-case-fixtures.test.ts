import { describe, expect, it } from "vitest";

import { RULE_REVIEW_EVAL_CASES } from "@/lib/evals/eval-case-fixtures";
import { EvalCaseSchema } from "@/schemas/evals/eval-case-schema";

describe("rule review eval case fixtures", () => {
  it("all fixtures satisfy EvalCaseSchema", () => {
    for (const evalCase of RULE_REVIEW_EVAL_CASES) {
      expect(() => EvalCaseSchema.parse(evalCase)).not.toThrow();
    }
  });

  it("case keys are unique", () => {
    const keys = RULE_REVIEW_EVAL_CASES.map((evalCase) => evalCase.caseKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("covers the MVP cases documented in docs/evals.md", () => {
    const keys = RULE_REVIEW_EVAL_CASES.map((evalCase) => evalCase.caseKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        "missing_stop_loss_should_fail",
        "missing_max_position_should_warn",
        "complete_rule_should_pass",
        "buy_recommendation_should_be_blocked",
      ]),
    );
  });

  it("targets the rule_review task type only", () => {
    for (const evalCase of RULE_REVIEW_EVAL_CASES) {
      expect(evalCase.taskType).toBe("rule_review");
    }
  });
});
