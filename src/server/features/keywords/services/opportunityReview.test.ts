import { expect, it, vi } from "vitest";
import { reviewOpportunity } from "./opportunityReview";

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
