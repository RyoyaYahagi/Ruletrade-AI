import { describe, expect, it } from "vitest";

import { AI_PROMPT_CATALOG } from "@/features/ai/config/ai-prompt-registry";
import { RULE_REVIEW_PROMPT_VERSION } from "@/features/rules/prompts/rule-review-prompt";
import { THESIS_DRAFT_PROMPT_VERSION } from "@/features/rules/prompts/thesis-draft-prompt";

describe("AI prompt registry", () => {
  it("has non-empty, unique versions sourced from prompt modules", () => {
    const versions = AI_PROMPT_CATALOG.map((entry) => entry.version);
    expect(versions.every((version) => version.length > 0)).toBe(true);
    expect(new Set(versions).size).toBe(versions.length);
    expect(AI_PROMPT_CATALOG.find((entry) => entry.taskType === "rule_review")?.version).toBe(
      RULE_REVIEW_PROMPT_VERSION,
    );
    expect(AI_PROMPT_CATALOG.find((entry) => entry.taskType === "rule_draft_generation")?.version).toBe(
      THESIS_DRAFT_PROMPT_VERSION,
    );
    expect(AI_PROMPT_CATALOG.every((entry) => entry.systemPrompt.trim().length > 0)).toBe(true);
  });
});
