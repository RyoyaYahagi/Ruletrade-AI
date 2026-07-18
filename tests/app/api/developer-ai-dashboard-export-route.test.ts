import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  assertEnabled: vi.fn(),
  getDashboard: vi.fn(),
  toErrorResponse: vi.fn(),
}));

vi.mock("@/lib/auth/require-user", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/features/ai/services/ai-developer-settings-service", () => ({
  assertAiDeveloperSettingsEnabled: mocks.assertEnabled,
}));
vi.mock("@/features/ai/services/ai-observability-service", () => ({
  getAiDeveloperDashboard: mocks.getDashboard,
}));
vi.mock("@/lib/errors/to-error-response", () => ({
  toErrorResponse: mocks.toErrorResponse,
}));

import { GET } from "@/app/api/ai/developer-dashboard/export/route";

describe("/api/ai/developer-dashboard/export", () => {
  it("returns markdown for only the authenticated user's dashboard", async () => {
    mocks.requireUser.mockResolvedValue({ id: "user-a" });
    mocks.getDashboard.mockResolvedValue({
      experiments: [{
        title: "A only",
        hypothesis: "h",
        changeSummary: "c",
        result: "r",
        blockedOn: "",
        nextStep: "n",
        status: "validated",
        mood: "satisfied",
        moodNote: "ok",
        promptVersion: "rule-reviewer-v1",
        createdAt: "2026-07-18T00:00:00.000Z",
        beforeAfter: { before: null, after: null },
      }],
      promptCatalog: [],
      evalRuns: [],
    });

    const response = await GET();
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(response.headers.get("content-disposition")).toMatch(/llm-experiments-\d{8}\.md/);
    expect(body).toContain("A only");
    expect(body).not.toContain("B only");
    expect(mocks.getDashboard).toHaveBeenCalledWith("user-a");
  });
});
