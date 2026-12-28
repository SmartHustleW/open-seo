/** Why a search is suggested on the keyword research page. */
export enum KeywordSuggestionReason {
  /** Search Console: the site's best page ranks 4–6. */
  CloseToTopThree = "close_to_top_three",
  /** Search Console: the site's best page ranks on page 2. */
  CloseToPageOne = "close_to_page_one",
  /** The project's saved topics, from website setup or a generation. */
  FromYourSite = "from_your_site",
  SavedKeyword = "saved_keyword",
}

// Only sources that can be read without incurring research charges belong here.
export const seedSourceIds = ["gsc", "topics", "saved"] as const;
export type SeedSourceId = (typeof seedSourceIds)[number];
export const seedSourceStates = [
  "ready",
  "empty",
  "disconnected",
  "rate_limited",
  "unavailable",
] as const;
