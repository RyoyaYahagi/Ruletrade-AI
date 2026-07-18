import { requireUser } from "@/lib/auth/require-user";
import { toErrorResponse } from "@/lib/errors/to-error-response";
import { assertAiDeveloperSettingsEnabled } from "@/features/ai/services/ai-developer-settings-service";
import { getAiDeveloperDashboard } from "@/features/ai/services/ai-observability-service";
import { buildExperimentMarkdown } from "@/features/ai/export/experiment-markdown-builder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const requestId = crypto.randomUUID();
  let userId: string | null = null;

  try {
    const user = await requireUser();
    userId = user.id;
    assertAiDeveloperSettingsEnabled();
    const dashboard = await getAiDeveloperDashboard(user.id);
    const markdown = buildExperimentMarkdown({
      generatedAt: new Date().toISOString(),
      experiments: dashboard.experiments,
      promptCatalog: dashboard.promptCatalog,
      evalRuns: dashboard.evalRuns,
    });
    const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    return new Response(markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="llm-experiments-${date}.md"`,
      },
    });
  } catch (error) {
    return toErrorResponse(error, {
      requestId,
      userId,
      route: "/api/ai/developer-dashboard/export",
      method: "GET",
    });
  }
}
