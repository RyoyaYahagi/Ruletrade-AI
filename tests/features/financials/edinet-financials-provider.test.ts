import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveCompanyCode: vi.fn(),
  getFinancials: vi.fn(),
}));

vi.mock("@/lib/edinetdb/edinetdb-client", () => ({
  edinetDbClient: mocks,
}));

import { EdinetFinancialsProvider } from "@/lib/financials/providers/edinet-financials-provider";

describe("EdinetFinancialsProvider", () => {
  beforeEach(() => vi.clearAllMocks());

  it("財務数値をマッピングし、欠損値をnullのまま保持する", async () => {
    mocks.resolveCompanyCode.mockResolvedValue("E00001");
    mocks.getFinancials.mockResolvedValue([
      {
        fiscal_year: "2025",
        revenue: 1000,
        operating_income: null,
        net_income: 80,
        eps: 12.5,
        dividend_per_share: 4,
        equity_ratio_official: null,
        submit_date: "2026-06-20",
      },
    ]);
    const provider = new EdinetFinancialsProvider();

    const result = await provider.fetchNewStatements({
      tickers: ["7203"],
      sinceDate: "2026-06-01",
    });

    expect(result).toEqual([
      {
        ticker: "7203",
        market: "JP",
        fiscalPeriod: "FY2025",
        revenue: 1000,
        operatingIncome: null,
        netIncome: 80,
        eps: 12.5,
        dividendPerShare: 4,
        equityRatio: null,
        currency: "JPY",
        filedAt: "2026-06-20",
      },
    ]);
    expect(mocks.resolveCompanyCode).toHaveBeenCalledWith("7203");
    expect(mocks.getFinancials).toHaveBeenCalledWith("E00001", 6);
  });

  it("sinceDate以前の財務数値をスキップする", async () => {
    mocks.resolveCompanyCode.mockResolvedValue("E00001");
    mocks.getFinancials.mockResolvedValue([
      { fiscal_year: "2024", revenue: 900, submit_date: "2026-06-01" },
      { fiscal_year: "2025", revenue: 1000, submit_date: "2026-06-02" },
    ]);
    const provider = new EdinetFinancialsProvider();

    const result = await provider.fetchNewStatements({
      tickers: ["7203"],
      sinceDate: "2026-06-01",
    });

    expect(result.map((item) => item.fiscalPeriod)).toEqual(["FY2025"]);
  });

  it("銘柄上限を適用し、個別失敗をerrorsへ収集する", async () => {
    mocks.resolveCompanyCode.mockImplementation(async (ticker: string) => {
      if (ticker === "0001") throw new Error("not found");
      return `E${ticker}`;
    });
    mocks.getFinancials.mockResolvedValue([
      { fiscal_year: "2025", revenue: 1, submit_date: "2026-06-02" },
    ]);
    const provider = new EdinetFinancialsProvider();

    const result = await provider.fetchNewStatements({
      tickers: [
        "0001",
        ...Array.from({ length: 55 }, (_, index) => String(1000 + index)),
      ],
      sinceDate: "2026-06-01",
    });

    expect(result).toHaveLength(49);
    expect(provider.errors).toContain("0001: not found");
    expect(provider.errors).toContain(
      "1049: 日次取得上限のため次回実行へ繰り越し",
    );
    expect(provider.errors).toHaveLength(7);
    expect(mocks.resolveCompanyCode).toHaveBeenCalledTimes(50);
  });
});
