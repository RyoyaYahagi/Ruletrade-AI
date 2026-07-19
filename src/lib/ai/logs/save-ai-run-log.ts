import "server-only";

import { createDatabaseClient } from "@/lib/db/database-client";
import { redactSensitiveData } from "@/lib/security/redact-sensitive-data";
import { isAiPayloadLoggingEnabled } from "@/lib/ai/logs/ai-payload-logging";
import type { SaveAiRunLogInput } from "@/lib/ai/logs/ai-run-log-types";

export async function saveAiRunLog(input: SaveAiRunLogInput) {
  const db = await createDatabaseClient();
  const payloadLoggingEnabled = await isAiPayloadLoggingEnabled(input.userId);

  const { data, error } = await db
    .from("ai_run_logs")
    .insert({
      user_id: input.userId,
      request_id: input.requestId ?? null,
      task_type: input.taskType,
      source_type: input.sourceType ?? null,
      source_id: input.sourceId ?? null,
      session_id: input.sessionId ?? null,
      rule_review_id: input.ruleReviewId ?? null,
      provider: input.provider,
      model: input.model,
      prompt_version: input.promptVersion ?? null,
      status: "started",
      input_json:
        payloadLoggingEnabled && input.inputJson
          ? redactSensitiveData(input.inputJson)
          : null,
      // ADR-0005: レンダリング済みプロンプト本文は ai_payload_logging_enabled が
      // ONのときだけ、伏字化した上で保存する。
      prompt_json:
        payloadLoggingEnabled && input.promptJson
          ? redactSensitiveData(input.promptJson)
          : null,
      metadata: input.metadata ? redactAiRunMetadata(input.metadata) : {},
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !data) {
    throw error;
  }

  return {
    aiRunLogId: data.id,
  };
}

function redactAiRunMetadata(metadata: Record<string, unknown>) {
  const redacted = redactSensitiveData(metadata);
  if (!redacted || typeof redacted !== "object" || Array.isArray(redacted)) {
    return redacted;
  }

  const result = { ...(redacted as Record<string, unknown>) };
  // These numeric limits describe the request shape; restoring them keeps developer diagnostics useful without allowing string secrets through.
  for (const key of ["maxOutputTokens", "effectiveMaxOutputTokens"]) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      result[key] = value;
    }
  }
  return result;
}
