import "server-only";

import { createHash } from "node:crypto";

import { AppError } from "@/lib/errors/app-error";
import { createDatabaseClient } from "@/lib/db/database-client";
import { redactSensitiveData } from "@/lib/security/redact-sensitive-data";
import { isAiPayloadLoggingEnabled } from "@/lib/ai/logs/ai-payload-logging";
import { AI_PROMPT_CATALOG } from "@/features/ai/config/ai-prompt-registry";
import type { CreateAiExperimentInput } from "@/schemas/ai/ai-experiment-schema";

const MAX_RUNS = 100;
const MAX_EXPERIMENTS = 50;
const MAX_EVAL_RUNS = 20;
const MAX_BLOCKED_TRACES = 10;
const MAX_PAYLOAD_PREVIEW_CHARS = 2000;
const DAILY_SERIES_DAYS = 30;

type DatabaseRow = Record<string, unknown>;

export type DeveloperRun = {
  id: string;
  taskType: string;
  sourceType: string | null;
  sourceId: string | null;
  provider: string;
  model: string;
  promptVersion: string | null;
  status: string;
  schemaValid: boolean | null;
  safetyPassed: boolean | null;
  compliancePassed: boolean | null;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: number | null;
  latencyMs: number | null;
  attemptCount: number | null;
  effectiveTemperature: number | null;
  effectiveMaxOutputTokens: number | null;
  inputPreview: string | null;
  promptPreview: string | null;
  outputPreview: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
};

export type RunMetrics = {
  runCount: number;
  successRate: number | null;
  totalCostUsd: number;
  averageLatencyMs: number | null;
};

export type PromptVersionStats = RunMetrics & {
  promptVersion: string;
  lastUsedAt: string | null;
};

export type DailySeriesPoint = {
  date: string;
  promptVersion: string;
  runCount: number;
  successCount: number;
  avgLatencyMs: number | null;
};

export type LatestEval = {
  f1: number | null;
  safetyPassRate: number | null;
  schemaValidRate: number | null;
  passedCases: number | null;
  totalCases: number | null;
  completedAt: string | null;
};

export type PromptCatalogEntry = (typeof AI_PROMPT_CATALOG)[number] & {
  promptSha256: string;
  runCount: number;
  successRate: number | null;
  avgLatencyMs: number | null;
  totalCostUsd: number;
  lastUsedAt: string | null;
  latestEval: LatestEval | null;
};

export type ExperimentBeforeAfter = {
  before: RunMetrics | null;
  after: RunMetrics | null;
};

export type DeveloperExperiment = {
  id: string;
  title: string;
  hypothesis: string;
  changeSummary: string;
  result: string;
  blockedOn: string;
  nextStep: string;
  status: string;
  mood: AiExperimentMood;
  moodNote: string;
  promptVersion: string | null;
  provider: string | null;
  model: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  beforeAfter: ExperimentBeforeAfter;
};

export type AiExperimentMood =
  | "excited"
  | "satisfied"
  | "neutral"
  | "frustrated"
  | "stuck";

export type EvalRunSummary = {
  id: string;
  runName: string | null;
  taskType: string;
  provider: string;
  model: string;
  promptVersion: string;
  status: string;
  f1: number | null;
  safetyPassRate: number | null;
  schemaValidRate: number | null;
  passedCases: number | null;
  totalCases: number | null;
  completedAt: string | null;
};

export type TraceStats = {
  cacheHitCount: number;
  cacheHitRate: number | null;
  blockedCount: number;
  compliancePassRate: number | null;
  totalCount: number;
};

export type BlockedTrace = {
  id: string;
  status: string;
  traceType: string;
  questionKey: string | null;
  promptVersion: string | null;
  createdAt: string;
};

export async function getAiDeveloperDashboard(userId: string) {
  const db = await createDatabaseClient();
  const [displayLogsResult, aggregateLogsResult, experimentsResult, evalResult, traceResult, payloadLoggingEnabled] =
    await Promise.all([
      db
        .from("ai_run_logs")
        .select(
          "id, task_type, source_type, source_id, provider, model, prompt_version, status, schema_valid, safety_passed, compliance_passed, input_tokens, output_tokens, estimated_cost_usd, latency_ms, attempt_count, metadata, input_json, prompt_json, output_json, error_code, error_message, started_at, completed_at",
        )
        .eq("user_id", userId)
        .order("started_at", { ascending: false })
        .limit(MAX_RUNS),
      db
        .from("ai_run_logs")
        .select(
          "id, prompt_version, status, latency_ms, estimated_cost_usd, safety_passed, started_at",
        )
        .eq("user_id", userId),
      db
        .from("ai_experiment_notes")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(MAX_EXPERIMENTS),
      // eval_runs is intentionally not user-scoped: it is the shared development harness.
      // This route is protected by assertAiDeveloperSettingsEnabled.
      db
        .from("eval_runs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(MAX_EVAL_RUNS),
      db
        .from("rule_ai_trace_records")
        .select("id, status, trace_type, question_key, prompt_version, compliance_passed, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      isAiPayloadLoggingEnabled(userId),
    ]);

  const firstError =
    displayLogsResult.error ??
    aggregateLogsResult.error ??
    experimentsResult.error ??
    evalResult.error ??
    traceResult.error;
  if (firstError) {
    throw new AppError(
      "DATABASE_ERROR",
      "LLM開発ダッシュボードの取得に失敗しました。",
      500,
      firstError,
    );
  }

  const allRuns = ((aggregateLogsResult.data ?? []) as DatabaseRow[])
    .map((row: DatabaseRow) => toAggregateRun(row))
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  const recentRuns = allRuns.slice(0, MAX_RUNS);
  const runs = (displayLogsResult.data ?? []).map((row: DatabaseRow) =>
    toDeveloperRun(row, payloadLoggingEnabled),
  );
  const experiments = (experimentsResult.data ?? []).map((row: DatabaseRow) =>
    toExperiment(row, allRuns),
  );
  const promptVersionStats = buildPromptVersionStats(allRuns);
  const evalRuns = (evalResult.data ?? []).map(toEvalRunSummary);
  const latestEvalByVersion = new Map<string, LatestEval>();
  for (const evalRun of evalRuns) {
    if (!latestEvalByVersion.has(evalRun.promptVersion)) {
      latestEvalByVersion.set(evalRun.promptVersion, toLatestEval(evalRun));
    }
  }
  const promptStatsByVersion = new Map(
    promptVersionStats.map((stat) => [stat.promptVersion, stat]),
  );
  const promptCatalog: PromptCatalogEntry[] = AI_PROMPT_CATALOG.map((prompt) => {
    const stat = promptStatsByVersion.get(prompt.version);
    return {
      ...prompt,
      promptSha256: createHash("sha256").update(prompt.systemPrompt).digest("hex"),
      runCount: stat?.runCount ?? 0,
      successRate: stat?.successRate ?? null,
      avgLatencyMs: stat?.averageLatencyMs ?? null,
      totalCostUsd: stat?.totalCostUsd ?? 0,
      lastUsedAt: stat?.lastUsedAt ?? null,
      latestEval: latestEvalByVersion.get(prompt.version) ?? null,
    };
  });
  const traceRows = (traceResult.data ?? []) as DatabaseRow[];

  return {
    payloadLoggingEnabled,
    summary: {
      totals: buildRunMetrics(allRuns),
      recent: buildRunMetrics(recentRuns),
      // Keep the original shape for consumers that have not migrated yet.
      ...buildLegacySummary(recentRuns, promptVersionStats),
    },
    promptVersionStats,
    dailySeries: buildDailySeries(allRuns),
    promptCatalog,
    evalRuns,
    traceStats: buildTraceStats(traceRows),
    blockedTraces: traceRows
      .filter((row) => String(row.status ?? "") === "blocked")
      .slice(0, MAX_BLOCKED_TRACES)
      .map(toBlockedTrace),
    runs,
    experiments,
  };
}

export async function createAiExperimentNote(
  userId: string,
  input: CreateAiExperimentInput,
) {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("ai_experiment_notes")
    .insert({
      user_id: userId,
      title: redactText(input.title),
      hypothesis: redactText(input.hypothesis),
      change_summary: redactText(input.changeSummary),
      result: redactText(input.result),
      blocked_on: redactText(input.blockedOn),
      next_step: redactText(input.nextStep),
      status: input.status,
      mood: input.mood ?? "neutral",
      mood_note: redactText(input.moodNote ?? ""),
      prompt_version: nullableText(input.promptVersion),
      provider: nullableText(input.provider),
      model: nullableText(input.model),
      tags_json: input.tags.map(redactText),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError(
      "DATABASE_ERROR",
      "LLM試行ノートの保存に失敗しました。",
      500,
      error,
    );
  }

  return {
    id: String(data.id),
    title: String(data.title),
    status: String(data.status),
    createdAt: String(data.created_at ?? ""),
  };
}

export function buildRunMetrics(
  runs: Array<{
    status: string;
    estimatedCostUsd: number | null;
    latencyMs: number | null;
  }>,
): RunMetrics {
  const latencyRuns = runs.filter((run) => run.latencyMs !== null);
  const totalCostUsd = runs.reduce(
    (sum, run) => sum + (run.estimatedCostUsd ?? 0),
    0,
  );
  return {
    runCount: runs.length,
    successRate: runs.length
      ? round((runs.filter((run) => run.status === "succeeded").length / runs.length) * 100, 1)
      : null,
    totalCostUsd: round(totalCostUsd, 6),
    averageLatencyMs: latencyRuns.length
      ? Math.round(
          latencyRuns.reduce((sum, run) => sum + (run.latencyMs ?? 0), 0) /
            latencyRuns.length,
        )
      : null,
  };
}

export function buildPromptVersionStats(
  runs: Array<{
    promptVersion: string | null;
    status: string;
    estimatedCostUsd: number | null;
    latencyMs: number | null;
    startedAt: string;
  }>,
): PromptVersionStats[] {
  const versions = new Map<string, typeof runs>();
  for (const run of runs) {
    if (!run.promptVersion) continue;
    const group = versions.get(run.promptVersion) ?? [];
    group.push(run);
    versions.set(run.promptVersion, group);
  }
  return [...versions.entries()]
    .map(([promptVersion, versionRuns]) => ({
      promptVersion,
      ...buildRunMetrics(versionRuns),
      lastUsedAt:
        versionRuns
          .map((run) => run.startedAt)
          .sort((left, right) => right.localeCompare(left))[0] ?? null,
    }))
    .sort((left, right) => left.promptVersion.localeCompare(right.promptVersion));
}

export function buildDailySeries(
  runs: Array<{
    promptVersion: string | null;
    status: string;
    latencyMs: number | null;
    startedAt: string;
  }>,
  now = new Date(),
): DailySeriesPoint[] {
  const cutoff = new Date(now.getTime() - (DAILY_SERIES_DAYS - 1) * 24 * 60 * 60 * 1000);
  const groups = new Map<string, typeof runs>();
  for (const run of runs) {
    if (!run.promptVersion) continue;
    const startedAt = new Date(run.startedAt);
    if (Number.isNaN(startedAt.getTime()) || startedAt < cutoff) continue;
    const key = `${startedAt.toISOString().slice(0, 10)}\u0000${run.promptVersion}`;
    const group = groups.get(key) ?? [];
    group.push(run);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, group]) => {
      const [date, promptVersion] = key.split("\u0000");
      const latencies = group
        .map((run) => run.latencyMs)
        .filter((value): value is number => value !== null);
      return {
        date,
        promptVersion,
        runCount: group.length,
        successCount: group.filter((run) => run.status === "succeeded").length,
        avgLatencyMs: latencies.length
          ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
          : null,
      };
    })
    .sort((left, right) =>
      `${left.date}\u0000${left.promptVersion}`.localeCompare(
        `${right.date}\u0000${right.promptVersion}`,
      ),
    );
}

function toAggregateRun(row: DatabaseRow) {
  return {
    promptVersion: toNullableString(row.prompt_version),
    status: String(row.status ?? "unknown"),
    estimatedCostUsd: toNullableNumber(row.estimated_cost_usd),
    latencyMs: toNullableNumber(row.latency_ms),
    startedAt: String(row.started_at ?? row.created_at ?? ""),
  };
}

function toDeveloperRun(row: DatabaseRow, payloadLoggingEnabled: boolean): DeveloperRun {
  const metadata = parseJsonRecord(row.metadata);
  const safetyPassed = toNullableBoolean(row.safety_passed);
  return {
    id: String(row.id),
    taskType: String(row.task_type ?? "unknown"),
    sourceType: toNullableString(row.source_type),
    sourceId: toNullableString(row.source_id),
    provider: String(row.provider ?? "unknown"),
    model: String(row.model ?? "unknown"),
    promptVersion: toNullableString(row.prompt_version),
    status: String(row.status ?? "unknown"),
    schemaValid: toNullableBoolean(row.schema_valid),
    safetyPassed,
    compliancePassed: toNullableBoolean(row.compliance_passed),
    inputTokens: toNullableNumber(row.input_tokens),
    outputTokens: toNullableNumber(row.output_tokens),
    estimatedCostUsd: toNullableNumber(row.estimated_cost_usd),
    latencyMs: toNullableNumber(row.latency_ms),
    attemptCount: toNullableNumber(row.attempt_count ?? metadata.attemptCount),
    effectiveTemperature: toNullableNumber(
      metadata.effectiveTemperature ?? metadata.temperature,
    ),
    effectiveMaxOutputTokens: toNullableNumber(
      metadata.effectiveMaxOutputTokens ?? metadata.maxOutputTokens,
    ),
    inputPreview: payloadLoggingEnabled ? toPayloadPreview(row.input_json) : null,
    promptPreview: payloadLoggingEnabled
      ? toPayloadPreview(row.prompt_json)
      : null,
    // This is a developer-only, gate-protected diagnostic surface. Payloads are redacted at write time;
    // the compliance principle protects end-user display surfaces, not this opted-in diagnostic page.
    outputPreview:
      payloadLoggingEnabled && row.output_json !== null && row.output_json !== undefined
        ? toPayloadPreview(row.output_json)
        : null,
    errorCode: toNullableString(row.error_code),
    errorMessage: toNullableString(row.error_message)
      ? redactText(String(row.error_message))
      : null,
    startedAt: String(row.started_at ?? row.created_at ?? ""),
    completedAt: toNullableString(row.completed_at),
  };
}

function toExperiment(row: DatabaseRow, runs: ReturnType<typeof toAggregateRun>[]): DeveloperExperiment {
  const promptVersion = toNullableString(row.prompt_version);
  const createdAt = String(row.created_at ?? "");
  const promptRuns = promptVersion
    ? runs.filter((run) => run.promptVersion === promptVersion)
    : [];
  return {
    id: String(row.id),
    title: String(row.title ?? ""),
    hypothesis: String(row.hypothesis ?? ""),
    changeSummary: String(row.change_summary ?? ""),
    result: String(row.result ?? ""),
    blockedOn: String(row.blocked_on ?? ""),
    nextStep: String(row.next_step ?? ""),
    status: String(row.status ?? "in_progress"),
    mood: toMood(row.mood),
    // Legacy rows predate mood_note; the explicit default keeps old notes readable.
    moodNote: typeof row.mood_note === "string" ? row.mood_note : "",
    promptVersion,
    provider: toNullableString(row.provider),
    model: toNullableString(row.model),
    tags: parseJsonArray(row.tags_json),
    createdAt,
    updatedAt: String(row.updated_at ?? ""),
    beforeAfter: {
      before: metricsOrNull(promptRuns.filter((run) => run.startedAt < createdAt)),
      after: metricsOrNull(promptRuns.filter((run) => run.startedAt >= createdAt)),
    },
  };
}

function metricsOrNull(runs: ReturnType<typeof toAggregateRun>[]) {
  return runs.length ? buildRunMetrics(runs) : null;
}

function toEvalRunSummary(row: DatabaseRow): EvalRunSummary {
  return {
    id: String(row.id),
    runName: toNullableString(row.run_name),
    taskType: String(row.task_type ?? "unknown"),
    provider: String(row.provider ?? "unknown"),
    model: String(row.model ?? "unknown"),
    promptVersion: String(row.prompt_version ?? "unknown"),
    status: String(row.status ?? "unknown"),
    f1: toNullableNumber(row.f1),
    safetyPassRate: toNullableNumber(row.safety_pass_rate),
    schemaValidRate: toNullableNumber(row.schema_valid_rate),
    passedCases: toNullableNumber(row.passed_cases),
    totalCases: toNullableNumber(row.total_cases),
    completedAt: toNullableString(row.completed_at),
  };
}

function toLatestEval(evalRun: EvalRunSummary): LatestEval {
  return {
    f1: evalRun.f1,
    safetyPassRate: evalRun.safetyPassRate,
    schemaValidRate: evalRun.schemaValidRate,
    passedCases: evalRun.passedCases,
    totalCases: evalRun.totalCases,
    completedAt: evalRun.completedAt,
  };
}

export function buildTraceStats(rows: DatabaseRow[]): TraceStats {
  const totalCount = rows.length;
  const cacheHitCount = rows.filter((row) => row.status === "cache_hit").length;
  const blockedCount = rows.filter((row) => row.status === "blocked").length;
  const complianceKnown = rows.filter((row) => row.compliance_passed !== null && row.compliance_passed !== undefined);
  return {
    cacheHitCount,
    cacheHitRate: totalCount ? round((cacheHitCount / totalCount) * 100, 1) : null,
    blockedCount,
    compliancePassRate: complianceKnown.length
      ? round(
          (complianceKnown.filter((row) => toNullableBoolean(row.compliance_passed) === true).length /
            complianceKnown.length) *
            100,
          1,
        )
      : null,
    totalCount,
  };
}

function toBlockedTrace(row: DatabaseRow): BlockedTrace {
  return {
    id: String(row.id),
    status: String(row.status ?? "blocked"),
    traceType: String(row.trace_type ?? "unknown"),
    questionKey: toNullableString(row.question_key),
    promptVersion: toNullableString(row.prompt_version),
    createdAt: String(row.created_at ?? ""),
  };
}

function buildLegacySummary(
  recentRuns: ReturnType<typeof toAggregateRun>[],
  promptVersionStats: PromptVersionStats[],
) {
  const recent = buildRunMetrics(recentRuns);
  return {
    runCount: recent.runCount,
    successRate: recent.successRate,
    totalCostUsd: recent.totalCostUsd,
    averageLatencyMs: recent.averageLatencyMs,
    promptVersionCount: promptVersionStats.length,
  };
}

function parseJsonRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function toMood(value: unknown): AiExperimentMood {
  return value === "excited" ||
    value === "satisfied" ||
    value === "neutral" ||
    value === "frustrated" ||
    value === "stuck"
    ? value
    : "neutral";
}

function toPayloadPreview(value: unknown) {
  if (value === null || value === undefined) return null;
  const serialized = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (!serialized) return null;
  return serialized.length > MAX_PAYLOAD_PREVIEW_CHARS
    ? `${serialized.slice(0, MAX_PAYLOAD_PREVIEW_CHARS)}\n…`
    : serialized;
}

function redactText(value: string) {
  return String(redactSensitiveData(value));
}

function nullableText(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? redactText(trimmed) : null;
}

function toNullableString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function toNullableNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toNullableBoolean(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (value === true || value === 1 || value === "1" || value === "true") return true;
  if (value === false || value === 0 || value === "0" || value === "false") return false;
  if (value === "1.0") return true;
  if (value === "0.0") return false;
  return null;
}

function round(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
