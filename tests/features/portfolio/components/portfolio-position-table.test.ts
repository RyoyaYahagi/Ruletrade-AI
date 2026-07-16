import { describe, expect, it } from "vitest";
import { getDisplayMarketValue } from "@/features/portfolio/components/portfolio-position-table";

describe("getDisplayMarketValue", () => {
  it("converts USD positions to JPY when the display toggle is enabled", () => {
    expect(
      getDisplayMarketValue(
        { market_value: 1_000, currency: "USD" },
        true,
        150,
      ),
    ).toBe(150_000);
  });

  it("keeps USD values in the original currency when the toggle is disabled", () => {
    expect(
      getDisplayMarketValue(
        { market_value: 1_000, currency: "USD" },
        false,
        150,
      ),
    ).toBe(1_000);
  });

  it("does not convert JPY positions when the toggle is enabled", () => {
    expect(
      getDisplayMarketValue(
        { market_value: 1_000, currency: "JPY" },
        true,
        150,
      ),
    ).toBe(1_000);
  });
});
