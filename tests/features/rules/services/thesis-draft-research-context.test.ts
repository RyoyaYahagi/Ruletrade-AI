import { describe, expect, it } from "vitest";
import { buildResearchContext } from "@/features/rules/services/thesis-draft-service";

function source(params: {
  ref: string;
  sourceType: "financial_statement" | "edinetdb" | "user_document" | "news";
  title: string;
  content: string;
}) {
  return {
    source: {
      ref: params.ref,
      sourceType: params.sourceType,
      url: "https://example.com/source",
      title: params.title,
      publisher: params.sourceType === "edinetdb" ? "EDINET DB" : "テスト",
      publishedAt: null,
      retrievedAt: new Date().toISOString(),
      excerpt: params.content.slice(0, 100),
      highlightText: params.content.slice(0, 100),
      verified: false,
    },
    content: params.content,
  };
}

describe("buildResearchContext", () => {
  it("財務数値とEDINET DBを優先し、枠超過時に下位ニュースを落とす", () => {
    const context = buildResearchContext([
      source({
        ref: "S3",
        sourceType: "news",
        title: "ニュース",
        content: "NEWS ".repeat(1000),
      }),
      source({
        ref: "S1",
        sourceType: "financial_statement",
        title: "財務数値",
        content: "FINANCIAL ".repeat(600),
      }),
      source({
        ref: "S4",
        sourceType: "user_document",
        title: "ユーザー資料",
        content: "USER_DOCUMENT ".repeat(4000),
      }),
      ...Array.from({ length: 9 }, (_, index) =>
        source({
          ref: `EDINET-${index + 1}`,
          sourceType: "edinetdb",
          title: "有報セクション",
          content: "EDINET_SECTION ".repeat(3000),
        }),
      ),
    ]);

    expect(context.indexOf("[S1]")).toBeLessThan(context.indexOf("[EDINET-1]"));
    expect(context).toContain("FINANCIAL");
    expect(context).toContain("EDINET_SECTION");
    expect(context).not.toContain("[S3]");
  });
});
