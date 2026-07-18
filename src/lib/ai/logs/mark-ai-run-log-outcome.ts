import "server-only";

import { createDatabaseClient } from "@/lib/db/database-client";
import { isAiPayloadLoggingEnabled } from "@/lib/ai/logs/ai-payload-logging";
import { redactSensitiveData } from "@/lib/security/redact-sensitive-data";
import type { AiRunStatus } from "@/lib/ai/logs/ai-run-log-types";

export type MarkAiRunLogOutcomeInput = {
  aiRunLogId: string;
  userId: string;
  status?: AiRunStatus;
  safetyPassed?: boolean;
  compliancePassed?: boolean;
  errorCode?: string;
  errorMessage?: string;
  errorDetails?: unknown;
};

/**
 * Writes only the outcome columns that the caller explicitly supplied.
 * updateAiRunLog intentionally keeps its full-write behavior for the normal
 * logging lifecycle, so outcome checks use this helper to preserve usage data.
 */
export async function markAiRunLogOutcome(
  input: MarkAiRunLogOutcomeInput,
) {
  const payload: Record<string, unknown> = {};

  if (input.status !== undefined) payload.status = input.status;
  if (input.safetyPassed !== undefined) {
    payload.safety_passed = input.safetyPassed;
  }
  if (input.compliancePassed !== undefined) {
    payload.compliance_passed = input.compliancePassed;
  }
  if (input.errorCode !== undefined) payload.error_code = input.errorCode;
  if (input.errorMessage !== undefined) {
    payload.error_message = input.errorMessage;
  }
  if (input.errorDetails !== undefined) {
    const payloadLoggingEnabled = await isAiPayloadLoggingEnabled(input.userId);
    payload.error_details = payloadLoggingEnabled
      ? redactSensitiveData(input.errorDetails)
      : null;
  }

  if (Object.keys(payload).length === 0) return;

  const db = await createDatabaseClient();
  const { error } = await db
    .from("ai_run_logs")
    .update(payload)
    .eq("id", input.aiRunLogId)
    .eq("user_id", input.userId);

  if (error) throw error;
}
