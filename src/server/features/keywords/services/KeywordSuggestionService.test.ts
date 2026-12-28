import { beforeEach, describe, expect, it, vi } from "vitest";
import { GscApiError, GscNotConnectedError } from "@/server/lib/gscErrors";
import { KeywordSuggestionReason } from "@/shared/keyword-suggestions";

const {
  checkUsageCreditsDepleted,
  getPerformance,
  holdTaskCredits,
  isHosted,
  listResearchKeywords,
  listSavedSeeds,
  research,
  writeResearchKeywords,
} = vi.hoisted(() => ({
  checkUsageCreditsDepleted: vi.fn(),
  getPerformance: vi.fn(),
  holdTaskCredits: vi.fn(),
  isHosted: vi.fn(),
  listResearchKeywords: vi.fn(),
  listSavedSeeds: vi.fn(),
  research: vi.fn(),
  writeResearchKeywords: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ waitUntil: vi.fn() }));
vi.mock("@/db/runBatch", () => ({
  runBatch: (build: (tx: unknown) => unknown) => build({}),
}));
vi.mock("@/server/billing/subscription", () => ({
  checkUsageCreditsDepleted,
  // Read again when a hold is refused: held credits read as none left.
  getUsageCreditsRemaining: async () => ({
    monthlyRemaining: 0,
    topupRemaining: 0,
  }),
  holdTaskCredits,
  releaseTaskCredits: vi.fn(),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: isHosted,
}));
vi.mock(
  "@/server/features/ai-visibility/repositories/AiVisibilityRepository",
  () => ({ AiVisibilityRepository: { listResearchKeywords } }),
);
vi.mock(
  "@/server/features/ai-visibility/repositories/aiVisibilityConfigurationRepository",
  () => ({ writeResearchKeywords }),
);
vi.mock(
  "@/server/features/keywords/repositories/KeywordResearchRepository",
  () => ({
    KeywordResearchRepository: { listSavedSeeds },
  }),
);
vi.mock("@/server/features/gsc/services/GscService", () => ({
  GscService: { getPerformance },
  GscNotConnectedError,
  isExpectedGrantFailure: () => false,
}));
vi.mock("@/server/features/projects/services/websiteResearch", () => ({
  researchWebsite: research,
}));

import { KeywordSuggestionService } from "./KeywordSuggestionService";

const project: Parameters<typeof KeywordSuggestionService.generate>[0] = {
  id: "project",
  organizationId: "organization",
  name: "Harborview Jeep",
  brandName: null,
  domain: "harborviewjeep.com",
  locationCode: 2840,
  languageCode: "en",
  createdAt: "2026-11-05 00:00:00",
  archivedAt: null,
  aiResearchKeywords: null,
  indexnowKey: null,
  analyticsProvider: null,
};
const customer = {
  organizationId: "organization",
  userId: "user",
  userEmail: "user@example.com",
};
const queryPage = (query: string, page: string, position: number) => ({
  keys: [query, page],
  clicks: 0,
  impressions: 100,
  ctr: 0,
  position,
});

describe("KeywordSuggestionService.getSuggestions", () => {
  beforeEach(() => {
    listResearchKeywords.mockResolvedValue([]);
    listSavedSeeds.mockResolvedValue([]);
    getPerformance.mockRejectedValue(new GscNotConnectedError("project"));
  });

  it("suggests short searches near the top 3 and page 1, then the site's short topics", async () => {
    getPerformance.mockResolvedValue({
      rows: [
        queryPage("jeep wrangler lease", "/wrangler", 12),
        queryPage("jeep wrangler lease", "/lease", 18),
        {
          ...queryPage("jeep lease", "/lease", 5),
          clicks: 100,
          impressions: 20000,
        },
        // Already in the top 3 through its best page.
        queryPage("jeep dealer", "/", 2),
        queryPage("jeep dealer", "/about", 6),
        // Too far down page 1 to be close to the top 3.
        queryPage("jeep parts", "/parts", 8),
        queryPage("how much to lease a jeep wrangler", "/wrangler", 14),
      ],
    });
    listResearchKeywords.mockResolvedValue([
      "Jeep Wrangler Lease",
      "Used Jeep Wrangler",
      "jeep lease deals near me",
    ]);

    expect(await KeywordSuggestionService.getSuggestions(project)).toEqual({
      goalKeyword: {
        keyword: "jeep lease",
        reason: KeywordSuggestionReason.CloseToTopThree,
      },
      suggestions: [
        {
          keyword: "jeep lease",
          reason: KeywordSuggestionReason.CloseToTopThree,
          sources: ["gsc"],
        },
        {
          keyword: "jeep wrangler lease",
          reason: KeywordSuggestionReason.CloseToPageOne,
          sources: ["gsc", "topics"],
        },
        {
          keyword: "used jeep wrangler",
          reason: KeywordSuggestionReason.FromYourSite,
          sources: ["topics"],
        },
      ],
      canGenerate: false,
      searchConsoleConnected: true,
      sourceReports: [
        { source: "gsc", state: "ready", contributed: 2 },
        { source: "topics", state: "ready", contributed: 1 },
      ],
    });
  });

  it("only reads opted-in sources and keeps the highest priority reason even at the cap", async () => {
    listSavedSeeds.mockResolvedValue([
      { keyword: " " },
      { keyword: "Ｊｅｅｐ LEASE" },
      ...Array.from({ length: 11 }, (_, i) => ({ keyword: "seed " + i })),
    ]);
    listResearchKeywords.mockResolvedValue(["jeep lease", "Jeep Lease"]);
    const result = await KeywordSuggestionService.getSuggestions(project, [
      "saved",
      "topics",
    ]);
    expect(getPerformance).not.toHaveBeenCalled();
    expect(listSavedSeeds).toHaveBeenCalledWith({
      projectId: project.id,
      locationCode: 2840,
      languageCode: "en",
    });
    expect(result.searchConsoleConnected).toBeNull();
    expect(result.suggestions).toHaveLength(10);
    expect(result.suggestions[0]).toEqual({
      keyword: "jeep lease",
      reason: KeywordSuggestionReason.SavedKeyword,
      sources: ["saved", "topics"],
    });
    expect(result.sourceReports.map((report) => report.contributed)).toEqual([
      10, 0,
    ]);
  });

  it("never suggests a paid generation if topics were skipped", async () => {
    const result = await KeywordSuggestionService.getSuggestions(project, [
      "saved",
    ]);
    expect(listResearchKeywords).not.toHaveBeenCalled();
    expect(result.canGenerate).toBe(false);
    expect(research).not.toHaveBeenCalled();
  });

  it.each([
    [429, "rate_limited"],
    [503, "unavailable"],
    [403, "unavailable"],
  ] as const)(
    "keeps local topics after GSC HTTP %i without reporting a lost grant",
    async (status, state) => {
      getPerformance.mockRejectedValue(
        new GscApiError(
          status,
          "private",
          status === 403 ? "SERVICE_DISABLED" : undefined,
        ),
      );
      listResearchKeywords.mockResolvedValue(["local topic"]);
      const result = await KeywordSuggestionService.getSuggestions(project);
      expect(result.sourceReports[0]).toEqual({
        source: "gsc",
        state,
        contributed: 0,
      });
      expect(result.searchConsoleConnected).toBeNull();
      expect(result.suggestions[0].keyword).toBe("local topic");
      expect(listSavedSeeds).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toContain("private");
    },
  );

  it("distinguishes a connected property without matches from a missing grant", async () => {
    getPerformance.mockResolvedValue({ rows: [] });
    const result = await KeywordSuggestionService.getSuggestions(project, [
      "gsc",
    ]);
    expect(result.searchConsoleConnected).toBe(true);
    expect(result.sourceReports[0].state).toBe("empty");
  });

  it("keeps unexpected errors visible", async () => {
    getPerformance.mockRejectedValue(new Error("invalid response"));
    await expect(
      KeywordSuggestionService.getSuggestions(project),
    ).rejects.toThrow("invalid response");
  });

  it("offers generation to a project with a website but no topics", async () => {
    expect(await KeywordSuggestionService.getSuggestions(project)).toEqual({
      goalKeyword: null,
      suggestions: [],
      canGenerate: true,
      searchConsoleConnected: false,
      sourceReports: [
        { source: "gsc", state: "disconnected", contributed: 0 },
        { source: "topics", state: "empty", contributed: 0 },
      ],
    });
  });
});

describe("KeywordSuggestionService.generate", () => {
  beforeEach(() => {
    listResearchKeywords.mockResolvedValue([]);
    isHosted.mockResolvedValue(true);
    checkUsageCreditsDepleted.mockResolvedValue({ depleted: false });
    holdTaskCredits.mockResolvedValue({ lockId: "hold" });
    research.mockResolvedValue({
      suggestedTopics: [{ name: "jeep lease", prompts: [] }],
      suggestedKeywords: ["used jeep wrangler"],
    });
  });

  it("saves the researched topics without researching competitors", async () => {
    await KeywordSuggestionService.generate(project, customer);

    expect(research).toHaveBeenCalledWith(
      "harborviewjeep.com",
      project,
      { ...customer, projectId: "project" },
      { skipCompetitors: true },
    );
    expect(writeResearchKeywords).toHaveBeenCalledWith({}, "project", [
      "jeep lease",
      "used jeep wrangler",
    ]);
  });

  it("does not research without credits", async () => {
    checkUsageCreditsDepleted.mockResolvedValue({ depleted: true });

    await expect(
      KeywordSuggestionService.generate(project, customer),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });
    expect(research).not.toHaveBeenCalled();
  });

  it("does not research while other research holds the remaining credits", async () => {
    holdTaskCredits.mockResolvedValue(null);

    await expect(
      KeywordSuggestionService.generate(project, customer),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });
    expect(research).not.toHaveBeenCalled();
  });

  it("does not research again once the project has topics", async () => {
    listResearchKeywords.mockResolvedValue(["jeep lease"]);

    await KeywordSuggestionService.generate(project, customer);

    expect(research).not.toHaveBeenCalled();
  });
});
