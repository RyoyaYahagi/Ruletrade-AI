"use client";

import { useState } from "react";

export function FinalizeRuleButton({
  sessionId,
  completionScore,
  canFinalize,
  onFinalized,
}: {
  sessionId: string;
  completionScore: number | null;
  canFinalize: boolean;
  onFinalized: () => void;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleFinalize() {
    setIsSaving(true);
    setMessage(null);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/rule-sessions/${encodeURIComponent(sessionId)}/finalize`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            force: false,
          }),
        },
      );

      const json = await response.json();

      if (!response.ok || !json.ok) {
        setErrorMessage(
          json.error?.message ?? "完成版として保存できませんでした。",
        );
        return;
      }

      setMessage("完成版として保存しました。");
      onFinalized();
    } catch {
      setErrorMessage("通信に失敗しました。");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="rounded-lg border border-[#e6e1d8] bg-[#fffdfa] p-6 shadow-[0_1px_2px_rgba(41,37,31,0.04)]">
      <h2 className="font-semibold">完成保存</h2>

      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        完成度スコアが十分になったら、ルールを完成版として保存できます。
      </p>

      <p className="mt-3 text-sm">現在のスコア: {completionScore ?? 0}/100</p>

      {message ? (
        <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50/80 p-3 text-sm text-emerald-700">
          {message}
        </p>
      ) : null}

      {errorMessage ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50/80 p-3 text-sm text-red-700">
          {errorMessage}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => void handleFinalize()}
        disabled={isSaving || !canFinalize}
        className="mt-4 w-full rounded-md bg-[#315f52] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#294f45] disabled:opacity-50"
      >
        {isSaving ? "保存中..." : "完成版として保存"}
      </button>

      {!canFinalize ? (
        <p className="mt-2 text-xs text-muted-foreground">
          まだ不足項目があります。AIレビューの指摘を確認してください。
        </p>
      ) : null}
    </section>
  );
}
