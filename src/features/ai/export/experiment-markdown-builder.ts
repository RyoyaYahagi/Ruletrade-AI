export type ExperimentMarkdownInput = {
  generatedAt?: string;
  experiments: Array<{
    title: string;
    hypothesis: string;
    changeSummary: string;
    result: string;
    blockedOn: string;
    nextStep: string;
    status: string;
    mood: string;
    moodNote: string;
    promptVersion: string | null;
    createdAt: string;
    beforeAfter: {
      before: { runCount: number; successRate: number | null; averageLatencyMs: number | null } | null;
      after: { runCount: number; successRate: number | null; averageLatencyMs: number | null } | null;
    };
  }>;
  promptCatalog: Array<{
    version: string;
    purpose: string;
    promptSha256: string;
    runCount: number;
    successRate: number | null;
    avgLatencyMs: number | null;
  }>;
  evalRuns: Array<{
    promptVersion: string;
    status: string;
    f1: number | null;
    safetyPassRate: number | null;
    schemaValidRate: number | null;
    passedCases: number | null;
    totalCases: number | null;
    completedAt: string | null;
  }>;
};

export function buildExperimentMarkdown(input: ExperimentMarkdownInput): string {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const lines = [
    "# LLM実験記録",
    "",
    `生成日時: ${generatedAt}`,
    "",
    "## 実験ノート",
    "",
  ];

  if (input.experiments.length === 0) {
    lines.push("まだ実験ノートはありません。", "");
  } else {
    for (const experiment of input.experiments) {
      lines.push(
        `### ${escapeMarkdown(experiment.title)}`,
        "",
        `- 作成日: ${experiment.createdAt}`,
        `- 状態: ${experiment.status}`,
        `- 気持ち: ${experiment.mood}${experiment.moodNote ? ` — ${escapeMarkdown(experiment.moodNote)}` : ""}`,
        `- Prompt version: ${experiment.promptVersion ?? "未設定"}`,
        "",
        `**仮説**  \n${escapeMarkdown(experiment.hypothesis) || "-"}`,
        "",
        `**変更・工夫**  \n${escapeMarkdown(experiment.changeSummary) || "-"}`,
        "",
        `**結果**  \n${escapeMarkdown(experiment.result) || "-"}`,
        "",
        `**詰まり**  \n${escapeMarkdown(experiment.blockedOn) || "-"}`,
        "",
        `**次の一手**  \n${escapeMarkdown(experiment.nextStep) || "-"}`,
        "",
        `Before: ${formatMetrics(experiment.beforeAfter.before)}`,
        `After: ${formatMetrics(experiment.beforeAfter.after)}`,
        "",
      );
    }
  }

  lines.push(
    "## プロンプト別メトリクス",
    "",
    "| Version | 実行数 | 成功率 | 平均latency |",
    "| --- | ---: | ---: | ---: |",
  );
  if (input.promptCatalog.length === 0) {
    lines.push("| (データなし) | - | - | - |", "");
  } else {
    for (const prompt of input.promptCatalog) {
      lines.push(`| ${escapeCell(prompt.version)} | ${prompt.runCount} | ${formatPercent(prompt.successRate)} | ${prompt.avgLatencyMs === null ? "-" : `${prompt.avgLatencyMs}ms`} |`);
    }
    lines.push("");
  }

  lines.push(
    "## 評価結果",
    "",
    "| Version | 状態 | F1 | Safety | Schema | Cases | 完了日時 |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
  );
  if (input.evalRuns.length === 0) {
    lines.push("| (データなし) | - | - | - | - | - | - |", "");
  } else {
    for (const run of input.evalRuns) {
      lines.push(`| ${escapeCell(run.promptVersion)} | ${escapeCell(run.status)} | ${formatNumber(run.f1)} | ${formatRatio(run.safetyPassRate)} | ${formatRatio(run.schemaValidRate)} | ${run.passedCases ?? "-"} / ${run.totalCases ?? "-"} | ${run.completedAt ?? "-"} |`);
    }
    lines.push("");
  }

  lines.push(
    "## プロンプトカタログ",
    "",
    "| Version | 目的 | sha256 |",
    "| --- | --- | --- |",
  );
  if (input.promptCatalog.length === 0) {
    lines.push("| (データなし) | - | - |", "");
  } else {
    for (const prompt of input.promptCatalog) {
      lines.push(`| ${escapeCell(prompt.version)} | ${escapeCell(prompt.purpose)} | ${escapeCell(prompt.promptSha256)} |`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function formatMetrics(metrics: ExperimentMarkdownInput["experiments"][number]["beforeAfter"]["before"]) {
  if (!metrics) return "データなし";
  return `${metrics.runCount} runs / 成功率 ${formatPercent(metrics.successRate)} / latency ${metrics.averageLatencyMs === null ? "-" : `${metrics.averageLatencyMs}ms`}`;
}

function formatPercent(value: number | null) {
  return value === null ? "-" : `${value.toFixed(1)}%`;
}

function formatRatio(value: number | null) {
  return value === null ? "-" : `${(value * 100).toFixed(1)}%`;
}

function formatNumber(value: number | null) {
  return value === null ? "-" : value.toFixed(3);
}

function escapeMarkdown(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll("\n", "  \n");
}

function escapeCell(value: string) {
  return escapeMarkdown(value).replaceAll("|", "\\|");
}
