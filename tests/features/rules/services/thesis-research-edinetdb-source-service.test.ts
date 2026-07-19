import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isConfigured: vi.fn(),
  resolveCompanyCode: vi.fn(),
  getEarnings: vi.fn(),
  searchIrSections: vi.fn(),
}));

vi.mock("@/lib/edinetdb/edinetdb-client", () => ({
  isEdinetDbConfigured: mocks.isConfigured,
  edinetDbClient: {
    resolveCompanyCode: mocks.resolveCompanyCode,
    getEarnings: mocks.getEarnings,
    searchIrSections: mocks.searchIrSections,
  },
}));

describe("EDINET DB thesis research sources", () => {
  const originalDatabasePath = process.env.SQLITE_DATABASE_PATH;
  let tempDir: string;
  let service: typeof import("@/features/rules/services/thesis-research-source-service");

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "ruletrade-edinet-source-"),
    );
    process.env.SQLITE_DATABASE_PATH = path.join(tempDir, "test.sqlite");
    mocks.isConfigured.mockReturnValue(true);
    mocks.resolveCompanyCode.mockResolvedValue("E02367");
    mocks.getEarnings.mockResolvedValue([
      {
        disclosure_date: "2026-06-20",
        fiscal_year_end: "2026-03-31",
        quarter: 4,
        accounting_standard: "IFRS",
        fiscal_year: "2026",
        revenue: 1200,
        operating_income: 180,
        net_income: 100,
        eps: 10,
        pdf_url: "https://example.com/earnings.pdf",
      },
    ]);
    mocks.searchIrSections.mockResolvedValue([
      {
        heading: "事業の内容",
        body: "半導体材料を中心に複数の事業を展開しています。",
        pdf_title: "有価証券報告書",
        period_year: 2026,
      },
    ]);
    vi.resetModules();
    service =
      await import("@/features/rules/services/thesis-research-source-service");
  });

  afterEach(() => {
    process.env.SQLITE_DATABASE_PATH = originalDatabasePath;
    fs.rmSync(tempDir, { recursive: true, force: true });
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("決算短信と有報セクションをedinetdbソースとして優先収集する", async () => {
    const result = await service.collectThesisResearchSources({
      userId: "user-a",
      ticker: "7203",
      market: "JP",
    });

    expect(result.errors).toEqual([]);
    expect(result.sources.map((item) => item.source.sourceType)).toEqual([
      "edinetdb",
      "edinetdb",
    ]);
    expect(result.sources.map((item) => item.source.ref)).toEqual(["S1", "S2"]);
    expect(result.sources[0]?.source.url).toBe(
      "https://example.com/earnings.pdf",
    );
    expect(result.sources[0]?.content).toContain("決算期末: 2026-03-31");
    expect(result.sources[0]?.content).toContain("四半期: 通期");
    expect(result.sources[0]?.content).toContain("会計基準: IFRS");
    expect(result.sources[1]?.source.url).toBe("https://edinetdb.jp");
    expect(mocks.searchIrSections).toHaveBeenCalledWith({
      companyCode: "E02367",
      queries: ["事業の内容", "経営方針", "事業等のリスク"],
      limit: 4,
    });
  });

  it("片方のEDINET DB取得失敗をerrorsへ表面化し、取得できたソースは残す", async () => {
    mocks.getEarnings.mockRejectedValue(new Error("429 too many requests"));

    const result = await service.collectThesisResearchSources({
      userId: "user-a",
      ticker: "7203",
      market: "JP",
    });

    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]?.source.sourceType).toBe("edinetdb");
    expect(result.errors).toEqual(["EDINET DB決算短信: 429 too many requests"]);
  });

  it("APIキー未設定時はEDINET DB収集を無効化する", async () => {
    mocks.isConfigured.mockReturnValue(false);

    const result = await service.collectThesisResearchSources({
      userId: "user-a",
      ticker: "7203",
      market: "JP",
    });

    expect(result.sources).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(mocks.resolveCompanyCode).not.toHaveBeenCalled();
  });
});
