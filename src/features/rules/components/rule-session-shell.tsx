"use client";

import Link from "next/link";
import { useRuleSession } from "@/features/rules/hooks/use-rule-session";
import { QuestionCard } from "@/features/rules/components/question-card";
import { RuleDraftView } from "@/features/rules/components/rule-draft-view";
import { RuleReviewPanel } from "@/features/rules/components/rule-review-panel";
import { ReviewActionBar } from "@/features/rules/components/review-action-bar";
import { FinalizeRuleButton } from "@/features/rules/components/finalize-rule-button";

type RuleSessionData = {
  session: {
    ticker: string;
    company_name?: string | null;
    rule_json: unknown;
    completion_score: number | null;
  };
  questions: Array<{
    id: string;
    question_key: string;
    question_text: string;
    question_type: string;
    help_text?: string | null;
    priority: number;
    status: string;
    options?: unknown;
  }>;
  latestReview: {
    can_finalize: boolean;
    completion_score: number | null;
    summary?: string | null;
    safety_passed?: boolean | null;
  } | null;
  qualityChecks: Array<{
    id: string;
    label: string;
    status: string;
    reason: string;
    suggested_question?: string | null;
  }>;
};

function isRuleSessionData(data: unknown): data is RuleSessionData {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    typeof d.session === "object" &&
    d.session !== null &&
    Array.isArray(d.questions) &&
    (d.latestReview === null || typeof d.latestReview === "object") &&
    Array.isArray(d.qualityChecks)
  );
}

export function RuleSessionShell({ sessionId }: { sessionId: string }) {
  const { data, isLoading, errorMessage, reload } = useRuleSession(sessionId);

  if (isLoading) {
    return (
      <div className="rounded-lg border border-[#e6e1d8] bg-[#fffdfa] p-6 text-sm text-muted-foreground shadow-[0_1px_2px_rgba(41,37,31,0.04)]">
        読み込み中...
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50/80 p-6">
        <p className="text-sm text-red-700">{errorMessage}</p>
        <button
          type="button"
          onClick={() => void reload()}
          className="mt-4 rounded-md border px-3 py-2 text-sm"
        >
          再読み込み
        </button>
      </div>
    );
  }

  if (!data || !isRuleSessionData(data)) {
    return (
      <div className="rounded-lg border border-[#e6e1d8] bg-[#fffdfa] p-6 text-sm text-muted-foreground shadow-[0_1px_2px_rgba(41,37,31,0.04)]">
        ルール作成セッションが見つかりません。
      </div>
    );
  }

  const { session, questions, latestReview, qualityChecks } = data;

  const pendingQuestion = questions?.find(
    (question) => question.status === "pending",
  );

  return (
    <div className="grid gap-6 text-[#2d2a25] lg:grid-cols-[minmax(0,1fr)_400px]">
      <section className="space-y-6">
        <div>
          <Link
            href="/dashboard"
            className="text-sm text-muted-foreground hover:underline"
          >
            ← ダッシュボードへ戻る
          </Link>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">
            {session.ticker}
            {session.company_name ? ` / ${session.company_name}` : ""}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            質問に答えながら、買い方・損切り・利確・最大投資比率を整理します。
          </p>
        </div>

        {pendingQuestion ? (
          <QuestionCard
            sessionId={sessionId}
            question={pendingQuestion}
            onSaved={() => void reload()}
          />
        ) : (
          <div className="rounded-lg border border-[#e6e1d8] bg-[#fffdfa] p-6 shadow-[0_1px_2px_rgba(41,37,31,0.04)]">
            <h2 className="font-semibold">質問はすべて回答済みです</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              AIレビューを実行して、不足項目や改善点を確認しましょう。
            </p>
          </div>
        )}

        <ReviewActionBar
          sessionId={sessionId}
          onReviewed={() => void reload()}
        />

        <RuleReviewPanel review={latestReview} qualityChecks={qualityChecks} />
      </section>

      <aside className="space-y-6">
        <RuleDraftView ruleJson={session.rule_json} />

        <FinalizeRuleButton
          sessionId={sessionId}
          completionScore={session.completion_score}
          canFinalize={latestReview?.can_finalize ?? false}
          onFinalized={() => void reload()}
        />
      </aside>
    </div>
  );
}
