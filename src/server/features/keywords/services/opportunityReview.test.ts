import { expect, it, vi } from "vitest";
import { reviewOpportunity, reviewEmdash } from "./opportunityReview";

const { admission, bill, generate } = vi.hoisted(() => ({
  admission: vi.fn(
    async (_customer: unknown, _message: string, run: () => Promise<unknown>) =>
      run(),
  ),
  bill: vi.fn(),
  generate: vi.fn(),
}));
vi.mock("@/server/billing/researchSpend", () => ({
  withResearchAdmission: admission,
  billResearchSpend: bill,
}));
vi.mock("@/server/lib/openrouter", () => ({
  getResearchModel: () => "mock",
  requireOpenRouterCostUsd: () => 0.02,
}));
vi.mock("ai", () => ({
  generateText: generate,
  Output: { object: () => ({}) },
}));
const project = { id: "a", languageCode: "en", locationCode: 2840 };
const customer = {
  userId: "u",
  userEmail: "private@example.com",
  organizationId: "org",
};
const input = {
  projectId: "a",
  keyword: "ski lessons",
  action: "refresh" as const,
  score: 80,
  hasPage: true,
};
it("sends only the agreed fields, disables provider retries and settles usage for the authorized project", async () => {
  const output = {
    intent: "Learn",
    nextStep: "Compare lessons",
    check: "Verify rates",
  };
  generate.mockImplementationOnce(
    async ({
      onStepFinish,
      prompt,
      maxRetries,
    }: {
      onStepFinish: (step: object) => Promise<void>;
      prompt: string;
      maxRetries: number;
    }) => {
      expect(maxRetries).toBe(0);
      expect(JSON.parse(prompt)).toEqual({
        keyword: "ski lessons",
        proposedAction: "Update page",
        score: 80,
        hasSampledPage: true,
        language: "en",
        locationCode: 2840,
      });
      await onStepFinish({});
      return { output };
    },
  );
  expect(await reviewOpportunity(project, customer, input)).toEqual(output);
  expect(bill).toHaveBeenCalledExactlyOnceWith(
    { ...customer, projectId: "a" },
    [
      {
        provider: "openrouter",
        creditFeature: "agent",
        operation: "keyword_opportunity_review",
        costUsd: 0.02,
      },
    ],
  );
});
it("never calls a model or charges when admission fails", async () => {
  admission.mockRejectedValueOnce(new Error("insufficient credits"));
  await expect(reviewOpportunity(project, customer, input)).rejects.toThrow(
    "insufficient credits",
  );
  expect(generate).not.toHaveBeenCalled();
  expect(bill).not.toHaveBeenCalled();
});
it("limits EmDash review context to the page outline, queries, signals and market", async () => {
  const fields = {
    title: "First lesson",
    headings: ["Equipment"],
    queries: ["what to bring"],
    reasons: ["CTR below 1%"],
  };
  const page = {
    ...fields,
    url: "https://example.com",
    body: "Private full body",
  };
  const output = {
    intent: "Learn",
    nextStep: "Add checklist",
    check: "Confirm gear list",
  };
  generate.mockImplementationOnce(
    async ({
      prompt,
      onStepFinish,
      maxRetries,
    }: {
      prompt: string;
      onStepFinish: (step: object) => Promise<void>;
      maxRetries: number;
    }) => {
      expect(JSON.parse(prompt)).toEqual({
        ...fields,
        language: "en",
        locationCode: 2840,
      });
      expect(maxRetries).toBe(0);
      await onStepFinish({});
      return { output };
    },
  );
  expect(await reviewEmdash(project, customer, page)).toEqual(output);
  expect(bill).toHaveBeenCalledExactlyOnceWith(
    { ...customer, projectId: "a" },
    [
      {
        provider: "openrouter",
        creditFeature: "agent",
        operation: "keyword_emdash_review",
        costUsd: 0.02,
      },
    ],
  );
});
