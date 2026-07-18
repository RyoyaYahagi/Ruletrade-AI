import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { createDatabaseClient } from "@/lib/db/database-client";
import { callAi } from "@/lib/ai/provider-gateway";
import {
  buildRunMetrics,
  buildTraceStats,
} from "@/features/ai/services/ai-observability-service";
import {
  buildExperimentNoteDraftPrompt,
  EXPERIMENT_NOTE_DRAFT_PROMPT_VERSION,
  EXPERIMENT_NOTE_DRAFT_SYSTEM_PROMPT,
  ExperimentNoteDraftSchema,
  type ExperimentNoteDraft,
} from "@/features/ai/prompts/experiment-note-draft-prompt";

export async function draftAiExperimentNote(
  userId: string,
): Promise<ExperimentNoteDraft> {
  const db = await createDatabaseClient();
  const [logsResult, evalResult, traceResult] = await Promise.all([
    db
      .from("ai_run_logs")
      .select(
        "id, prompt_version, status, latency_ms, estimated_cost_usd, started_at, error_code, error_message",
      )
      .eq("user_id", userId)
      .order("started_at", { ascending: false }),
    // eval_runs is shared development-harness data and contains no user-owned payload.
    db
      .from("eval_runs")
      .select("prompt_version, f1, safety_pass_rate, schema_valid_rate, passed_cases, total_cases, completed_at")
      .order("created_at", { ascending: false })
      .limit(5),
    db
      .from("rule_ai_trace_records")
      .select("status, compliance_passed")
      .eq("user_id", userId),
  ]);

  const error = logsResult.error ?? evalResult.error ?? traceResult.error;
  if (error) {
    throw new AppError(
      "DATABASE_ERROR",
      "LLM試行の自動下書きに使うデータを取得できませんでした。",
      500,
      error,
    );
  }

  const runs: Array<{
    promptVersion: string | null;
    status: string;
    latencyMs: number | null;
    estimatedCostUsd: number | null;
    startedAt: string;
    errorCode: string | null;
    errorMessage: string | null;
  }> = (logsResult.data ?? []).map((row: Record<string, unknown>) => ({
    promptVersion: nullableString(row.prompt_version),
    status: String(row.status ?? "unknown"),
    latencyMs: nullableNumber(row.latency_ms),
    estimatedCostUsd: nullableNumber(row.estimated_cost_usd),
    startedAt: String(row.started_at ?? row.created_at ?? ""),
    errorCode: nullableString(row.error_code),
    errorMessage: nullableString(row.error_message),
  }));
  const now = Date.now();
  const recentCutoff = now - 7 * 24 * 60 * 60 * 1000;
  const previousCutoff = now - 14 * 24 * 60 * 60 * 1000;
  const recentRuns = runs.filter((run) => toTime(run.startedAt) >= recentCutoff);
  const previousRuns = runs.filter((run) => {
    const timestamp = toTime(run.startedAt);
    return timestamp >= previousCutoff && timestamp < recentCutoff;
  });
  const promptVersions = new Set(
    [...recentRuns, ...previousRuns]
      .map((run) => run.promptVersion)
      .filter((version): version is string => Boolean(version)),
  );
  const periodDelta = [...promptVersions].sort().map((promptVersion) => ({
    promptVersion,
    previous: buildRunMetrics(previousRuns.filter((run) => run.promptVersion === promptVersion)),
    recent: buildRunMetrics(recentRuns.filter((run) => run.promptVersion === promptVersion)),
  }));
  const failedRuns = runs
    .filter((run) => run.status !== "succeeded")
    .slice(0, 10)
    .map((run) => ({
      startedAt: run.startedAt,
      promptVersion: run.promptVersion,
      status: run.status,
      errorCode: run.errorCode,
      errorMessage: run.errorMessage,
    }));
  const evalSummary = (evalResult.data ?? []).map((row: Record<string, unknown>) => ({
    promptVersion: String(row.prompt_version ?? "unknown"),
    f1: nullableNumber(row.f1),
    safetyPassRate: nullableNumber(row.safety_pass_rate),
    schemaValidRate: nullableNumber(row.schema_valid_rate),
    passedCases: nullableNumber(row.passed_cases),
    totalCases: nullableNumber(row.total_cases),
    completedAt: nullableString(row.completed_at),
  }));
  const traceStats = buildTraceStats((traceResult.data ?? []) as Record<string, unknown>[]);
  const material = {
    generatedAt: new Date(now).toISOString(),
    promptVersion: EXPERIMENT_NOTE_DRAFT_PROMPT_VERSION,
    periodDelta,
    failedRuns,
    latestEvalSummary: evalSummary,
    traceStats,
  };
  const result = await callAi({
    userId,
    taskType: "experiment_note_draft",
    agentName: "memory_agent",
    weight: "light",
    system: EXPERIMENT_NOTE_DRAFT_SYSTEM_PROMPT,
    prompt: buildExperimentNoteDraftPrompt(material),
    outputSchema: ExperimentNoteDraftSchema,
    schemaName: "ExperimentNoteDraft",
    promptVersion: EXPERIMENT_NOTE_DRAFT_PROMPT_VERSION,
    sourceType: "system",
    inputJson: material,
  });

  if (!result.ok) {
    throw new AppError(
      "AI_PROVIDER_ERROR",
      "LLM試行ノートの自動下書きを生成できませんでした。",
      502,
      { providerError: result.error },
      true,
    );
  }

  return result.data;
}

function nullableString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function nullableNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toTime(value: string) {
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}
