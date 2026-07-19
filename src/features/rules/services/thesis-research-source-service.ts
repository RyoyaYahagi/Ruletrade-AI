import "server-only";

import { createDatabaseClient } from "@/lib/db/database-client";
import {
  edinetDbClient,
  isEdinetDbConfigured,
} from "@/lib/edinetdb/edinetdb-client";
import { AppError } from "@/lib/errors/app-error";
import { ThesisResearchSourceInputSchema } from "@/schemas/rules/thesis-research-schema";
import { JSDOM } from "jsdom";
import { convertHtmlToMarkdown } from "@/lib/html/html-to-markdown";
import {
  convertPdfTextToMarkdown,
  extractPdfText,
} from "@/features/documents/services/pdf-text-extractor";
import {
  assertPublicHttpsUrl,
  isPublicHttpsUrl,
} from "@/features/rules/services/thesis-research-url-service";
export { assertPublicHttpsUrl };
import {
  getThesisSearchSourceVersion,
  searchThesisResearchSources,
} from "@/features/rules/services/thesis-research-search-service";
import type {
  ThesisResearchSource,
  ThesisResearchSourceInput,
  ThesisResearchSourceType,
} from "@/schemas/rules/thesis-research-schema";

const FETCH_TIMEOUT_MS = 12_000;
const MAX_FETCHED_HTML_CHARS = 300_000;
const MAX_FETCHED_TEXT_CHARS = 40_000;
const MAX_FETCHED_PDF_BYTES = 15_000_000;
const MAX_LINKED_PDF_CANDIDATES = 3;
const MAX_SOURCE_EXCERPT_CHARS = 1_500;
const SOURCE_EXTRACTION_VERSION = "4";
type LooseRow = Record<string, unknown>;

type SourceRow = {
  id: string;
  source_type: ThesisResearchSourceType;
  url: string | null;
  title: string;
  publisher: string;
  published_at?: string | null;
  retrieved_at?: string | null;
  excerpt: string;
  highlight_text: string;
  content: string;
};

export type CollectedThesisResearchSource = {
  source: ThesisResearchSource;
  content: string;
};

export type ResearchCollectionResult = {
  sources: CollectedThesisResearchSource[];
  errors: string[];
};

export async function listThesisResearchSources(params: {
  userId: string;
  ticker: string;
  market?: string;
}) {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("thesis_research_sources")
    .select("*")
    .eq("user_id", params.userId)
    .eq("ticker", params.ticker)
    .eq("market", params.market ?? "JP")
    .eq("active", 1)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function addThesisResearchSource(params: {
  userId: string;
  input: ThesisResearchSourceInput;
}) {
  const parsed = ThesisResearchSourceInputSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "調査ソースの入力内容を確認してください。",
      400,
      parsed.error.flatten(),
    );
  }
  assertPublicHttpsUrl(parsed.data.url);

  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("thesis_research_sources")
    .upsert(
      {
        user_id: params.userId,
        ticker: parsed.data.ticker,
        market: parsed.data.market,
        source_type: parsed.data.sourceType,
        url: parsed.data.url,
        title: parsed.data.title,
        publisher: parsed.data.publisher,
        published_at: parsed.data.publishedAt ?? null,
        active: 1,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,ticker,market,url" },
    )
    .select("*")
    .single();
  if (error || !data) {
    throw new AppError(
      "DATABASE_ERROR",
      "調査ソースの保存に失敗しました。",
      500,
      error,
    );
  }
  return data;
}

export async function getThesisResearchSourceVersion(params: {
  userId: string;
  ticker: string;
  market?: string;
}) {
  const db = await createDatabaseClient();
  const market = params.market ?? "JP";
  const [catalog, documents, newsMatches, statements] = await Promise.all([
    db
      .from("thesis_research_sources")
      .select("updated_at")
      .eq("user_id", params.userId)
      .eq("ticker", params.ticker)
      .eq("market", market)
      .eq("active", 1),
    db
      .from("user_documents")
      .select("uploaded_at, created_at, updated_at")
      .eq("user_id", params.userId)
      .eq("ticker", params.ticker)
      .limit(20),
    db
      .from("news_ticker_matches")
      .select("news_item_id")
      .eq("symbol", params.ticker)
      .eq("market", market)
      .limit(20),
    db
      .from("financial_statements")
      .select("filed_at, created_at")
      .eq("ticker", params.ticker)
      .eq("market", market)
      .limit(20),
  ]);
  const firstError = [catalog, documents, newsMatches, statements].find(
    (result) => result.error,
  )?.error;
  if (firstError) throw firstError;

  const newsIds = (newsMatches.data ?? [])
    .map((row: LooseRow) => String(row.news_item_id ?? ""))
    .filter(Boolean);
  const news =
    newsIds.length === 0
      ? { data: [], error: null }
      : await db
          .from("news_items")
          .select("published_at, created_at")
          .in("id", newsIds);
  if (news.error) throw news.error;

  const timestamps = [
    ...(catalog.data ?? []).map((row: LooseRow) => row.updated_at),
    ...(documents.data ?? []).flatMap((row: LooseRow) => [
      row.uploaded_at,
      row.created_at,
      row.updated_at,
    ]),
    ...(news.data ?? []).flatMap((row: LooseRow) => [
      row.published_at,
      row.created_at,
    ]),
    ...(statements.data ?? []).flatMap((row: LooseRow) => [
      row.filed_at,
      row.created_at,
    ]),
  ]
    .filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    )
    .sort((left, right) => Date.parse(right) - Date.parse(left));
  return `${timestamps[0] ?? "none"}|search:${getThesisSearchSourceVersion()}|edinetdb:${isEdinetDbConfigured() ? "enabled" : "disabled"}|extract:${SOURCE_EXTRACTION_VERSION}`;
}

export async function collectThesisResearchSources(params: {
  userId: string;
  ticker: string;
  market?: string;
  companyName?: string | null;
}) {
  const db = await createDatabaseClient();
  const market = params.market ?? "JP";
  const [catalog, newsMatches, documents, statements] = await Promise.all([
    listThesisResearchSources(params),
    db
      .from("news_ticker_matches")
      .select("news_item_id")
      .eq("symbol", params.ticker)
      .eq("market", market)
      .limit(20),
    db
      .from("user_documents")
      .select(
        "id, title, source_url, extracted_text, document_kind, fiscal_period, uploaded_at",
      )
      .eq("user_id", params.userId)
      .eq("ticker", params.ticker)
      .limit(10),
    db
      .from("financial_statements")
      .select("*")
      .eq("ticker", params.ticker)
      .eq("market", market)
      .order("fiscal_period", { ascending: false })
      .limit(6),
  ]);

  const queryError = [newsMatches, documents, statements].find(
    (result) => result.error,
  )?.error;
  if (queryError) throw queryError;

  const sources: CollectedThesisResearchSource[] = [];
  const errors: string[] = [];
  const now = new Date().toISOString();

  for (const row of statements.data ?? []) {
    const content = formatFinancialStatement(row);
    sources.push({
      content,
      source: toPublicSource({
        id: `financial-${String(row.id)}`,
        source_type: "financial_statement",
        url: null,
        title: `${params.ticker} ${String(row.fiscal_period ?? "")} 財務数値`,
        publisher: formatFinancialPublisher(row.source),
        published_at: row.filed_at == null ? null : String(row.filed_at),
        retrieved_at: now,
        excerpt: content,
        highlight_text: content.slice(0, 400),
        content,
      }),
    });
  }

  const edinetCollection = await collectEdinetDbResearchSources({
    ticker: params.ticker,
    now,
  });
  sources.push(...edinetCollection.sources);
  errors.push(...edinetCollection.errors);

  const catalogResults = await Promise.all(
    catalog.map(async (row: LooseRow) => {
      try {
        const fetched = await fetchPublicSource(String(row.url));
        const { error: updateError } = await db
          .from("thesis_research_sources")
          .update({ last_fetched_at: now })
          .eq("id", String(row.id))
          .eq("user_id", params.userId);
        if (updateError) throw updateError;
        return {
          content: fetched.content,
          source: toPublicSource({
            id: String(row.id),
            source_type: row.source_type as ThesisResearchSourceType,
            url: normalizeExternalUrl(fetched.url),
            title: String(row.title),
            publisher: String(row.publisher),
            published_at:
              row.published_at == null ? null : String(row.published_at),
            retrieved_at: now,
            excerpt: fetched.excerpt,
            highlight_text: fetched.highlightText,
            content: fetched.content,
          }),
        } satisfies CollectedThesisResearchSource;
      } catch (error) {
        return {
          error: `${row.title}: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    }),
  );
  for (const result of catalogResults) {
    if ("error" in result) errors.push(result.error);
    else sources.push(result);
  }

  for (const row of documents.data ?? []) {
    const content = String(row.extracted_text ?? "").trim();
    if (!content) continue;
    sources.push({
      content,
      source: toPublicSource({
        id: `document-${String(row.id)}`,
        source_type: "user_document",
        url: normalizeExternalUrl(
          row.source_url == null ? null : String(row.source_url),
        ),
        title: String(row.title),
        publisher: "ユーザー資料",
        published_at: row.uploaded_at == null ? null : String(row.uploaded_at),
        retrieved_at: now,
        excerpt: content.slice(0, MAX_SOURCE_EXCERPT_CHARS),
        highlight_text: chooseHighlightText(content),
        content,
      }),
    });
  }

  const newsIds = (newsMatches.data ?? [])
    .map((row: LooseRow) => String(row.news_item_id ?? ""))
    .filter(Boolean);
  if (newsIds.length > 0) {
    const { data: newsItems, error: newsError } = await db
      .from("news_items")
      .select("id, title, summary, url, source, published_at")
      .in("id", newsIds)
      .order("published_at", { ascending: false })
      .limit(20);
    if (newsError) throw newsError;
    for (const row of newsItems ?? []) {
      const content = [row.title, row.summary].filter(Boolean).join("\n");
      if (!content) continue;
      sources.push({
        content,
        source: toPublicSource({
          id: `news-${String(row.id)}`,
          source_type: "news",
          url: normalizeExternalUrl(row.url == null ? null : String(row.url)),
          title: String(row.title),
          publisher: String(row.source ?? "ニュース").trim() || "ニュース",
          published_at:
            row.published_at == null ? null : String(row.published_at),
          retrieved_at: now,
          excerpt: content.slice(0, MAX_SOURCE_EXCERPT_CHARS),
          highlight_text: chooseHighlightText(content),
          content,
        }),
      });
    }
  }

  if (sources.length === 0) {
    const searchCollection = await searchThesisResearchSources({
      ticker: params.ticker,
      companyName: params.companyName,
    });
    sources.push(...searchCollection.sources);
    errors.push(...searchCollection.errors);
  }

  return { sources: assignSourceRefs(dedupeSources(sources)), errors };
}

function toPublicSource(row: SourceRow): ThesisResearchSource {
  const highlightText = row.highlight_text.trim();
  return {
    ref: row.id,
    sourceType: row.source_type,
    url: row.url,
    title: row.title.trim().slice(0, 300),
    publisher: row.publisher.trim().slice(0, 200),
    publishedAt: row.published_at ?? null,
    retrievedAt: row.retrieved_at ?? new Date().toISOString(),
    excerpt: row.excerpt.trim().slice(0, MAX_SOURCE_EXCERPT_CHARS),
    highlightText: highlightText.slice(0, 600),
    // AI引用の検証前は、取得できた本文の抜粋を根拠として表示しない。
    verified: false,
  };
}

function dedupeSources(sources: CollectedThesisResearchSource[]) {
  const seen = new Set<string>();
  return sources.filter((item) => {
    const key = `${item.source.url ?? item.source.ref}:${item.source.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function assignSourceRefs(sources: CollectedThesisResearchSource[]) {
  return sources.map((item, index) => ({
    ...item,
    source: { ...item.source, ref: `S${index + 1}` },
  }));
}

function chooseHighlightText(content: string) {
  const normalized = content.replace(/\s+/g, " ").trim();
  return normalized.slice(0, 400) || "参照情報あり";
}

function normalizeExternalUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function formatFinancialStatement(row: Record<string, unknown>) {
  return [
    `会計期間: ${String(row.fiscal_period ?? "未取得")}`,
    `売上: ${formatNumber(row.revenue)} ${String(row.currency ?? "")}`,
    `営業利益: ${formatNumber(row.operating_income)} ${String(row.currency ?? "")}`,
    `純利益: ${formatNumber(row.net_income)} ${String(row.currency ?? "")}`,
    `EPS: ${formatNumber(row.eps)}`,
    `自己資本比率: ${formatNumber(row.equity_ratio)}%`,
  ].join("\n");
}

function formatFinancialPublisher(source: unknown) {
  if (source === "edinet") return "EDINET DB";
  if (source === "manual") return "管理者入力";
  if (source === "mock") return "Mock財務データ";
  return "財務データ";
}

const EDINET_SECTION_QUERIES = ["事業の内容", "経営方針", "事業等のリスク"];
const EDINETDB_PUBLIC_URL = "https://edinetdb.jp";

async function collectEdinetDbResearchSources(params: {
  ticker: string;
  now: string;
}): Promise<ResearchCollectionResult> {
  if (!isEdinetDbConfigured()) return { sources: [], errors: [] };

  const sources: CollectedThesisResearchSource[] = [];
  const errors: string[] = [];
  let companyCode: string;
  try {
    companyCode = await edinetDbClient.resolveCompanyCode(params.ticker);
  } catch (error) {
    return {
      sources,
      errors: [`EDINET DB企業コード解決: ${formatCollectionError(error)}`],
    };
  }

  const [earningsResult, sectionsResult] = await Promise.allSettled([
    edinetDbClient.getEarnings(companyCode, 1),
    edinetDbClient.searchIrSections({
      companyCode,
      queries: EDINET_SECTION_QUERIES,
      limit: 4,
    }),
  ]);

  if (earningsResult.status === "fulfilled") {
    const row = earningsResult.value[0];
    const content = row ? formatEdinetEarnings(row) : "";
    if (content) {
      // EDINET DBの決算短信は構造化JSONであり、pdf_urlは原本への追跡リンクとしてだけ使う。
      sources.push({
        content,
        source: toPublicSource({
          id: `edinetdb-earnings-${params.ticker}`,
          source_type: "edinetdb",
          url:
            normalizeExternalUrl(String(row.pdf_url ?? "")) ??
            EDINETDB_PUBLIC_URL,
          title: `${params.ticker} 決算短信サマリ`,
          publisher: "EDINET DB",
          published_at:
            row.disclosure_date == null ? null : String(row.disclosure_date),
          retrieved_at: params.now,
          excerpt: content.slice(0, MAX_SOURCE_EXCERPT_CHARS),
          highlight_text: chooseHighlightText(content),
          content,
        }),
      });
    }
  } else {
    errors.push(
      `EDINET DB決算短信: ${formatCollectionError(earningsResult.reason)}`,
    );
  }

  if (sectionsResult.status === "fulfilled") {
    for (const [index, row] of sectionsResult.value.slice(0, 4).entries()) {
      const body = String(row.body ?? "").trim();
      if (!body) continue;
      const heading = String(row.heading ?? "有報セクション").trim();
      const content = [heading, body].join("\n");
      sources.push({
        content,
        source: toPublicSource({
          id: `edinetdb-section-${params.ticker}-${index + 1}`,
          source_type: "edinetdb",
          url: EDINETDB_PUBLIC_URL,
          title: `${String(row.pdf_title ?? "有価証券報告書")} / ${heading}`,
          publisher: "EDINET DB",
          published_at:
            row.period_year == null ? null : String(row.period_year),
          retrieved_at: params.now,
          excerpt: body.slice(0, MAX_SOURCE_EXCERPT_CHARS),
          highlight_text: chooseHighlightText(body),
          content,
        }),
      });
    }
  } else {
    errors.push(
      `EDINET DB有報セクション: ${formatCollectionError(sectionsResult.reason)}`,
    );
  }

  return { sources, errors };
}

function formatEdinetEarnings(row: Record<string, unknown>) {
  const values = [
    ["開示日", row.disclosure_date],
    ["決算期末", row.fiscal_year_end],
    ["四半期", formatEdinetQuarter(row.quarter)],
    ["会計基準", row.accounting_standard],
    ["売上高（百万円）", row.revenue],
    ["営業利益（百万円）", row.operating_income],
    ["経常利益（百万円）", row.ordinary_income],
    ["純利益（百万円）", row.net_income],
    ["EPS", row.eps],
    ["1株配当（円）", row.dividend_per_share],
    ["売上高前年同期比（%）", row.revenue_change],
    ["営業利益前年同期比（%）", row.operating_income_change],
    ["純利益前年同期比（%）", row.net_income_change],
    ["総資産（百万円）", row.total_assets],
    ["純資産（百万円）", row.net_assets],
    ["自己資本比率（%）", row.equity_ratio],
    ["営業キャッシュフロー（百万円）", row.cf_operating],
    ["投資キャッシュフロー（百万円）", row.cf_investing],
    ["財務キャッシュフロー（百万円）", row.cf_financing],
    ["次期予想の注記", row.forecast_period_note],
  ].filter(([, value]) => value != null && String(value).trim() !== "");
  return values
    .map(([label, value]) => `${label}: ${formatEdinetValue(value)}`)
    .join("\n");
}

function formatEdinetQuarter(value: unknown) {
  if (value == null || String(value).trim() === "") return value;
  if (String(value).toUpperCase() === "FY" || Number(value) === 4) {
    return "通期";
  }
  const quarter = Number(value);
  if (Number.isInteger(quarter) && quarter >= 1 && quarter <= 3) {
    return `${quarter}Q`;
  }
  return String(value);
}

function formatEdinetValue(value: unknown) {
  if (typeof value === "number") return value.toLocaleString("ja-JP");
  return String(value);
}

function formatCollectionError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function formatNumber(value: unknown) {
  if (value == null || value === "") return "未取得";
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString("ja-JP") : "未取得";
}

type FetchedSource = {
  url: string;
  content: string;
  excerpt: string;
  highlightText: string;
};

async function fetchPublicSource(url: string): Promise<FetchedSource> {
  assertPublicHttpsUrl(url);
  const response = await fetchSourceResponse(url);
  if (!response.ok) throw new Error(`取得失敗: HTTP ${response.status}`);
  const contentType = (
    response.headers.get("content-type") ?? ""
  ).toLowerCase();
  if (isPdfResponse({ url, contentType })) {
    return parsePdfResponse({ url, response });
  }
  if (
    !contentType.includes("text/html") &&
    !contentType.includes("text/plain")
  ) {
    throw new Error("HTMLまたはテキスト形式ではありません");
  }
  const raw = await response.text();
  const content = contentType.includes("text/html")
    ? convertHtmlToMarkdown({
        html: raw.slice(0, MAX_FETCHED_HTML_CHARS),
        url,
      })
        .markdown.slice(0, MAX_FETCHED_TEXT_CHARS)
        .trim()
    : raw.slice(0, MAX_FETCHED_TEXT_CHARS).trim();
  if (isUsableSourceContent(content)) {
    return buildFetchedSource({ url, content });
  }

  if (contentType.includes("text/html")) {
    const linkedPdf = await fetchLinkedPdfSource({ html: raw, sourceUrl: url });
    if (linkedPdf) return linkedPdf;
  }

  throw new Error("本文を抽出できませんでした");
}

async function fetchLinkedPdfSource(params: {
  html: string;
  sourceUrl: string;
}) {
  const candidates = findLinkedPdfUrls(params);
  let lastError: unknown;
  for (const url of candidates.slice(0, MAX_LINKED_PDF_CANDIDATES)) {
    try {
      const response = await fetchSourceResponse(url);
      if (!response.ok) throw new Error(`取得失敗: HTTP ${response.status}`);
      const contentType = response.headers.get("content-type") ?? "";
      if (!isPdfResponse({ url, contentType })) {
        throw new Error("リンク先がPDF形式ではありません");
      }
      return parsePdfResponse({ url, response });
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError && candidates.length > 0) {
    throw lastError;
  }
  return null;
}

function findLinkedPdfUrls(params: { html: string; sourceUrl: string }) {
  const document = new JSDOM(params.html, { url: params.sourceUrl }).window
    .document;
  return Array.from(document.querySelectorAll("a[href]"))
    .map((anchor) => {
      const href = anchor.getAttribute("href");
      if (!href) return null;
      let url: URL;
      try {
        url = new URL(href, params.sourceUrl);
      } catch {
        return null;
      }
      url.hash = "";
      const descriptor =
        `${anchor.textContent ?? ""} ${url.pathname}`.toLowerCase();
      const looksLikePdfLink =
        isPdfUrl(url) ||
        /pdf|決算|業績|説明資料|financial|earnings|results|presentation|material/.test(
          descriptor,
        );
      if (!isPublicHttpsUrl(url.toString()) || !looksLikePdfLink) return null;
      const priority =
        /決算|業績|説明資料|financial|earnings|results|presentation|material/.test(
          descriptor,
        )
          ? 1
          : 0;
      return { url: url.toString(), priority };
    })
    .filter((item): item is { url: string; priority: number } => item !== null)
    .sort((left, right) => right.priority - left.priority)
    .filter(
      (item, index, items) =>
        items.findIndex((candidate) => candidate.url === item.url) === index,
    )
    .map((item) => item.url);
}

async function fetchSourceResponse(url: string) {
  return fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "text/html,application/pdf,text/plain;q=0.9" },
  });
}

function isPdfResponse(params: { url: string; contentType: string }) {
  return (
    params.contentType.toLowerCase().includes("application/pdf") ||
    isPdfUrl(new URL(params.url))
  );
}

function isPdfUrl(url: URL) {
  return url.pathname.toLowerCase().endsWith(".pdf");
}

async function parsePdfResponse(params: {
  url: string;
  response: Response;
}): Promise<FetchedSource> {
  const bytes = await readResponseBytes(params.response, MAX_FETCHED_PDF_BYTES);
  const extractedText = await extractPdfText(bytes);
  const content = convertPdfTextToMarkdown(extractedText)
    .slice(0, MAX_FETCHED_TEXT_CHARS)
    .trim();
  if (content.length < 30) {
    throw new Error("PDF本文を抽出できませんでした");
  }
  return buildFetchedSource({ url: params.url, content });
}

function buildFetchedSource(params: { url: string; content: string }) {
  return {
    url: params.url,
    content: params.content,
    excerpt: params.content.slice(0, MAX_SOURCE_EXCERPT_CHARS),
    highlightText: chooseHighlightText(params.content),
  };
}

function isUsableSourceContent(content: string) {
  const text = content
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .trim();
  return text.length >= 30 && /[。！？.!?]/.test(text);
}

async function readResponseBytes(response: Response, maxBytes: number) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error("PDFのサイズが上限を超えています");
  }

  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes)
      throw new Error("PDFのサイズが上限を超えています");
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      totalBytes += chunk.value.byteLength;
      if (totalBytes > maxBytes)
        throw new Error("PDFのサイズが上限を超えています");
      chunks.push(Buffer.from(chunk.value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalBytes);
}
