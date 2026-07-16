import { test, expect } from "@playwright/test";

test.describe("Portfolio", () => {
  test.beforeEach(async ({ page }) => {
    // E2E_TEST_AUTH configures deterministic server-side auth.
    await page.goto("/portfolio");
  });

  test("displays portfolio page with title", async ({ page }) => {
    await expect(page.getByTestId("portfolio-page")).toBeVisible();
    await expect(page.getByTestId("portfolio-title")).toBeVisible();
  });

  test("has add position link", async ({ page }) => {
    await expect(page.getByTestId("portfolio-add-position-link")).toBeVisible();
    await expect(page.getByTestId("portfolio-add-position-link")).toContainText(
      "保有銘柄を追加",
    );
    await expect(
      page.getByTestId("portfolio-import-position-link"),
    ).toBeVisible();
    await expect(
      page.getByTestId("portfolio-import-position-link"),
    ).toContainText("画像から一括追加");
  });

  test("displays portfolio content sections", async ({ page }) => {
    await expect(page.getByTestId("portfolio-content")).toBeVisible();
  });

  test("displays funds plan card and common rules panel", async ({ page }) => {
    await expect(page.getByTestId("funds-plan-card")).toBeVisible();
    await expect(
      page.getByTestId("portfolio-common-rules-panel"),
    ).toBeVisible();
    await expect(page.getByTestId("save-common-rules")).toBeVisible();
    await expect(page.getByTestId("start-portfolio-rule-guide")).toBeVisible();
  });

  test("sorts positions by their displayed JPY value", async ({ page }) => {
    await page.route("**/api/portfolio/positions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: {
            positions: [
              {
                id: "jpy-position",
                ticker: "JP",
                company_name: "日本株",
                market: "JP",
                currency: "JPY",
                asset_type: "stock",
                sector: "金融",
                market_value: 200_000,
                rule_session_id: null,
              },
              {
                id: "usd-position",
                ticker: "US",
                company_name: "米国株",
                market: "US",
                currency: "USD",
                asset_type: "stock",
                sector: "テクノロジー",
                market_value: 2_000,
                rule_session_id: null,
              },
            ],
          },
        }),
      });
    });

    await page.goto("/portfolio");
    await page.getByTestId("portfolio-jpy-toggle").check();

    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("US");
    await expect(rows.nth(0)).toContainText("300,000 円");
    await expect(rows.nth(1)).toContainText("JP");
  });

  test("shows a rule link or create button for each position", async ({
    page,
  }) => {
    await page.route("**/api/portfolio/positions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: {
            positions: [
              {
                id: "position-with-rule",
                ticker: "RULED",
                company_name: "ルールあり銘柄",
                market: "JP",
                currency: "JPY",
                asset_type: "stock",
                sector: "金融",
                market_value: 200_000,
                rule_session_id: "session-existing",
              },
              {
                id: "position-without-rule",
                ticker: "NEW",
                company_name: "未設定銘柄",
                market: "JP",
                currency: "JPY",
                asset_type: "stock",
                sector: "テクノロジー",
                market_value: 100_000,
                rule_session_id: null,
              },
            ],
          },
        }),
      });
    });

    await page.goto("/portfolio");

    const ruledRow = page.locator("tbody tr").filter({ hasText: "RULED" });
    const newRow = page.locator("tbody tr").filter({ hasText: "NEW" });

    const ruleLink = ruledRow.getByTestId("portfolio-position-rule-link");
    await expect(ruleLink).toHaveAttribute("href", "/rules/session-existing");
    await expect(ruleLink).toHaveText("ルールを見る");
    await expect(
      newRow.getByTestId("portfolio-position-create-rule-button"),
    ).toBeVisible();
    await expect(
      newRow.getByTestId("portfolio-position-rule-link"),
    ).toHaveCount(0);
  });

  test("creates a rule session and navigates to its page", async ({ page }) => {
    await page.route("**/api/portfolio/positions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: {
            positions: [
              {
                id: "position-without-rule",
                ticker: "NEW",
                company_name: "未設定銘柄",
                market: "JP",
                currency: "JPY",
                asset_type: "stock",
                sector: "テクノロジー",
                market_value: 100_000,
                rule_session_id: null,
              },
            ],
          },
        }),
      });
    });
    await page.route(
      "**/api/portfolio/positions/position-without-rule/create-rule-session",
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            data: { sessionId: "session-xyz" },
          }),
        });
      },
    );

    await page.goto("/portfolio");
    await page.getByTestId("portfolio-position-create-rule-button").click();

    await expect(page).toHaveURL(/\/rules\/session-xyz$/);
  });

  test("shows the API error and stays on portfolio when creation conflicts", async ({
    page,
  }) => {
    await page.route("**/api/portfolio/positions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: {
            positions: [
              {
                id: "position-without-rule",
                ticker: "NEW",
                company_name: "未設定銘柄",
                market: "JP",
                currency: "JPY",
                asset_type: "stock",
                sector: "テクノロジー",
                market_value: 100_000,
                rule_session_id: null,
              },
            ],
          },
        }),
      });
    });
    await page.route(
      "**/api/portfolio/positions/position-without-rule/create-rule-session",
      async (route) => {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            ok: false,
            error: {
              code: "CONFLICT",
              message: "この保有銘柄には既にルールが設定されています。",
            },
          }),
        });
      },
    );

    await page.goto("/portfolio");
    await page.getByTestId("portfolio-position-create-rule-button").click();

    await expect(
      page.getByTestId("portfolio-position-create-rule-error"),
    ).toContainText("この保有銘柄には既にルールが設定されています。");
    await expect(page).toHaveURL(/\/portfolio$/);
  });
});
