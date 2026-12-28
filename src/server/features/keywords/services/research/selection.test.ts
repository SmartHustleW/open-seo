import { expect, it } from "vitest";
import { keywordResultSchema } from "@/shared/keyword-research-cache";
import { researchProviders } from "./selection";

it.each([
  ["google_ads", undefined, "dataforseo_ads", "dataforseo_ads"],
  ["blended", undefined, "dataforseo_labs", "dataforseo_labs"],
  [
    "suggestions",
    "Austin,Texas,United States",
    "dataforseo_labs",
    "dataforseo_ads",
  ],
] as const)(
  "preserves the providers for %s research through browser cache reads",
  (source, locationName, ideas, metrics) => {
    const result = keywordResultSchema.parse({
      rows: [],
      source,
      usedFallback: false,
      providers: researchProviders(source, locationName),
    });
    expect(result.providers).toEqual({ ideas, metrics });
  },
);
