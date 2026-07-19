import type { AITaskType } from "../provider";

export type AiRunStatus =
  | "started"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "timeout";

export type AiRunSourceType =
  | "rule_session"
  | "rule_review"
  | "portfolio"
  | "watchlist"
  | "reflection"
  | "document"
  | "eval_case"
  | "system";

export type AiTaskType = AITaskType;

export type SaveAiRunLogInput = {
  userId: string;
  requestId?: string;
  taskType: AiTaskType;
  sourceType?: AiRunSourceType;
  sourceId?: string;
  sessionId?: string;
  ruleReviewId?: string;
  provider: string;
  model: string;
  promptVersion?: string;
  inputJson?: unknown;
  promptJson?: AiRunPromptPayload;
  metadata?: Record<string, unknown>;
};

// プロバイダに実際に送信したレンダリング済みプロンプト。inputJson が
// ドメイン入力なのに対し、こちらはテンプレート適用後の本文の組を表す。
export type AiRunPromptPayload = {
  system: string | null;
  user: string;
};

export type UpdateAiRunLogInput = {
  aiRunLogId: string;
  userId: string;
  status: AiRunStatus;
  schemaValid?: boolean;
  safetyPassed?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
  latencyMs?: number;
  attemptCount?: number;
  outputJson?: unknown;
  errorCode?: string;
  errorMessage?: string;
  errorDetails?: unknown;
  completedAt?: string;
};
