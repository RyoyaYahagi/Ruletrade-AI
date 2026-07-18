import { describe, expect, it, vi } from "vitest";
import {
  EdinetDbClient,
  normalizeSecurityCode,
} from "@/lib/edinetdb/edinetdb-client";

describe("EdinetDbClient", () => {
  it("認証ヘッダー付きで財務数値を検証して返す", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              fiscal_year: "2025",
              revenue: 1000,
              operating_income: null,
              net_income: 80,
              eps: 12.5,
              dividend_per_share: 4,
              equity_ratio_official: 42.1,
              submit_date: "2026-06-20 15:00",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const client = new EdinetDbClient({
      baseUrl: "https://edinetdb.example/v1",
      apiKey: "secret-key",
      fetchImpl: fetchMock,
    });

    const rows = await client.getFinancials("E00001", 6);

    expect(rows[0]).toMatchObject({ fiscal_year: "2025", revenue: 1000 });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://edinetdb.example/v1/companies/E00001/financials?years=6",
      expect.objectContaining({
        headers: expect.any(Headers),
        signal: expect.any(AbortSignal),
      }),
    );
    const requestHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(requestHeaders.get("X-API-Key")).toBe("secret-key");
  });

  it("証券コードからEDINETコードを解決する", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            { edinet_code: "E02367", sec_code: "72030", name: "任天堂" },
          ],
        }),
        { status: 200 },
      ),
    );
    const client = new EdinetDbClient({
      baseUrl: "https://edinetdb.example/v1",
      apiKey: "secret-key",
      fetchImpl: fetchMock,
    });

    await expect(client.resolveCompanyCode("7203.T")).resolves.toBe("E02367");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://edinetdb.example/v1/search?q=7203",
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
  });

  it("429をretryableなAppErrorとして返す", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("", { status: 429 }));
    const client = new EdinetDbClient({
      baseUrl: "https://edinetdb.example/v1",
      apiKey: "secret-key",
      fetchImpl: fetchMock,
    });

    await expect(client.getEarnings("E00001")).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      retryable: true,
    });
  });

  it("タイムアウトをretryableなエラーとして返す", async () => {
    const timeoutError = new Error("aborted");
    timeoutError.name = "TimeoutError";
    const fetchMock = vi.fn().mockRejectedValue(timeoutError);
    const client = new EdinetDbClient({
      baseUrl: "https://edinetdb.example/v1",
      apiKey: "secret-key",
      fetchImpl: fetchMock,
    });

    await expect(client.getEarnings("E00001")).rejects.toMatchObject({
      code: "PROCESSING_FAILED",
      status: 504,
      retryable: true,
    });
  });

  it("4桁/5桁証券コードを比較用に正規化する", () => {
    expect(normalizeSecurityCode("7203.T")).toBe("7203");
    expect(normalizeSecurityCode("72030")).toBe("7203");
    expect(normalizeSecurityCode("12345")).toBe("12345");
    expect(normalizeSecurityCode("123")).toBeNull();
  });
});
