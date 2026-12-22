import { sort } from "remeda";
import { normalizeKeyword } from "@/shared/keyword-text";

const stop = new Set(
  "a an the for of at and to in with or on by from is are it this your you i do can my".split(
    " ",
  ),
);

// Keep modifiers for retrieval. Overlapping character pairs let a Chinese
// query match a phrase embedded in a longer title without a tokenizer API.
export function tokens(text: string) {
  const parts =
    normalizeKeyword(text).match(
      /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}])+/gu,
    ) ?? [];
  return parts.flatMap((part) => {
    if (stop.has(part)) return [];
    if (!/\p{Script=Han}/u.test(part)) return [part];
    const chars = Array.from(part);
    return chars.length === 1
      ? chars
      : chars.slice(1).map((c, i) => chars[i] + c);
  });
}

function frequencies(text: string) {
  const counts = new Map<string, number>();
  for (const term of tokens(text))
    counts.set(term, (counts.get(term) ?? 0) + 1);
  return counts;
}

type Vector = Map<number, number>;
function unit(vector: Vector) {
  let squares = 0;
  for (const value of vector.values()) squares += value * value;
  const length = Math.sqrt(squares);
  if (length) for (const [id, value] of vector) vector.set(id, value / length);
  return vector;
}
function cosine(a: Vector, b: Vector): number {
  if (a.size > b.size) return cosine(b, a);
  let sum = 0;
  for (const [id, value] of a) sum += value * (b.get(id) ?? 0);
  return Math.min(1, sum);
}

export type Document = {
  url: string;
  title: string;
  description: string;
  passages: string[];
  revision?: string;
};

// Share exactly the same term statistics and length normalization for pages
// and individual passages. The two indexes have different document lengths.
export function termIndex<T>(
  pages: T[],
  content: (page: T) => string,
  count = (page: T) => frequencies(content(page)),
) {
  const df = new Map<string, number>();
  const docs = pages.map((page) => {
    const counts = count(page);
    let size = 0;
    for (const [term, n] of counts) {
      df.set(term, (df.get(term) ?? 0) + 1);
      size += n;
    }
    return { page, counts, size };
  });
  const average = docs.reduce((sum, d) => sum + d.size, 0) / docs.length || 1;
  const idf = (term: string) =>
    Math.log((docs.length + 1) / ((df.get(term) ?? 0) + 0.5));
  function rank(doc: (typeof docs)[number], query: Iterable<string>) {
    const { counts, size } = doc;
    let bm25 = 0;
    const matched: string[] = [];
    for (const term of query) {
      const n = counts.get(term);
      if (!n) continue;
      matched.push(term);
      bm25 +=
        (idf(term) * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * size) / average));
    }
    return { bm25, matched };
  }
  return { docs, df, idf, rank };
}

const content = (page: Document) =>
  [page.title, page.title, page.description, ...page.passages].join(" ");

// Explicit semantic analysis (ESA). Each audited document is a concept.
// A term points to the pages it occurs on. Summing those vectors for a text
// lets two words meet through a page that uses both, even without a literal hit.
export type TermCache = Map<
  string,
  { key: string; counts: Map<string, number> }
>;
export function hybridIndex(pages: Document[], cache?: TermCache) {
  // Only cache audited content. Global document frequencies and vectors must
  // always reflect the current corpus, including pages removed since last run.
  const next: TermCache = new Map();
  const { docs, df, idf, rank } = termIndex(pages, content, (page) => {
    if (!cache || !page.revision) return frequencies(content(page));
    const key = JSON.stringify([page.revision, page.title, page.description]);
    const entry = cache.get(page.url);
    const counts =
      entry?.key === key ? entry.counts : frequencies(content(page));
    next.set(page.url, { key, counts });
    return counts;
  });
  if (cache) {
    cache.clear();
    for (const [url, entry] of next) cache.set(url, entry);
  }
  const weight = (term: string, n: number) => idf(term) * (1 + Math.log(n));
  const concepts = new Map<string, Vector>();
  for (const [id, doc] of docs.entries()) {
    for (const [term, n] of doc.counts) {
      // Drop ubiquitous terms and bound the projection cost on large audits.
      if ((df.get(term) ?? 0) > Math.min(64, Math.max(2, docs.length * 0.8)))
        continue;
      const axis = concepts.get(term) ?? new Map<number, number>();
      axis.set(id, weight(term, n) / Math.sqrt(doc.size));
      concepts.set(term, axis);
    }
  }
  for (const axis of concepts.values()) unit(axis);
  function embed(counts: Map<string, number>) {
    const result: Vector = new Map();
    for (const [term, n] of counts) {
      const axis = concepts.get(term);
      if (!axis) continue;
      const w = weight(term, n);
      for (const [id, v] of axis) result.set(id, (result.get(id) ?? 0) + w * v);
    }
    return unit(result);
  }
  const vectors = docs.map((d) => embed(d.counts));
  return function search(text: string) {
    const query = frequencies(text);
    const vector = embed(query);
    const results = docs
      .map((doc, i) => {
        return {
          page: doc.page,
          ...rank(doc, query.keys()),
          cosine: cosine(vector, vectors[i]),
        };
      })
      .filter((hit) => hit.bm25 > 0 || hit.cosine >= 0.12);
    const peak = results.reduce((max, r) => Math.max(max, r.bm25), 0) || 1;
    return sort(
      results.map((hit) => ({
        ...hit,
        score: (0.6 * hit.bm25) / peak + 0.4 * hit.cosine,
      })),
      (a, b) => b.score - a.score || a.page.url.localeCompare(b.page.url),
    );
  };
}
