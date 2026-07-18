import "server-only";

import { edinetDbClient } from "@/lib/edinetdb/edinetdb-client";
import type {
  FinancialsProvider,
  FinancialStatement,
} from "@/lib/financials/financials-provider";

export const MAX_SYMBOLS_PER_RUN = 50;

export class EdinetFinancialsProvider implements FinancialsProvider {
  readonly name = "edinet" as const;
  errors: string[] = [];

  async fetchNewStatements(params: {
    tickers: string[];
    sinceDate: string;
  }): Promise<FinancialStatement[]> {
    this.errors = [];
    const statements: FinancialStatement[] = [];
    const requestedTickers = [
      ...new Set(params.tickers.map((ticker) => ticker.trim()).filter(Boolean)),
    ];
    const tickers = requestedTickers.slice(0, MAX_SYMBOLS_PER_RUN);
    this.errors.push(
      ...requestedTickers
        .slice(MAX_SYMBOLS_PER_RUN)
        .map((ticker) => `${ticker}: 日次取得上限のため次回実行へ繰り越し`),
    );

    for (const ticker of tickers) {
      try {
        const companyCode = await edinetDbClient.resolveCompanyCode(ticker);
        const rows = await edinetDbClient.getFinancials(companyCode, 6);
        for (const row of rows) {
          const statement = mapFinancialRow({ ticker, row });
          if (
            statement &&
            shouldIncludeStatement(statement.filedAt, params.sinceDate)
          ) {
            statements.push(statement);
          }
        }
      } catch (error) {
        this.errors.push(
          `${ticker}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return statements;
  }
}

function mapFinancialRow(params: {
  ticker: string;
  row: Record<string, unknown>;
}): FinancialStatement | null {
  const fiscalPeriod = toFiscalPeriod(
    params.row.fiscal_year ?? params.row.fiscal_period,
  );
  if (!fiscalPeriod) return null;

  return {
    ticker: params.ticker,
    market: "JP",
    fiscalPeriod,
    revenue: nullableNumber(params.row.revenue),
    operatingIncome: nullableNumber(
      params.row.operating_income ?? params.row.operatingIncome,
    ),
    netIncome: nullableNumber(params.row.net_income ?? params.row.netIncome),
    eps: nullableNumber(params.row.eps),
    dividendPerShare: nullableNumber(
      params.row.dividend_per_share ?? params.row.dividendPerShare,
    ),
    equityRatio: nullableNumber(
      params.row.equity_ratio_official ??
        params.row.equity_ratio ??
        params.row.equityRatio,
    ),
    currency: "JPY",
    filedAt: toNullableString(params.row.submit_date ?? params.row.filed_at),
  };
}

function toFiscalPeriod(value: unknown) {
  if (value == null) return null;
  const text = String(value).trim().toUpperCase();
  const match = text.match(/(?:FY)?(\d{4})(?:Q([1-4]))?/);
  return match ? `FY${match[1]}${match[2] ? `Q${match[2]}` : ""}` : null;
}

function nullableNumber(value: unknown) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toNullableString(value: unknown) {
  if (value == null || String(value).trim() === "") return null;
  return String(value);
}

function shouldIncludeStatement(filedAt: string | null, sinceDate: string) {
  if (!filedAt) return true;
  const filedDate = Date.parse(filedAt);
  const since = Date.parse(sinceDate);
  return (
    !Number.isFinite(filedDate) || !Number.isFinite(since) || filedDate > since
  );
}
