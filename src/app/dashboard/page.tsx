import { redirect } from "next/navigation";
import Link from "next/link";

import { LogoutButton } from "@/features/auth/components/logout-button";
import { getCurrentUser } from "@/lib/auth/get-current-user";
import { listRuleSessions } from "@/features/rules/services/rule-session-service";

const STATUS_LABEL: Record<string, string> = {
  in_progress: "進行中",
  needs_more_info: "情報不足",
  quality_gate_passed: "レビュー完了",
  paused: "一時停止",
  finalized: "確定済み",
  archived: "アーカイブ",
  draft: "下書き",
};

export default async function DashboardPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const { sessions } = await listRuleSessions({ userId: user.id });

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 bg-[#f7f6f2] px-5 py-8 text-[#2d2a25] sm:px-8">
      <div className="flex flex-col gap-4 border-b border-[#e6e1d8] pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            Dashboard
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Ruletrade-AI
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            AIと一緒に、買う前の投資ルールを整理します。
          </p>
        </div>
        <LogoutButton />
      </div>

      <section className="rounded-lg border border-[#e6e1d8] bg-[#fffdfa] p-5 shadow-[0_1px_2px_rgba(41,37,31,0.04)]">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-medium">投資ルール作成</h2>
          <Link
            href="/rules/new"
            className="rounded-md bg-[#315f52] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#294f45]"
          >
            新しいルールを作る
          </Link>
        </div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          銘柄コードを入力して、AIが質問しながら買い方・損切り・利確・最大投資比率を整理します。
        </p>
      </section>

      {sessions.length > 0 ? (
        <section>
          <h2 className="mb-3 text-base font-medium">作成中のルール</h2>
          <ul className="space-y-2">
            {sessions.map((session) => (
              <li key={session.id}>
                <Link
                  href={`/rules/${session.id}`}
                  className="group flex items-center justify-between rounded-lg border border-[#e6e1d8] bg-[#fffdfa] p-4 shadow-[0_1px_2px_rgba(41,37,31,0.03)] transition-colors hover:bg-[#eef5ef]"
                >
                  <div>
                    <p className="font-medium">
                      {session.ticker}
                      {session.company_name ? ` / ${session.company_name}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {STATUS_LABEL[session.status] ?? session.status}
                      {session.completion_score !== null
                        ? ` · 完成度 ${session.completion_score}%`
                        : ""}
                    </p>
                  </div>
                  <span className="text-sm text-muted-foreground transition-colors group-hover:text-foreground">
                    続きを見る →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
