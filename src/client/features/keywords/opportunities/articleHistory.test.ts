import { it, expect, vi, afterEach } from "vitest";
import { changeHistory, loadHistory } from "./articleHistory";
afterEach(() => vi.unstubAllGlobals());
it("keeps five distinct versions and prevents a stale tab from clearing newer work", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  const first = changeHistory("test", [], "one");
  const saved = ["two", "three", "four", "five", "six", "six"].reduce(
    (prev, s) => changeHistory("test", prev, s),
    first,
  );
  expect(saved.map((item) => item.text)).toEqual([
    "six",
    "five",
    "four",
    "three",
    "two",
  ]);
  expect(() => changeHistory("test", first, null)).toThrow(/History changed/);
  expect(loadHistory("test")).toEqual(saved);
  expect(changeHistory("test", saved, null)).toEqual([]);
  expect(store.size).toBe(0);
});
it("does not overwrite unreadable storage", () => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: () => "broken", setItem });
  expect(loadHistory("test")).toBeNull();
  expect(() => changeHistory("test", [], "draft")).toThrow(/unavailable/);
  expect(setItem).not.toHaveBeenCalled();
});
