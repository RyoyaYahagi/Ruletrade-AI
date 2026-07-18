import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isConfigured: vi.fn(),
  resolveCompanyCode: vi.fn(),
  getCompany: vi.fn(),
}));

vi.mock("@/lib/edinetdb/edinetdb-client", () => ({
  isEdinetDbConfigured: mocks.isConfigured,
  edinetDbClient: {
    resolveCompanyCode: mocks.resolveCompanyCode,
    getCompany: mocks.getCompany,
  },
}));

describe("company profile service", () => {
  const originalDatabasePath = process.env.SQLITE_DATABASE_PATH;
  let tempDir: string;
  let service: typeof import("@/features/companies/services/company-profile-service");

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-company-profile-"),
    );
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    mocks.isConfigured.mockReturnValue(true);
    mocks.resolveCompanyCode.mockResolvedValue("E02367");
    mocks.getCompany.mockResolvedValue({
      name: "任天堂株式会社",
      industry: "その他製品",
      description: "ゲーム機および関連商品の製造販売",
    });
    vi.resetModules();
    service =
      await import("@/features/companies/services/company-profile-service");
  });

  afterEach(() => {
    process.env.SQLITE_DATABASE_PATH = originalDatabasePath;
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("プロフィールを保存し、30日以内はキャッシュを利用する", async () => {
    const first = await service.resolveCompanyProfile({
      ticker: "7203",
      market: "JP",
    });
    const second = await service.resolveCompanyProfile({
      ticker: "7203",
      market: "JP",
    });

    expect(first).toMatchObject({
      name: "任天堂株式会社",
      industry: "その他製品",
    });
    expect(second).toEqual(first);
    expect(mocks.getCompany).toHaveBeenCalledTimes(1);
  });

  it("EDINET DBの解決失敗時はnullを返す", async () => {
    mocks.resolveCompanyCode.mockRejectedValue(new Error("not found"));

    await expect(
      service.resolveCompanyProfile({ ticker: "9999", market: "JP" }),
    ).resolves.toBeNull();
  });
});
