import { describe, expect, it } from "vitest";
import { clickBreakdown } from "./decomposeClicks";

describe("clickBreakdown", () => {
  it("shares the interaction between higher impressions and lower CTR", () => {
    expect(
      clickBreakdown(
        { clicks: 60, impressions: 2000 },
        { clicks: 50, impressions: 1000 },
      ),
    ).toEqual({ net: 10, impressions: 40, ctr: -30 });
  });

  it("shows offsetting changes even when net clicks are flat", () => {
    expect(
      clickBreakdown(
        { clicks: 20, impressions: 100 },
        { clicks: 20, impressions: 200 },
      ),
    ).toEqual({ net: 0, impressions: -15, ctr: 15 });
  });

  it("treats zero clicks on measured impressions as a valid rate", () => {
    expect(
      clickBreakdown(
        { clicks: 0, impressions: 100 },
        { clicks: 12, impressions: 100 },
      ),
    ).toEqual({ net: -12, impressions: 0, ctr: -12 });
  });

  it("attributes a change at constant CTR to impressions", () => {
    expect(
      clickBreakdown(
        { clicks: 15, impressions: 150 },
        { clicks: 10, impressions: 100 },
      ),
    ).toEqual({ net: 5, impressions: 5, ctr: 0 });
  });

  it("keeps the displayed split additive and reversible at half a click", () => {
    const a = { clicks: 2, impressions: 4 };
    const b = { clicks: 0, impressions: 2 };
    expect(clickBreakdown(a, b)).toEqual({ net: 2, impressions: 1, ctr: 1 });
    expect(clickBreakdown(b, a)).toEqual({ net: -2, impressions: -1, ctr: -1 });
  });

  it.each([
    [0, 0],
    [0, 100],
    [100, 0],
  ])("skips undefined rates with %i vs %i impressions", (now, before) => {
    expect(
      clickBreakdown(
        { clicks: 0, impressions: now },
        { clicks: 0, impressions: before },
      ),
    ).toBeNull();
  });
});
