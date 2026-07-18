import { describe, expect, it } from "vitest";

import { buildExperimentMarkdown } from "@/features/ai/export/experiment-markdown-builder";

describe("buildExperimentMarkdown", () => {
  it("includes note mood, prompt version, metrics, and catalog data", () => {
    const markdown = buildExperimentMarkdown({
      generatedAt: "2026-07-18T00:00:00.000Z",
      experiments: [
        {
          title: "文脈長を短くする",
          hypothesis: "遅延が減る",
          changeSummary: "取得チャンクを半分にした",
          result: "平均latencyを確認中",
          blockedOn: "",
          nextStep: "evalを増やす",
          status: "in_progress",
          mood: "frustrated",
          moodNote: "比較条件が足りない",
          promptVersion: "rule-reviewer-v1",
          createdAt: "2026-07-17T00:00:00.000Z",
          beforeAfter: {
            before: { runCount: 2, successRate: 50, averageLatencyMs: 300 },
            after: { runCount: 3, successRate: 100, averageLatencyMs: 180 },
          },
        },
      ],
      promptCatalog: [{
        version: "rule-reviewer-v1",
        purpose: "ルールレビュー",
        promptSha256: "abc123",
        runCount: 5,
        successRate: 80,
        avgLatencyMs: 220,
      }],
      evalRuns: [],
    });

    expect(markdown).toContain("文脈長を短くする");
    expect(markdown).toContain("frustrated");
    expect(markdown).toContain("rule-reviewer-v1");
    expect(markdown).toContain("abc123");
    expect(markdown).toContain("Before: 2 runs");
  });

  it("renders an explicit empty state", () => {
    const markdown = buildExperimentMarkdown({
      experiments: [],
      promptCatalog: [],
      evalRuns: [],
    });
    expect(markdown).toContain("まだ実験ノートはありません。");
    expect(markdown).toContain("(データなし)");
  });
});
