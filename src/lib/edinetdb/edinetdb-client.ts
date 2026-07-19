import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { z } from "zod";

const REQUEST_TIMEOUT_MS = 12_000;

const nullableNumberSchema = z
  .union([
    z.number().finite(),
    z.string().trim().min(1).transform(Number).refine(Number.isFinite),
  ])
  .nullable()
  .optional();

const financialRowSchema = z
  .object({
    fiscal_year: z.union([z.string(), z.number()]).nullable().optional(),
    fiscal_period: z.string().nullable().optional(),
    submit_date: z.string().nullable().optional(),
    filed_at: z.string().nullable().optional(),
    revenue: nullableNumberSchema,
    operating_income: nullableNumberSchema,
    net_income: nullableNumberSchema,
    eps: nullableNumberSchema,
    dividend_per_share: nullableNumberSchema,
    equity_ratio_official: nullableNumberSchema,
    equity_ratio: nullableNumberSchema,
  })
  .passthrough();

const searchCompanySchema = z
  .object({
    edinet_code: z.string().nullable().optional(),
    edinetCode: z.string().nullable().optional(),
    sec_code: z.string().nullable().optional(),
    securities_code: z.string().nullable().optional(),
    security_code: z.string().nullable().optional(),
    ticker: z.string().nullable().optional(),
    code: z.string().nullable().optional(),
    name: z.string().nullable().optional(),
    company_name: z.string().nullable().optional(),
    industry: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
  })
  .passthrough();

const responseObjectSchema = z.record(z.string(), z.unknown());

export type EdinetDbFinancialRow = z.infer<typeof financialRowSchema>;
export type EdinetDbSearchCompany = z.infer<typeof searchCompanySchema>;
export type EdinetDbCompany = Record<string, unknown>;

export type EdinetDbSection = {
  heading?: string | null;
  body?: string | null;
  section_type?: string | null;
  pdf_title?: string | null;
  period_year?: string | number | null;
  confidence?: string | number | null;
};

export type EdinetDbEarning = Record<string, unknown>;

type EdinetDbClientOptions = {
  baseUrl?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
};

export class EdinetDbClient {
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly fetchImpl: typeof fetch;

  constructor(options: EdinetDbClientOptions = {}) {
    this.baseUrl = (
      options.baseUrl ??
      readEnv("EDINETDB_BASE_URL") ??
      "https://edinetdb.jp/v1"
    ).replace(/\/$/, "");
    try {
      new URL(this.baseUrl);
    } catch {
      throw new AppError(
        "CONFIG_ERROR",
        "EDINETDB_BASE_URLは有効なURLで指定してください。",
        500,
      );
    }
    this.apiKey = options.apiKey ?? readEnv("EDINETDB_API_KEY");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get isConfigured() {
    return Boolean(this.apiKey);
  }

  async searchCompanies(query: string) {
    const url = this.buildUrl("search");
    url.searchParams.set("q", normalizeSearchQuery(query));
    const payload = await this.requestJson(url);
    return parseArrayPayload(payload, searchCompanySchema, "企業検索", [
      "data",
      "results",
      "companies",
    ]);
  }

  async resolveCompanyCode(identifier: string) {
    const normalized = normalizeCompanyIdentifier(identifier);
    if (isEdinetCode(normalized)) return normalized;

    const securityCode = normalizeSecurityCode(normalized);
    if (!securityCode) {
      throw new AppError(
        "VALIDATION_ERROR",
        "EDINET DBへ渡す証券コードは4文字または5桁で指定してください。",
        400,
      );
    }

    const companies = await this.searchCompanies(securityCode);
    const matched =
      companies.find((company) => {
        const candidateCodes = [
          company.sec_code,
          company.securities_code,
          company.security_code,
          company.ticker,
          company.code,
        ]
          .filter((value): value is string => typeof value === "string")
          .map(normalizeSecurityCode)
          .filter((value): value is string => value !== null);
        return candidateCodes.includes(securityCode);
      }) ?? (companies.length === 1 ? companies[0] : undefined);
    const code = matched?.edinet_code ?? matched?.edinetCode;
    if (!code || !isEdinetCode(code)) {
      throw new AppError(
        "NOT_FOUND",
        `証券コード ${securityCode} に対応するEDINETコードが見つかりません。`,
        404,
      );
    }
    return code.toUpperCase();
  }

  async getCompany(companyCode: string) {
    const payload = await this.requestJson(
      this.buildUrl(`companies/${encodeURIComponent(companyCode)}`),
    );
    return parseObjectPayload(payload, "企業情報", ["data", "company"]);
  }

  async getFinancials(companyCode: string, years = 6) {
    const url = this.buildUrl(
      `companies/${encodeURIComponent(companyCode)}/financials`,
    );
    url.searchParams.set("years", String(years));
    const payload = await this.requestJson(url);
    return parseArrayPayload(payload, financialRowSchema, "財務数値", [
      "data",
      "financials",
    ]);
  }

  async getEarnings(companyCode: string, limit = 1) {
    const url = this.buildUrl(
      `companies/${encodeURIComponent(companyCode)}/earnings`,
    );
    url.searchParams.set("limit", String(limit));
    const payload = await this.requestJson(url);
    return parseEarningsPayload(payload);
  }

  async searchIrSections(params: {
    companyCode: string;
    queries: string[];
    limit?: number;
  }) {
    const url = this.buildUrl("ir/sections/search");
    url.searchParams.set("edinet_code", params.companyCode);
    url.searchParams.set("queries_match", "or");
    for (const query of params.queries.slice(0, 10)) {
      url.searchParams.append("queries", query);
    }
    url.searchParams.set("limit", String(params.limit ?? 4));
    const payload = await this.requestJson(url);
    const rows = parseArrayPayload(
      payload,
      responseObjectSchema,
      "有報セクション",
      ["data", "sections"],
    );
    return rows as EdinetDbSection[];
  }

  private buildUrl(pathname: string) {
    return new URL(pathname.replace(/^\//, ""), `${this.baseUrl}/`);
  }

  private async requestJson(
    url: URL,
    options: { requiresApiKey?: boolean } = {},
  ) {
    if (options.requiresApiKey !== false && !this.apiKey) {
      throw new AppError(
        "CONFIG_ERROR",
        "EDINETDB_API_KEYが設定されていません。",
        503,
      );
    }

    const headers = new Headers({ Accept: "application/json" });
    if (this.apiKey) headers.set("X-API-Key", this.apiKey);

    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "AbortError" || error.name === "TimeoutError");
      throw new AppError(
        "PROCESSING_FAILED",
        isTimeout
          ? "EDINET DB APIへの接続がタイムアウトしました。"
          : "EDINET DB APIへの接続に失敗しました。",
        504,
        { cause: error instanceof Error ? error.message : String(error) },
        true,
      );
    }

    if (!response.ok) {
      if (response.status === 429) {
        throw new AppError(
          "RATE_LIMITED",
          "EDINET DB APIの利用上限に達しました。",
          429,
          { status: response.status },
          true,
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          "UNAUTHORIZED",
          "EDINET DB APIキーが認証されませんでした。",
          response.status,
          { status: response.status },
        );
      }
      throw new AppError(
        response.status === 404 ? "NOT_FOUND" : "PROCESSING_FAILED",
        `EDINET DB APIの取得に失敗しました（HTTP ${response.status}）。`,
        response.status >= 500 ? 503 : response.status,
        { status: response.status },
        response.status >= 500,
      );
    }

    try {
      return await response.json();
    } catch (error) {
      throw new AppError(
        "PROCESSING_FAILED",
        "EDINET DB APIのレスポンスをJSONとして読み取れませんでした。",
        502,
        { cause: error instanceof Error ? error.message : String(error) },
      );
    }
  }
}

export const edinetDbClient = new EdinetDbClient();

export function isEdinetDbConfigured() {
  return edinetDbClient.isConfigured;
}

export function normalizeCompanyIdentifier(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/\.(?:T|JP)$/i, "");
}

export function normalizeSecurityCode(value: string) {
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/\.(?:T|JP)$/i, "");
  // 東証は英字を含む4文字コード（例: 285A）も発行しているため、数字だけに限定しない。
  if (!/^(?:\d{3}[0-9A-Z]|\d{4,5})$/.test(normalized)) return null;
  const digits = normalized;
  return digits.length === 5 && digits.endsWith("0")
    ? digits.slice(0, 4)
    : digits;
}

function normalizeSearchQuery(value: string) {
  return normalizeCompanyIdentifier(value) || value.trim();
}

function readEnv(name: string) {
  const value = process.env[name]?.trim();
  return value && value !== "undefined" && value !== "null" ? value : undefined;
}

function isEdinetCode(value: string) {
  return /^E\d{5}$/i.test(value);
}

function parseArrayPayload<T>(
  payload: unknown,
  itemSchema: z.ZodType<T>,
  label: string,
  arrayKeys: string[],
) {
  const raw = Array.isArray(payload)
    ? payload
    : isRecord(payload)
      ? arrayKeys
          .map((key) => payload[key])
          .find((value): value is unknown[] => Array.isArray(value))
      : undefined;
  const parsed = z.array(itemSchema).safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      "PROCESSING_FAILED",
      `EDINET DBの${label}レスポンス形式が想定と異なります。`,
      502,
      { issues: parsed.error.issues.slice(0, 5) },
    );
  }
  return parsed.data;
}

function parseEarningsPayload(payload: unknown) {
  const raw =
    Array.isArray(payload)
      ? payload
      : isRecord(payload) && Array.isArray(payload.earnings)
        ? payload.earnings
        : isRecord(payload) && Array.isArray(payload.data)
          ? payload.data
          : isRecord(payload) && isRecord(payload.data)
            ? payload.data.earnings
            : undefined;
  const parsed = z.array(responseObjectSchema).safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      "PROCESSING_FAILED",
      "EDINET DBの決算短信レスポンス形式が想定と異なります。",
      502,
      { issues: parsed.error.issues.slice(0, 5) },
    );
  }
  return parsed.data as EdinetDbEarning[];
}

function parseObjectPayload(
  payload: unknown,
  label: string,
  objectKeys: string[],
) {
  const raw =
    isRecord(payload) &&
    objectKeys
      .map((key) => payload[key])
      .find((value): value is Record<string, unknown> => isRecord(value));
  const parsed = responseObjectSchema.safeParse(raw ?? payload);
  if (!parsed.success) {
    throw new AppError(
      "PROCESSING_FAILED",
      `EDINET DBの${label}レスポンス形式が想定と異なります。`,
      502,
      { issues: parsed.error.issues.slice(0, 5) },
    );
  }
  return parsed.data;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
