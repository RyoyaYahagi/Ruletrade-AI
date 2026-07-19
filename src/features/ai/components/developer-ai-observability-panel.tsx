"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

type PromptEntry = {
  version: string;
  taskType: string;
  label: string;
  purpose: string;
  sourcePath: string;
  systemPrompt: string;
  promptSha256: string;
  runCount: number;
  successRate: number | null;
  avgLatencyMs: number | null;
  totalCostUsd: number;
  lastUsedAt: string | null;
  latestEval: {
    f1: number | null;
    safetyPassRate: number | null;
    schemaValidRate: number | null;
    passedCases: number | null;
    totalCases: number | null;
    completedAt: string | null;
  } | null;
};

type AiRun = {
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

type Metrics = {
  runCount: number;
  successRate: number | null;
  totalCostUsd: number;
  averageLatencyMs: number | null;
};

type DailySeriesPoint = {
  date: string;
  promptVersion: string;
  runCount: number;
  successCount: number;
  avgLatencyMs: number | null;
};

type Experiment = {
  id: string;
  title: string;
  hypothesis: string;
  changeSummary: string;
  result: string;
  blockedOn: string;
  nextStep: string;
  status: string;
  mood: Mood;
  moodNote: string;
  promptVersion: string | null;
  provider: string | null;
  model: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  beforeAfter: { before: Metrics | null; after: Metrics | null };
};

type EvalRun = {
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

type Dashboard = {
  payloadLoggingEnabled: boolean;
  summary: {
    totals: Metrics;
    recent: Metrics;
    runCount: number;
    successRate: number | null;
    totalCostUsd: number;
    averageLatencyMs: number | null;
    promptVersionCount: number;
  };
  promptVersionStats: Array<Metrics & {
    promptVersion: string;
    lastUsedAt: string | null;
  }>;
  dailySeries: DailySeriesPoint[];
  promptCatalog: PromptEntry[];
  evalRuns: EvalRun[];
  traceStats: {
    cacheHitCount: number;
    cacheHitRate: number | null;
    blockedCount: number;
    compliancePassRate: number | null;
    totalCount: number;
  };
  blockedTraces: Array<{
    id: string;
    traceType: string;
    questionKey: string | null;
    promptVersion: string | null;
    createdAt: string;
  }>;
  runs: AiRun[];
  experiments: Experiment[];
};

type Mood = "excited" | "satisfied" | "neutral" | "frustrated" | "stuck";

const MOODS: Array<{ value: Mood; emoji: string; label: string }> = [
  { value: "excited", emoji: "🚀", label: "手応えあり" },
  { value: "satisfied", emoji: "🙂", label: "満足" },
  { value: "neutral", emoji: "😐", label: "ふつう" },
  { value: "frustrated", emoji: "😕", label: "もやもや" },
  { value: "stuck", emoji: "🧱", label: "詰まった" },
];

const emptyForm = {
  title: "",
  hypothesis: "",
  changeSummary: "",
  result: "",
  blockedOn: "",
  nextStep: "",
  status: "in_progress",
  mood: "neutral" as Mood,
  moodNote: "",
  promptVersion: "",
  provider: "",
  model: "",
  tags: "",
};

const fieldInputClass =
  "mt-1 h-9 w-full rounded-md border bg-background px-3 py-2 text-sm";
const fieldTextareaClass =
  "mt-1 min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm";

export function DeveloperAiObservabilityPanel() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [expandedPrompt, setExpandedPrompt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function fetchDashboard() {
    const response = await fetch("/api/ai/developer-dashboard");
    const json = await response.json();
    if (!response.ok || !json.ok) {
      throw new Error(
        json.error?.message ?? "LLMダッシュボードを読み込めませんでした。",
      );
    }
    return json.data as Dashboard;
  }

  async function load() {
    setError(null);
    setDashboard(await fetchDashboard());
  }

  useEffect(() => {
    let active = true;
    void fetchDashboard()
      .then((data) => {
        if (active) setDashboard(data);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "LLMダッシュボードを読み込めませんでした。",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function generateDraft() {
    setDrafting(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/ai/developer-dashboard/draft", {
        method: "POST",
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        throw new Error(
          json.error?.message ?? "試行ノートの下書きを生成できませんでした。",
        );
      }
      const draft = json.data as {
        title: string;
        hypothesis: string;
        changeSummary: string;
        result: string;
        nextStep: string;
        tags: string[];
        promptVersion: string;
      };
      setForm((current) => ({
        ...current,
        title: draft.title,
        hypothesis: draft.hypothesis,
        changeSummary: draft.changeSummary,
        result: draft.result,
        nextStep: draft.nextStep,
        promptVersion: draft.promptVersion || current.promptVersion,
        tags: draft.tags.join(", "),
      }));
      setMessage("直近の実行データから下書きを生成しました。内容を確認してください。");
    } catch (draftError: unknown) {
      setError(
        draftError instanceof Error
          ? draftError.message
          : "試行ノートの下書きを生成できませんでした。",
      );
    } finally {
      setDrafting(false);
    }
  }

  async function saveExperiment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);

    try {
      const response = await fetch("/api/ai/developer-dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          tags: form.tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.ok) {
        throw new Error(
          json.error?.message ?? "試行ノートを保存できませんでした。",
        );
      }
      setForm(emptyForm);
      setMessage("試行ノートを保存しました。");
      await load();
    } catch (saveError: unknown) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "試行ノートを保存できませんでした。",
      );
    } finally {
      setSaving(false);
    }
  }

  function updateForm(key: keyof typeof emptyForm, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">LLMダッシュボードを読み込み中...</p>;
  }

  if (!dashboard) {
    return (
      <section className="rounded-lg border p-6" data-testid="developer-ai-observability">
        <h2 className="text-lg font-semibold">LLM開発ダッシュボード</h2>
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error ?? "LLMダッシュボードを表示できませんでした。"}
        </p>
      </section>
    );
  }

  const versions = dashboard.promptVersionStats.map((stat) => stat.promptVersion);

  return (
    <section className="space-y-6" data-testid="developer-ai-observability">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">LLM開発ダッシュボード</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            LLMの試行、プロンプト変更、詰まり、次の一手を自動で記録し、確認と感情の追記だけで実験資産にします。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-md border px-3 py-2 text-sm disabled:opacity-50"
            data-testid="developer-ai-draft-generate"
            onClick={() => void generateDraft()}
            disabled={drafting}
          >
            {drafting ? "下書き生成中..." : "ドラフトを自動生成"}
          </button>
          <a
            className="rounded-md border px-3 py-2 text-sm"
            href="/api/ai/developer-dashboard/export"
            download
            data-testid="developer-ai-export"
          >
            Markdownをダウンロード
          </a>
        </div>
      </div>

      {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : null}
      {message ? (
        <p className="text-sm text-green-700" role="status" data-testid="developer-ai-experiment-message">
          {message}
        </p>
      ) : null}

      <section className="grid gap-4 rounded-lg border p-5 md:grid-cols-2" data-testid="developer-ai-summary">
        <SummaryGroup label="累計（全期間）" metrics={dashboard.summary.totals} />
        <SummaryGroup label="直近100件" metrics={dashboard.summary.recent} />
      </section>

      <section className="rounded-lg border p-5" data-testid="developer-ai-daily-series">
        <h3 className="font-semibold">30日間の推移</h3>
        <p className="mt-1 text-sm text-muted-foreground">prompt versionごとの成功率と日次実行数です。</p>
        {versions.length ? (
          <div className="mt-4 space-y-3">
            {versions.map((version) => (
              <div key={version} className="flex flex-wrap items-center gap-3 rounded-md bg-muted/30 p-3">
                <span className="min-w-48 font-mono text-xs">{version}</span>
                <Sparkline points={dashboard.dailySeries.filter((point) => point.promptVersion === version)} />
                <span className="text-xs text-muted-foreground">日次成功率</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">直近30日の実行データはありません。</p>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 pr-3">日付</th><th className="py-2 pr-3">Version</th><th className="py-2 pr-3">実行数</th><th className="py-2 pr-3">成功数</th><th className="py-2">平均latency</th></tr></thead>
            <tbody>
              {dashboard.dailySeries.map((point) => (
                <tr key={`${point.date}-${point.promptVersion}`} className="border-b last:border-0">
                  <td className="py-2 pr-3">{point.date}</td><td className="py-2 pr-3 font-mono text-xs">{point.promptVersion}</td><td className="py-2 pr-3">{point.runCount}</td><td className="py-2 pr-3">{point.successCount}</td><td className="py-2">{point.avgLatencyMs === null ? "-" : `${point.avgLatencyMs}ms`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h3 className="font-semibold">プロンプト台帳</h3><p className="mt-1 text-sm text-muted-foreground">静的なprompt本文、sha256、実行メトリクス、evalを同じversionで確認します。</p></div>
          <span className="rounded-full bg-muted px-3 py-1 text-xs">{dashboard.promptCatalog.length} prompts</span>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 pr-3">用途</th><th className="py-2 pr-3">Version</th><th className="py-2 pr-3">実行数 / 成功率</th><th className="py-2 pr-3">eval F1</th><th className="py-2">sha256</th></tr></thead>
            <tbody>
              {dashboard.promptCatalog.map((prompt) => {
                const expanded = expandedPrompt === prompt.version;
                return (
                  <tr key={prompt.version} className="border-b align-top last:border-0">
                    <td colSpan={5} className="p-0">
                      <button type="button" className="grid w-full grid-cols-[1.2fr_1.4fr_1fr_0.8fr_2fr] gap-3 p-3 text-left hover:bg-muted/30" onClick={() => setExpandedPrompt(expanded ? null : prompt.version)}>
                        <span className="font-medium">{prompt.label}</span><span className="font-mono text-xs">{prompt.version}</span><span>{prompt.runCount} / {formatPercent(prompt.successRate)}</span><span>{prompt.latestEval?.f1 === null || !prompt.latestEval ? "-" : prompt.latestEval.f1.toFixed(3)}</span><span className="font-mono text-[10px] text-muted-foreground">{prompt.promptSha256}</span>
                      </button>
                      {expanded ? <div className="space-y-2 bg-muted/20 p-4 text-sm"><p>{prompt.purpose}</p><p className="font-mono text-xs text-muted-foreground">{prompt.sourcePath}</p><p className="font-mono text-xs">sha256: {prompt.promptSha256}</p><pre className="max-h-64 overflow-auto rounded bg-background p-3 text-xs whitespace-pre-wrap" data-testid="developer-ai-prompt-body">{prompt.systemPrompt}</pre></div> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border p-5" data-testid="developer-ai-eval-section">
        <h3 className="font-semibold">評価結果</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 pr-3">Version</th><th className="py-2 pr-3">状態</th><th className="py-2 pr-3">F1</th><th className="py-2 pr-3">Safety</th><th className="py-2">Cases</th></tr></thead><tbody>{dashboard.evalRuns.map((run) => <tr key={run.id} className="border-b last:border-0"><td className="py-2 pr-3 font-mono text-xs">{run.promptVersion}</td><td className="py-2 pr-3">{run.status}</td><td className="py-2 pr-3">{run.f1 === null ? "-" : run.f1.toFixed(3)}</td><td className="py-2 pr-3">{formatRatio(run.safetyPassRate)}</td><td className="py-2">{run.passedCases ?? "-"} / {run.totalCases ?? "-"}</td></tr>)}</tbody></table>
        </div>
        {dashboard.evalRuns.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">まだevalは実行されていません。</p> : null}
      </section>

      <section className="rounded-lg border p-5" data-testid="developer-ai-trace-stats">
        <h3 className="font-semibold">AIトレース統計</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><MetricCard label="総トレース" value={String(dashboard.traceStats.totalCount)} /><MetricCard label="Cache hit" value={`${dashboard.traceStats.cacheHitCount} (${formatPercent(dashboard.traceStats.cacheHitRate)})`} /><MetricCard label="Blocked" value={String(dashboard.traceStats.blockedCount)} /><MetricCard label="Compliance pass" value={formatPercent(dashboard.traceStats.compliancePassRate)} /><MetricCard label="直近blocked" value={String(dashboard.blockedTraces.length)} /></div>
      </section>

      <section className="rounded-lg border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">試行錯誤を記録する</h3><p className="mt-1 text-sm text-muted-foreground">自動下書きを確認・編集し、最後に感情とひとことを残します。</p></div><span className="text-xs text-muted-foreground">secretらしき値は保存時にマスク</span></div>
        <form className="mt-4 space-y-4" onSubmit={saveExperiment}>
          <div className="flex flex-wrap gap-2 rounded-md bg-muted/30 p-3" data-testid="developer-ai-experiment-mood"><span className="text-sm font-medium">今の手応え</span>{MOODS.map((mood) => <button key={mood.value} type="button" className={`rounded-md border px-3 py-1.5 text-sm ${form.mood === mood.value ? "border-primary bg-background" : ""}`} aria-pressed={form.mood === mood.value} onClick={() => updateForm("mood", mood.value)}>{mood.emoji} {mood.label}</button>)}</div>
          <Field label="感情メモ"><input className={fieldInputClass} data-testid="developer-ai-experiment-mood-note" maxLength={500} placeholder="何が手応え／詰まりにつながったか" value={form.moodNote} onChange={(event) => updateForm("moodNote", event.target.value)} /></Field>
          <div className="grid gap-4 md:grid-cols-2"><Field label="タイトル" required><input className={fieldInputClass} data-testid="developer-ai-experiment-title" value={form.title} onChange={(event) => updateForm("title", event.target.value)} required /></Field><Field label="prompt version / provider / model"><div className="grid gap-2 sm:grid-cols-3"><select className={fieldInputClass} aria-label="prompt version" value={form.promptVersion} onChange={(event) => updateForm("promptVersion", event.target.value)}><option value="">prompt versionなし</option>{dashboard.promptCatalog.map((prompt) => <option key={prompt.version} value={prompt.version}>{prompt.version}</option>)}</select><input className={fieldInputClass} aria-label="provider" placeholder="provider" value={form.provider} onChange={(event) => updateForm("provider", event.target.value)} /><input className={fieldInputClass} aria-label="model" placeholder="model" value={form.model} onChange={(event) => updateForm("model", event.target.value)} /></div></Field></div>
          <div className="grid gap-4 md:grid-cols-2"><Field label="仮説" required><textarea className={fieldTextareaClass} value={form.hypothesis} onChange={(event) => updateForm("hypothesis", event.target.value)} required /></Field><Field label="変更したこと・工夫したこと" required><textarea className={fieldTextareaClass} data-testid="developer-ai-experiment-change" value={form.changeSummary} onChange={(event) => updateForm("changeSummary", event.target.value)} required /></Field><Field label="結果・観測できたこと"><textarea className={fieldTextareaClass} aria-label="結果・観測できたこと" value={form.result} onChange={(event) => updateForm("result", event.target.value)} /></Field><Field label="詰まった点"><textarea className={fieldTextareaClass} aria-label="詰まった点" value={form.blockedOn} onChange={(event) => updateForm("blockedOn", event.target.value)} /></Field><Field label="次の一手"><textarea className={fieldTextareaClass} aria-label="次の一手" value={form.nextStep} onChange={(event) => updateForm("nextStep", event.target.value)} /></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="状態"><select className={fieldInputClass} value={form.status} onChange={(event) => updateForm("status", event.target.value)}><option value="in_progress">進行中</option><option value="validated">検証済み</option><option value="blocked">詰まり中</option><option value="archived">保留・アーカイブ</option></select></Field><Field label="タグ（カンマ区切り）"><input className={fieldInputClass} placeholder="prompt, latency, eval" value={form.tags} onChange={(event) => updateForm("tags", event.target.value)} /></Field></div></div>
          <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" data-testid="developer-ai-experiment-save" disabled={saving}>{saving ? "保存中..." : "試行ノートを保存"}</button>
        </form>
      </section>

      <section className="rounded-lg border p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">最近のAI実行</h3><p className="mt-1 text-sm text-muted-foreground">最大100件。payload logging有効時は保存済みのredact済み本文を診断用に表示します。</p></div>{!dashboard.payloadLoggingEnabled ? <a className="text-sm underline" href="/settings/privacy">AI入出力ログを有効にする</a> : null}</div><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="py-2 pr-3">開始日時</th><th className="py-2 pr-3">task / prompt</th><th className="py-2 pr-3">provider / model</th><th className="py-2 pr-3">結果</th><th className="py-2 pr-3 text-right">tokens</th><th className="py-2 pr-3 text-right">latency</th><th className="py-2 pr-3 text-right">cost</th><th className="py-2 text-right">params</th></tr></thead><tbody>{dashboard.runs.map((run) => <tr key={run.id} className="border-b align-top last:border-0"><td className="whitespace-nowrap py-3 pr-3 text-xs">{formatDate(run.startedAt)}</td><td className="py-3 pr-3"><div>{run.taskType}</div><div className="font-mono text-xs text-muted-foreground">{run.promptVersion ?? "未設定"}</div></td><td className="py-3 pr-3 text-xs">{run.provider}<br />{run.model}</td><td className="py-3 pr-3"><span className={statusClass(run.status)}>{run.status}</span><div className="mt-1 text-xs text-muted-foreground">Schema: {formatBoolean(run.schemaValid)} / Safety: {formatBoolean(run.safetyPassed)}</div>{run.safetyPassed === false && run.outputPreview ? <div className="mt-2 rounded border border-red-400 bg-red-50 p-2 text-xs text-red-800" data-testid="developer-ai-unsafe-output">安全チェック不合格の生出力（開発者診断用）<pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap">{run.outputPreview}</pre></div> : null}{run.safetyPassed === null && run.outputPreview ? <div className="mt-2 rounded border p-2 text-xs">安全チェック未判定<pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap">{run.outputPreview}</pre></div> : null}{run.safetyPassed !== false && run.safetyPassed !== null && run.outputPreview ? <details className="mt-2 max-w-[360px] text-xs"><summary className="cursor-pointer underline">本文プレビュー</summary><pre className="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 whitespace-pre-wrap">{run.outputPreview}</pre></details> : null}{run.promptPreview ? <details className="mt-2 max-w-[360px] text-xs" data-testid="developer-ai-prompt-preview"><summary className="cursor-pointer underline">送信プロンプト</summary><pre className="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 whitespace-pre-wrap">{run.promptPreview}</pre></details> : null}{run.inputPreview ? <details className="mt-2 max-w-[360px] text-xs"><summary className="cursor-pointer underline">入力プレビュー</summary><pre className="mt-2 max-h-40 overflow-auto rounded bg-muted p-2 whitespace-pre-wrap">{run.inputPreview}</pre></details> : null}{run.errorCode ? <div className="mt-1 max-w-[280px] text-xs text-red-700">{run.errorCode}: {run.errorMessage}</div> : null}</td><td className="py-3 pr-3 text-right text-xs">{run.inputTokens ?? "-"} / {run.outputTokens ?? "-"}</td><td className="py-3 pr-3 text-right text-xs">{run.latencyMs === null ? "-" : `${run.latencyMs}ms`}</td><td className="py-3 pr-3 text-right text-xs">{run.estimatedCostUsd === null ? "-" : `$${run.estimatedCostUsd.toFixed(4)}`}</td><td className="py-3 text-right text-xs">attempt {run.attemptCount ?? "-"}<br />T {run.effectiveTemperature ?? "-"}<br />max {run.effectiveMaxOutputTokens ?? "-"}</td></tr>)}</tbody></table>{dashboard.runs.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">まだAI実行ログはありません。</p> : null}</div></section>

      <section className="rounded-lg border p-5"><h3 className="font-semibold">試行ノート履歴</h3><div className="mt-4 space-y-3">{dashboard.experiments.map((experiment) => <article key={experiment.id} className="rounded-md border p-4" data-testid="developer-ai-experiment-note"><div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-medium">{experiment.title}</h4><p className="mt-1 text-xs text-muted-foreground">{formatDate(experiment.createdAt)} · {experiment.status}{experiment.promptVersion ? ` · ${experiment.promptVersion}` : ""}</p></div><div className="flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-muted px-2 py-1" data-testid="developer-ai-experiment-mood-badge">{moodLabel(experiment.mood)}</span>{experiment.tags.length ? <span className="text-muted-foreground">{experiment.tags.join(" · ")}</span> : null}</div></div>{experiment.moodNote ? <p className="mt-2 text-sm text-muted-foreground">感情メモ: {experiment.moodNote}</p> : null}<div className="mt-3 grid gap-3 text-sm md:grid-cols-2"><NoteBlock label="仮説" text={experiment.hypothesis} /><NoteBlock label="変更・工夫" text={experiment.changeSummary} />{experiment.result ? <NoteBlock label="結果" text={experiment.result} /> : null}{experiment.blockedOn ? <NoteBlock label="詰まり" text={experiment.blockedOn} /> : null}{experiment.nextStep ? <NoteBlock label="次の一手" text={experiment.nextStep} /> : null}</div>{experiment.promptVersion ? <BeforeAfter before={experiment.beforeAfter.before} after={experiment.beforeAfter.after} /> : null}</article>)}{dashboard.experiments.length === 0 ? <p className="text-sm text-muted-foreground">まだ試行ノートはありません。最初の実験を記録しましょう。</p> : null}</div></section>
    </section>
  );
}

function SummaryGroup({ label, metrics }: { label: string; metrics: Metrics }) {
  return <div><h3 className="text-sm font-semibold">{label}</h3><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><MetricCard label="実行数" value={String(metrics.runCount)} /><MetricCard label="成功率" value={formatPercent(metrics.successRate)} /><MetricCard label="推定コスト" value={`$${metrics.totalCostUsd.toFixed(4)}`} /><MetricCard label="平均latency" value={metrics.averageLatencyMs === null ? "-" : `${metrics.averageLatencyMs}ms`} /></div></div>;
}

function Sparkline({ points }: { points: DailySeriesPoint[] }) {
  const values = points.map((point) => point.runCount ? point.successCount / point.runCount : 0);
  const polyline = values.length ? values.map((value, index) => `${(index / Math.max(values.length - 1, 1)) * 100},${36 - value * 32}`).join(" ") : "0,36 100,36";
  return <svg aria-label="成功率スパークライン" className="h-10 w-32" viewBox="0 0 100 36" role="img"><polyline fill="none" points={polyline} stroke="currentColor" strokeWidth="2" /></svg>;
}

function BeforeAfter({ before, after }: { before: Metrics | null; after: Metrics | null }) {
  return <div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded-full bg-muted px-2 py-1">before: {before ? `${before.runCount} runs / ${formatPercent(before.successRate)}` : "-"}</span><span className="rounded-full bg-muted px-2 py-1">after: {after ? `${after.runCount} runs / ${formatPercent(after.successRate)}` : "-"}</span></div>;
}

function MetricCard({ label, value }: { label: string; value: string }) { return <div className="rounded-lg border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold">{value}</p></div>; }
function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) { return <label className="block space-y-1 text-sm"><span className="font-medium">{label}{required ? " *" : ""}</span>{children}</label>; }
function NoteBlock({ label, text }: { label: string; text: string }) { return <div><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-1 whitespace-pre-wrap">{text}</p></div>; }
function formatDate(value: string) { if (!value) return "-"; const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleString("ja-JP"); }
function formatBoolean(value: boolean | null) { return value === null ? "-" : value ? "pass" : "fail"; }
function formatPercent(value: number | null) { return value === null ? "-" : `${value.toFixed(1)}%`; }
function formatRatio(value: number | null) { return value === null ? "-" : `${(value * 100).toFixed(1)}%`; }
function moodLabel(value: Mood) { const mood = MOODS.find((item) => item.value === value); return mood ? `${mood.emoji} ${mood.label}` : "😐 ふつう"; }
function statusClass(status: string) { if (status === "succeeded") return "text-green-700"; if (status === "failed" || status === "timeout") return "text-red-700"; return "text-muted-foreground"; }
