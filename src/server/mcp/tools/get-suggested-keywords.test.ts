import { beforeEach, describe, expect, it, vi } from "vitest";
import { KeywordSuggestionReason } from "@/shared/keyword-suggestions";
import { getSuggestedKeywordsTool } from "./get-suggested-keywords";
import { makeToolContext, textContent } from "./tool-test-support";

const { getAccessibleProject, getSuggestions } = vi.hoisted(() => ({
  getAccessibleProject: vi.fn(),
  getSuggestions: vi.fn(),
}));

vi.mock("@/server/features/projects/services/ProjectService", () => ({
  ProjectService: { getAccessibleProject },
}));
vi.mock("@/server/features/keywords/services/KeywordSuggestionService", () => ({
  KeywordSuggestionService: { getSuggestions },
}));

describe("get_suggested_keywords", () => {
  beforeEach(() => {
    getAccessibleProject.mockResolvedValue({
      id: "project_1",
      domain: "harborviewjeep.com",
    });
    getSuggestions.mockResolvedValue({
      suggestions: [],
      canGenerate: false,
      sourceReports: [],
      searchConsoleConnected: true,
    });
  });

  it("rejects empty selections, duplicates and billable provider names", () => {
    const schema = getSuggestedKeywordsTool.config.inputSchema.sources;
    for (const input of [
      [],
      ["gsc", "gsc"],
      ["dataforseo_ads"],
      ["google_ads"],
    ]) {
      expect(schema.safeParse(input).success).toBe(false);
    }
  });

  it("reports a skipped GSC source without a reconnect prompt", async () => {
    getSuggestions.mockResolvedValue({
      suggestions: [],
      canGenerate: false,
      searchConsoleConnected: null,
      sourceReports: [{ source: "saved", state: "empty", contributed: 0 }],
    });
    const result = await getSuggestedKeywordsTool.handler(
      { projectId: "project_1", sources: ["saved"] },
      makeToolContext(),
    );
    expect(getSuggestions).toHaveBeenCalledWith(
      expect.objectContaining({ id: "project_1" }),
      ["saved"],
    );
    expect(textContent(result)).not.toContain("connect");
    expect(textContent(result)).not.toContain("research_project_website");
    expect(result.structuredContent).toMatchObject({
      sourceReports: [{ source: "saved", state: "empty" }],
    });
    getSuggestedKeywordsTool.config.outputSchema.parse(
      result.structuredContent,
    );
  });

  it("lists suggestions as research_keywords seeds", async () => {
    getSuggestions.mockResolvedValue({
      suggestions: [
        {
          keyword: "jeep lease",
          reason: KeywordSuggestionReason.CloseToTopThree,
          sources: ["gsc"],
        },
      ],
      canGenerate: false,
      sourceReports: [],
      searchConsoleConnected: true,
    });

    const result = await getSuggestedKeywordsTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(textContent(result)).toContain("to research_keywords as seeds");
    expect(textContent(result)).toContain("jeep lease");
    expect(result.structuredContent).toMatchObject({
      suggestions: [
        {
          keyword: "jeep lease",
          reason: KeywordSuggestionReason.CloseToTopThree,
          sources: ["gsc"],
        },
      ],
    });
  });

  it("points a project without topics at website research", async () => {
    getSuggestions.mockResolvedValue({
      suggestions: [],
      canGenerate: true,
      sourceReports: [],
      searchConsoleConnected: true,
    });

    const result = await getSuggestedKeywordsTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(textContent(result)).toContain(
      "research_project_website with the project's website",
    );
  });

  it("links to connecting Search Console when it isn't connected", async () => {
    getSuggestions.mockResolvedValue({
      suggestions: [],
      canGenerate: false,
      sourceReports: [],
      searchConsoleConnected: false,
    });

    const result = await getSuggestedKeywordsTool.handler(
      { projectId: "project_1" },
      makeToolContext(),
    );

    expect(textContent(result)).toContain(
      "Search Console isn't connected; once the user connects it at https://open-seo.test/p/project_1/search-performance",
    );
  });
});
