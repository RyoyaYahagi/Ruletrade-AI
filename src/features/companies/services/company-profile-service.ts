import "server-only";

import { createDatabaseClient } from "@/lib/db/database-client";
import {
  edinetDbClient,
  isEdinetDbConfigured,
} from "@/lib/edinetdb/edinetdb-client";
import { AppError } from "@/lib/errors/app-error";

const COMPANY_PROFILE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

export type CompanyProfile = {
  ticker: string;
  market: string;
  name: string | null;
  industry: string | null;
  description: string | null;
  fetchedAt: string;
};

export async function resolveCompanyProfile(params: {
  ticker: string;
  market?: string;
}): Promise<CompanyProfile | null> {
  if (!isEdinetDbConfigured()) return null;

  try {
    return await getOrFetchCompanyProfile(params);
  } catch (error) {
    if (error instanceof AppError && error.code === "DATABASE_ERROR") {
      throw error;
    }
    // 企業名補完は明示的にベストエフォートとし、EDINET DB障害時も登録処理を継続する。
    return null;
  }
}

async function getOrFetchCompanyProfile(params: {
  ticker: string;
  market?: string;
}): Promise<CompanyProfile | null> {
  const market = params.market ?? "JP";
  const db = await createDatabaseClient();
  const cached = await db
    .from("company_profiles")
    .select("*")
    .eq("ticker", params.ticker)
    .eq("market", market)
    .maybeSingle();
  if (cached.error) {
    throw new AppError(
      "DATABASE_ERROR",
      "企業プロフィールキャッシュの取得に失敗しました。",
      500,
      cached.error,
    );
  }

  if (cached.data && isFresh(String(cached.data.fetched_at ?? ""))) {
    return toCompanyProfile(cached.data);
  }

  const companyCode = await edinetDbClient.resolveCompanyCode(params.ticker);
  const company = await edinetDbClient.getCompany(companyCode);
  const profile = mapCompanyProfile({
    ticker: params.ticker,
    market,
    company,
  });
  if (!profile.name) return null;

  const { data, error } = await db
    .from("company_profiles")
    .upsert(
      {
        ticker: profile.ticker,
        market: profile.market,
        name: profile.name,
        industry: profile.industry,
        description: profile.description,
        fetched_at: profile.fetchedAt,
      },
      { onConflict: "ticker,market" },
    )
    .select("*")
    .single();
  if (error || !data) {
    throw new AppError(
      "DATABASE_ERROR",
      "企業プロフィールの保存に失敗しました。",
      500,
      error,
    );
  }
  return toCompanyProfile(data);
}

export function mapCompanyProfile(params: {
  ticker: string;
  market: string;
  company: Record<string, unknown>;
}) {
  const profile = asRecord(params.company.profile);
  return {
    ticker: params.ticker,
    market: params.market,
    name: pickText(params.company, profile, [
      "name",
      "company_name",
      "companyName",
    ]),
    industry: pickText(params.company, profile, [
      "industry",
      "industry_name",
      "industryName",
    ]),
    description: pickText(params.company, profile, [
      "description",
      "business_description",
      "business_overview",
      "businessDescription",
    ]),
    fetchedAt: new Date().toISOString(),
  } satisfies CompanyProfile;
}

function toCompanyProfile(row: Record<string, unknown>): CompanyProfile {
  return {
    ticker: String(row.ticker),
    market: String(row.market ?? "JP"),
    name: nullableText(row.name),
    industry: nullableText(row.industry),
    description: nullableText(row.description),
    fetchedAt: String(row.fetched_at),
  };
}

function isFresh(fetchedAt: string) {
  const timestamp = Date.parse(fetchedAt);
  return (
    Number.isFinite(timestamp) &&
    Date.now() - timestamp < COMPANY_PROFILE_TTL_MS
  );
}

function pickText(
  company: Record<string, unknown>,
  profile: Record<string, unknown>,
  keys: string[],
) {
  for (const key of keys) {
    const value = nullableText(company[key]) ?? nullableText(profile[key]);
    if (value) return value;
  }
  return null;
}

function nullableText(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text || null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
