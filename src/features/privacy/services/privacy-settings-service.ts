import "server-only";

import { createDatabaseClient } from "@/lib/db/database-client";
import { AppError } from "@/lib/errors/app-error";

export async function getOrCreatePrivacySettings(params: { userId: string }) {
  const db = await createDatabaseClient();

  const { data: existing } = await db
    .from("privacy_settings")
    .select("*")
    .eq("user_id", params.userId)
    .maybeSingle();

  if (existing) {
    return { settings: existing };
  }

  const { data, error } = await db
    .from("privacy_settings")
    .insert({
      user_id: params.userId,
      ai_memory_enabled: true,
      ai_logging_enabled: true,
      ai_payload_logging_enabled: false,
      allow_rag_indexing: true,
      allow_document_indexing: true,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Failed to create privacy settings.",
      500,
      error,
    );
  }

  return { settings: data };
}

export async function updatePrivacySettings(params: {
  userId: string;
  aiMemoryEnabled?: boolean;
  aiLoggingEnabled?: boolean;
  aiPayloadLoggingEnabled?: boolean;
  allowRagIndexing?: boolean;
  allowDocumentIndexing?: boolean;
  dataRetentionDays?: number | null;
}) {
  const db = await createDatabaseClient();

  // The SQLite adapter does not enforce the requested onConflict column for
  // dynamic tables. Resolve the user's existing row first so a partial update
  // cannot create a second settings row that a later GET might read instead.
  const { settings: existing } = await getOrCreatePrivacySettings({
    userId: params.userId,
  });

  const payload: Record<string, unknown> = { user_id: params.userId };

  if (params.aiMemoryEnabled !== undefined)
    payload.ai_memory_enabled = params.aiMemoryEnabled;
  if (params.aiLoggingEnabled !== undefined)
    payload.ai_logging_enabled = params.aiLoggingEnabled;
  if (params.aiPayloadLoggingEnabled !== undefined)
    payload.ai_payload_logging_enabled = params.aiPayloadLoggingEnabled;
  if (params.allowRagIndexing !== undefined)
    payload.allow_rag_indexing = params.allowRagIndexing;
  if (params.allowDocumentIndexing !== undefined)
    payload.allow_document_indexing = params.allowDocumentIndexing;
  if (params.dataRetentionDays !== undefined)
    payload.data_retention_days = params.dataRetentionDays;

  const { data, error } = await db
    .from("privacy_settings")
    .update(payload)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Failed to update privacy settings.",
      500,
      error,
    );
  }

  if (params.aiPayloadLoggingEnabled === false) {
    const { error: traceError } = await db
      .from("rule_ai_trace_records")
      .update({ input_json: null, output_json: null })
      .eq("user_id", params.userId);
    if (traceError) {
      throw new AppError(
        "INTERNAL_ERROR",
        "AIトレース本文の削除に失敗しました。",
        500,
        traceError,
      );
    }

    // ADR-0005: 設定OFF時は保存済み本文も削除する。ai_run_logs の
    // ペイロード（入力・レンダリング済みプロンプト・出力）も対象。
    const { error: runLogError } = await db
      .from("ai_run_logs")
      .update({ input_json: null, prompt_json: null, output_json: null })
      .eq("user_id", params.userId);
    if (runLogError) {
      throw new AppError(
        "INTERNAL_ERROR",
        "AI実行ログ本文の削除に失敗しました。",
        500,
        runLogError,
      );
    }
  }

  return { settings: data };
}
