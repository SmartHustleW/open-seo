import { describe, expect, it } from "vitest";
import {
  enqueue,
  handoff,
  parseQueue,
  receiveDrafts,
  reviewTask,
} from "@/shared/editorial/agentTasks";

const site = "https://example.com/";
const input = {
  host: "example.com",
  primary: "exchange rates",
  brief: "# Test brief",
  priority: 77,
  kind: "Review CTR",
  suggestedPage: site + "rates",
  language: "en" as const,
};
const queued = () => enqueue([], [input])[0];
const publication = {
  type: "publish" as const,
  page: site + "rates",
  date: "2025-05-01",
};
const response = (id: string, revision = 0) => ({
  id,
  revision,
  draft: "Draft for review",
});

describe("editorial task queue", () => {
  it("keeps existing work when another scan contains the same normalized keyword", () => {
    const first = queued();
    const next = enqueue(
      [first],
      [
        {
          ...input,
          primary: " Exchange  Rates ",
          priority: 99,
          brief: "Updated",
        },
        { ...input, primary: "fees", priority: 83 },
        { ...input, language: "zh", priority: null },
      ],
    );
    expect(next.map((task) => task.priority)).toEqual([83, 77, null]);
    expect(next[1]).toEqual(first);
    expect(parseQueue(JSON.stringify(next))).toEqual(next);
  });
  it("maps writer replies by ID, never by array position", () => {
    const tasks = enqueue([], [input, { ...input, primary: "transfers" }]);
    const returned = receiveDrafts(
      tasks,
      JSON.stringify([response(tasks[1].id)]),
    );
    expect(returned[0].status).toBe("Queued");
    expect(returned[1]).toMatchObject({
      draft: "Draft for review",
      revision: 1,
      status: "In review",
    });
    expect(JSON.parse(handoff(returned, "json"))).toMatchObject({
      jobs: [{ id: tasks[0].id, kind: input.kind, priority: input.priority }],
    });
  });
  it("rejects a whole batch with duplicate, unknown, stale or unauthorized fields", () => {
    const task = queued();
    const good = response(task.id);
    for (const entries of [
      [good, good],
      [good, response(queued().id)],
      [{ ...good, status: "Approved" }],
      [response(task.id, 1)],
      [{ ...good, draft: "  " }],
    ]) {
      expect(() => receiveDrafts([task], JSON.stringify(entries))).toThrow();
    }
    expect(task.status).toBe("Queued");
  });
  it("requires feedback and passes the revision and previous draft back to the writer", () => {
    const task = queued();
    const reply = JSON.stringify([response(task.id)]);
    const [received] = receiveDrafts([task], reply);
    expect(() =>
      reviewTask(received, { type: "changes", feedback: " " }, site),
    ).toThrow();
    const changed = reviewTask(
      received,
      { type: "changes", feedback: "Add sources" },
      site,
    );
    expect(JSON.parse(handoff([changed], "json"))).toMatchObject({
      jobs: [
        {
          feedback: "Add sources",
          revision: 1,
          previousDraft: "Draft for review",
        },
      ],
    });
    expect(handoff([changed], "md")).toContain("Add sources");
    expect(() => receiveDrafts([changed], reply)).toThrow();
    const [next] = receiveDrafts(
      [changed],
      JSON.stringify([response(task.id, 1)]),
    );
    expect(next).toMatchObject({ status: "In review", revision: 2 });
  });
  it("requires approval before recording publication and protects approved work from imports", () => {
    const task = queued();
    const reply = JSON.stringify([response(task.id)]);
    expect(() => reviewTask(task, { type: "approve" }, site)).toThrow();
    const [received] = receiveDrafts([task], reply);
    expect(() => reviewTask(received, publication, site)).toThrow();
    const approved = reviewTask(received, { type: "approve" }, site);
    expect(() =>
      receiveDrafts([approved], JSON.stringify([response(task.id, 1)])),
    ).toThrow();
    expect(() => handoff([approved], "md")).toThrow();
    const published = reviewTask(approved, publication, site);
    expect(published.status).toBe("Published");
    expect(reviewTask(published, { type: "correct" }, site)).toMatchObject({
      status: "Approved",
      publication: undefined,
    });
  });
  it("checks URL prefixes, domain boundaries, credentials, fragments and Pacific dates", () => {
    const task = queued();
    const [received] = receiveDrafts(
      [task],
      JSON.stringify([response(task.id)]),
    );
    const approved = reviewTask(received, { type: "approve" }, site);
    const save = (
      page: string,
      property = "sc-domain:example.com",
      date = publication.date,
    ) => reviewTask(approved, { ...publication, page, date }, property);
    expect(save("https://shop.example.com/item").status).toBe("Published");
    for (const page of [
      "https://otherexample.com/rates",
      "https://example.com.evil.org/",
      site + "rates#part",
      "https://a:b@example.com/",
      "javascript:alert(1)",
    ]) {
      expect(() => save(page)).toThrow();
    }
    expect(() => save(site + "rates", site + "blog/")).toThrow();
    expect(() => save(site, site, "2099-04-20")).toThrow();
    expect(() => save(site, site, "2025-02-30")).toThrow();
  });
});
