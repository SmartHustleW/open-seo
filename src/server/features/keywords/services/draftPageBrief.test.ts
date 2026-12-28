import { expect, it, vi } from "vitest";
import { draftPageBrief } from "./draftPageBrief";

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
  projectId: project.id,
  keyword: "ski lessons",
  role: "pillar",
  intent: "commercial",
  language: "zh",
  related: ["ski lessons pricing"],
  adjacent: ["buy ski lessons"],
} as const;
const request = {
  ...input,
  related: [...input.related],
  adjacent: [...input.adjacent],
};
const section = {
  heading: "Compare",
  subheading: "Time",
  detail: "Explain time limits",
  proof: "Confirm opening hours",
};
const output = {
  title: "Lessons",
  meta: "Choose a lesson",
  h1: "Ski lessons",
  goal: "Compare options",
  entities: ["skiing"],
  questions: ["When?", "Where?"],
  answer: "Verify [dates]",
  outline: [section, { ...section, heading: "Plan" }],
  tasks: ["Review", "Verify"],
};
it("sends only page context and market once and meters the step", async () => {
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
      expect(maxRetries).toBe(0);
      expect(JSON.parse(prompt)).toEqual({
        keyword: input.keyword,
        intent: input.intent,
        role: input.role,
        related: input.related,
        adjacent: input.adjacent,
        market: { countryCode: 2840, language: "en" },
        outputLanguage: "Simplified Chinese",
      });
      await onStepFinish({});
      return { output };
    },
  );
  expect(await draftPageBrief(project, customer, request)).toEqual(output);
  expect(bill).toHaveBeenCalledExactlyOnceWith(
    { ...customer, projectId: "a" },
    [
      {
        provider: "openrouter",
        creditFeature: "agent",
        costUsd: 0.02,
        operation: "keyword_page_brief",
      },
    ],
  );
});
it("never calls the model without credit admission", async () => {
  admission.mockRejectedValueOnce(new Error("insufficient credits"));
  await expect(draftPageBrief(project, customer, request)).rejects.toThrow(
    "insufficient credits",
  );
  expect(generate).not.toHaveBeenCalled();
});
it("rejects invented links even in nested verification fields", async () => {
  generate.mockResolvedValueOnce({
    output: {
      ...output,
      outline: [section, { ...section, proof: "https://example.org" }],
    },
  });
  await expect(draftPageBrief(project, customer, request)).rejects.toThrow(
    /unverified links/,
  );
});
it("does not deliver incomplete model responses", async () => {
  generate.mockResolvedValueOnce({ output: { ...output, outline: [] } });
  await expect(draftPageBrief(project, customer, request)).rejects.toThrow(
    /outline/,
  );
});
