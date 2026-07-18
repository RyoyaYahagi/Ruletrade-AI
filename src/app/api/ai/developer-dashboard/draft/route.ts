import { requireUser } from "@/lib/auth/require-user";
import { apiSuccess } from "@/lib/api/api-response";
import { toErrorResponse } from "@/lib/errors/to-error-response";
import { assertAiDeveloperSettingsEnabled } from "@/features/ai/services/ai-developer-settings-service";
import { draftAiExperimentNote } from "@/features/ai/services/experiment-note-draft-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const requestId = crypto.randomUUID();
  let userId: string | null = null;

  try {
    const user = await requireUser();
    userId = user.id;
    assertAiDeveloperSettingsEnabled();
    return apiSuccess(await draftAiExperimentNote(user.id));
  } catch (error) {
    return toErrorResponse(error, {
      requestId,
      userId,
      route: "/api/ai/developer-dashboard/draft",
      method: "POST",
    });
  }
}
