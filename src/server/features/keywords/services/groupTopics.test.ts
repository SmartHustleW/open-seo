import { expect, it, vi } from "vitest";
import { groupTopics } from "./groupTopics";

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
const keywords = ["ski hire", "rent skis"];
function response(ids: number[]) {
  return {
    output: {
      groups: [{ pages: ids.map((id) => ({ id, intent: "commercial" })) }],
    },
  };
}
it.each([{ ids: [0] }, { ids: [1, 1] }, { ids: [0, 2] }, { ids: [0, -1] }])(
  "rejects incomplete or invented page indices $ids",
  async ({ ids }) => {
    generate.mockResolvedValueOnce(response(ids));
    await expect(groupTopics(project, customer, keywords)).rejects.toThrow(
      /Incomplete topic groups/,
    );
  },
);
it("sends only page labels and the project market, with one metered provider request", async () => {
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
        language: "en",
        locationCode: 2840,
        pages: [
          { id: 0, keyword: "ski hire" },
          { id: 1, keyword: "rent skis" },
        ],
      });
      await onStepFinish({});
      return response([1, 0]);
    },
  );
  expect(await groupTopics(project, customer, keywords)).toEqual(
    response([1, 0]).output.groups,
  );
  expect(bill).toHaveBeenCalledExactlyOnceWith(
    { ...customer, projectId: "a" },
    [
      {
        provider: "openrouter",
        creditFeature: "agent",
        operation: "keyword_topic_groups",
        costUsd: 0.02,
      },
    ],
  );
});
it("does not start grouping without credit admission", async () => {
  admission.mockRejectedValueOnce(new Error("insufficient credits"));
  await expect(groupTopics(project, customer, keywords)).rejects.toThrow(
    "insufficient credits",
  );
  expect(generate).not.toHaveBeenCalled();
});
