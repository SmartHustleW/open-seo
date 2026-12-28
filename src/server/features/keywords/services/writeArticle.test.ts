import { expect, it, vi } from "vitest";
import { writeArticle } from "./writeArticle";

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

const section = {
  heading: "Example",
  subheading: "Details",
  detail: "Compare terms",
  proof: "Check publisher",
};
const brief = {
  h1: "Ski lessons",
  goal: "Make a choice",
  entities: ["skiing"],
  outline: [section, { ...section, heading: "Compare" }],
  questions: ["Where?", "When?"],
};
const request = {
  projectId: project.id,
  keyword: "ski lessons",
  language: "zh" as const,
  role: "pillar" as const,
  intent: "commercial" as const,
  brief,
};
const part = {
  body: "Compare different classes.",
  example: "Consider your schedule.",
};
const output = {
  introduction: "Choose a class.",
  sections: [part, part],
  conclusion: "Check the timetable.",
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
        keyword: request.keyword,
        intent: request.intent,
        role: request.role,
        brief,
        market: { locationCode: 2840, languageCode: "en" },
        outputLanguage: "Simplified Chinese",
      });
      await onStepFinish({});
      return { output };
    },
  );
  expect(await writeArticle(project, customer, request)).toEqual(output);
  expect(bill).toHaveBeenCalledExactlyOnceWith(
    { ...customer, projectId: "a" },
    [
      {
        provider: "openrouter",
        creditFeature: "agent",
        costUsd: 0.02,
        operation: "keyword_article_draft",
      },
    ],
  );
});
it("never calls the model without credit admission", async () => {
  admission.mockRejectedValueOnce(new Error("insufficient credits"));
  await expect(writeArticle(project, customer, request)).rejects.toThrow(
    "insufficient credits",
  );
  expect(generate).not.toHaveBeenCalled();
});

it("does not attribute fabricated model links to a source", async () => {
  generate.mockResolvedValueOnce({
    output: { ...output, introduction: "Visit https://unverified.example" },
  });
  await expect(writeArticle(project, customer, request)).rejects.toThrow(
    /plain paragraph/,
  );
});
it("requires one generated section per supplied heading", async () => {
  generate.mockResolvedValueOnce({
    output: { ...output, sections: [part, part, part] },
  });
  await expect(writeArticle(project, customer, request)).rejects.toThrow(
    /Incomplete article/,
  );
});
it("rejects private context before making a paid request", async () => {
  const excess = { ...request, comparison: "private excerpt" };
  await expect(writeArticle(project, customer, excess)).rejects.toThrow(
    /comparison/,
  );
  expect(generate).not.toHaveBeenCalled();
});
