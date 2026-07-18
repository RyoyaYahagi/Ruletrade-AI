import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/lib/errors/app-error";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  assertEnabled: vi.fn(),
  draft: vi.fn(),
  toErrorResponse: vi.fn(),
}));

vi.mock("@/lib/auth/require-user", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/features/ai/services/ai-developer-settings-service", () => ({
  assertAiDeveloperSettingsEnabled: mocks.assertEnabled,
}));
vi.mock("@/features/ai/services/experiment-note-draft-service", () => ({
  draftAiExperimentNote: mocks.draft,
}));
vi.mock("@/lib/errors/to-error-response", () => ({
  toErrorResponse: mocks.toErrorResponse,
}));

import { POST } from "@/app/api/ai/developer-dashboard/draft/route";

describe("/api/ai/developer-dashboard/draft", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passes the authenticated user id to the draft service", async () => {
    mocks.requireUser.mockResolvedValue({ id: "user-a" });
    mocks.draft.mockResolvedValue({ title: "draft" });

    const response = await POST();

    expect(response.status).toBe(200);
    expect(mocks.draft).toHaveBeenCalledWith("user-a");
  });

  it("does not draft for an unauthenticated user", async () => {
    const error = new AppError("UNAUTHORIZED", "ログインが必要です。", 401);
    const response = new Response(JSON.stringify({ ok: false }), { status: 401 });
    mocks.requireUser.mockRejectedValueOnce(error);
    mocks.toErrorResponse.mockReturnValueOnce(response);

    const result = await POST();

    expect(result).toBe(response);
    expect(mocks.draft).not.toHaveBeenCalled();
  });
});
