import { z } from "zod";
import { KeywordSuggestionService } from "@/server/features/keywords/services/KeywordSuggestionService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";
import { buildConnectGscUrl } from "@/server/mcp/urls";
import { seedSourcesSchema } from "@/types/schemas/keywords";
import {
  KeywordSuggestionReason,
  seedSourceIds,
  seedSourceStates,
} from "@/shared/keyword-suggestions";

type Suggestion = { keyword: string; reason: KeywordSuggestionReason };

const REASON_TEXT: Record<KeywordSuggestionReason, string> = {
  [KeywordSuggestionReason.CloseToTopThree]: "Search Console: ranks 4–6",
  [KeywordSuggestionReason.CloseToPageOne]: "Search Console: ranks 11–20",
  [KeywordSuggestionReason.FromYourSite]: "saved topic",
  [KeywordSuggestionReason.SavedKeyword]: "saved keyword",
};

const SUGGESTION_COLUMNS: McpTableColumn<Suggestion>[] = [
  { header: "keyword", value: (row) => row.keyword },
  { header: "why", value: (row) => REASON_TEXT[row.reason] },
];

const researchWebsiteHint = (website: string) =>
  `research_project_website with the ${website} suggests topics and keywords from its pages, for credits.`;

const inputSchema = {
  projectId: projectIdSchema,
  sources: seedSourcesSchema.describe(
    "In priority order. Defaults to gsc and topics. Add saved for the 100 most recent keywords in the project’s default market. Omitted sources are never queried.",
  ),
} as const;

export const getSuggestedKeywordsTool = {
  name: "get_suggested_keywords",
  config: {
    title: "Get suggested keywords",
    description:
      "Suggest up to 10 short seed keywords to research next: by default, Search Console searches where the site's best page ranks 4–6 (close to the top 3) or 11–20 (close to page 1), then the project's saved topics. Use it when the user asks what to research or where to start. Search Console suggestions need a connected property. Uses no credits. Optional sources override the default list. Pass the suggestions to research_keywords as seeds.",
    inputSchema,
    outputSchema: z.looseObject({
      suggestions: z.array(
        z.looseObject({
          keyword: z.string(),
          reason: z.enum(KeywordSuggestionReason),
          sources: z.array(z.enum(seedSourceIds)),
        }),
      ),
      sourceReports: z.array(
        z.looseObject({
          source: z.enum(seedSourceIds),
          state: z.enum(seedSourceStates),
          contributed: z.number().int().nonnegative(),
        }),
      ),
      searchConsoleConnected: z.boolean().nullable(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof inputSchema>>, context) => {
      const {
        suggestions,
        canGenerate,
        searchConsoleConnected,
        sourceReports,
      } = await KeywordSuggestionService.getSuggestions(
        context.project,
        args.sources,
      );
      const hasWebsite = Boolean(context.project.domain);

      let text: string;
      if (suggestions.length > 0) {
        text = `${suggestions.length} suggested seed keywords. Pass up to 5 to research_keywords as seeds.${canGenerate ? ` ${researchWebsiteHint("project's website")}` : ""}`;
      } else if (args.sources) {
        text = "No eligible short seed keywords from the selected sources.";
      } else if (!hasWebsite) {
        text = `No suggested keywords: the project has no website yet. ${researchWebsiteHint("business's website")}`;
      } else if (canGenerate) {
        text = `No suggested keywords yet: the project has no saved topics. ${researchWebsiteHint("project's website")}`;
      } else {
        text =
          "No suggested keywords: none of the project's saved topics is three words or fewer. research_keywords on the business's main products or services finds keywords to target.";
      }
      const gsc = sourceReports.find((report) => report.source === "gsc");
      if (gsc?.state === "rate_limited" || gsc?.state === "unavailable") {
        text +=
          gsc.state === "rate_limited"
            ? " Search Console rate limit reached. Retry later."
            : " Search Console unavailable. Check API access or retry later.";
      }
      if (hasWebsite && searchConsoleConnected === false) {
        const connectUrl = buildConnectGscUrl(context.baseUrl, args.projectId);
        text += ` Search Console isn't connected; once the user connects it at ${connectUrl}, searches the site already ranks for are suggested too.`;
      }
      if (suggestions.length > 0)
        text += `\n${formatMcpTable(suggestions, SUGGESTION_COLUMNS)}`;

      return mcpResponse({
        text,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/keywords`,
        ),
        structuredContent: {
          suggestions,
          searchConsoleConnected,
          sourceReports,
        },
      });
    },
  ),
};
