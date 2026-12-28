import { sort } from "remeda";
import { normalizeKeyword } from "@/shared/keyword-text";
import { safeHttpUrl } from "@/shared/safe-url";
import { queryAttribute, subject, type buildTopicMap } from "./buildTopicMap";
import { termIndex, tokens } from "./hybridSearch";
import { originOf, type semanticCorpus } from "./semanticAnalysis";
import type { Source } from "./semanticSource";

type Topic = ReturnType<typeof buildTopicMap>[number];
type Corpus = ReturnType<typeof semanticCorpus>;
type Question = {
  query: string;
  focus: string;
  impressions: number | null;
  intent: string;
  pattern?: RegExp;
};

// Hypotheses fill missing angles only. No fabricated impression counts.
function expand(topic: Topic) {
  const questions: Question[] = [];
  const seen = new Set<string>();
  const intents = new Set<string>();
  for (const branch of topic.branches) {
    const key = normalizeKeyword(branch.query);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    intents.add(branch.attribute);
    if (questions.length < 6)
      questions.push({
        query: branch.query,
        focus: subject(branch.query),
        impressions: branch.impressions,
        intent: branch.attribute,
        pattern: queryAttribute(branch.query)?.[1],
      });
  }
  const name = topic.entity;
  const zh = /\p{Script=Han}/u.test(name);
  const probes: [string, string, string, RegExp][] = [
    [
      "Definition",
      "what is " + name,
      "什么是" + name,
      /\b(is|means|refers to|defined as|definition)\b|是指|指的是|定义|是一/u,
    ],
    [
      "Example",
      name + " example",
      name + "示例",
      /\b(examples?|case study|for instance)\b|示例|例如|案例|比如/u,
    ],
    [
      "Limits",
      name + " limitations",
      name + "限制",
      /\b(limits?|limitations?|except|unless|cannot|restrictions?)\b|限制|例外|不适用|无法/u,
    ],
    [
      "Instructions",
      name + " guide",
      name + "教程",
      /\b(steps?|guide|tutorial|how to)\b|步骤|教程|指南|如何/u,
    ],
    [
      "Comparison",
      "compare " + name,
      name + "对比",
      /\b(compare|comparison|versus|vs|alternatives?)\b|比较|对比|替代/u,
    ],
  ];
  let added = 0;
  for (const [intent, en, cn, pattern] of probes) {
    const query = zh ? cn : en;
    if (intents.has(intent) || seen.has(normalizeKeyword(query))) continue;
    questions.push({ query, focus: name, impressions: null, intent, pattern });
    if (++added === 3) break;
  }
  return questions;
}

const linkPattern = /https?:\/\/[^\s<>"'，。；、）]+/giu;
type Passage = {
  phrases?: Set<string>;
  doc: Source;
  number: number;
  text: string;
  body: string;
};
function passageIndex(corpus: Corpus) {
  const passages: Passage[] = [];
  let total = 0;
  for (const doc of corpus.docs.values()) {
    total += doc.passages.length;
    for (const [index, text] of doc.passages.entries()) {
      if (passages.length >= 12000) break;
      const body = text
        .replace(linkPattern, " ")
        .normalize("NFKC")
        .toLowerCase();
      passages.push({ doc, number: index + 1, text, body });
    }
  }
  return { ...termIndex(passages, (p) => p.body), total };
}

function assess(p: Passage) {
  const { doc, number, text, body } = p;
  const reference = (text.match(linkPattern) ?? []).some((value) => {
    if (!safeHttpUrl(value)) return false;
    const target = new URL(value);
    return target.origin + target.pathname !== doc.url;
  });
  const types = doc.schemaTypes;
  const schema =
    types === undefined
      ? "Unknown"
      : !types.length
        ? "None reported"
        : types.includes("SoftwareApplication")
          ? "SoftwareApplication"
          : types.some((t) =>
                ["Article", "BlogPosting", "NewsArticle"].includes(t),
              )
            ? "Article"
            : types.includes("Product")
              ? "Product"
              : "Other";
  return {
    url: doc.url,
    number,
    reference,
    schema,
    year: /(?:^|\D)(?:19|20)\d{2}(?!\d)/u.test(body),
    quantity:
      /(?:[$€£¥]\s*\d|\d\s*(?:%|usd\b|eur\b|gbp\b|days?\b|hours?\b|ms\b|kg\b|元|天|小时|秒))/u.test(
        body,
      ),
    method:
      /\b(tested|measured|sample|experiment|example|methodology|survey|steps?)\b|实测|样本|示例|例如|测试方法|步骤|实验|调查/u.test(
        body,
      ),
  };
}

// Directional overlap of distinct token triples. Compare only other pages
// mentioning the subject. Wording differences cannot establish original facts.
function triples(passage: Passage) {
  if (passage.phrases) return passage.phrases;
  const words = tokens(passage.body);
  passage.phrases = new Set(
    words.slice(2).map((w, i) => words[i] + " " + words[i + 1] + " " + w),
  );
  return passage.phrases;
}
function overlap(hit: Passage, peers: Passage[]) {
  const phrases = triples(hit);
  let best: number | null = null;
  let closest: { url: string; number: number } | null = null;
  if (phrases.size)
    for (const peer of peers) {
      if (peer.doc.url === hit.doc.url) continue;
      const other = triples(peer);
      if (!other.size) continue;
      let shared = 0;
      for (const key of other) if (phrases.has(key)) shared++;
      const value = Math.round((100 * shared) / phrases.size);
      if (best === null || value > best) {
        best = value;
        if (shared) closest = { url: peer.doc.url, number: peer.number };
      }
      if (best === 100) break;
    }
  return { overlap: best, closest };
}
function retrieve(question: Question, index: ReturnType<typeof passageIndex>) {
  const terms = Array.from(new Set(tokens(question.focus)));
  if (!terms.length) return [];
  const query = new Set(tokens(question.query));
  const related = index.docs.filter((d) => terms.every((t) => d.counts.has(t)));
  // A heading that just repeats the query is not an answer.
  const matches = sort(
    related
      .filter((d) => d.counts.size >= terms.length + 2)
      .filter((d) => !question.pattern || question.pattern.test(d.page.body))
      .map((d) => ({ passage: d.page, score: index.rank(d, query).bm25 })),
    (a, b) =>
      b.score - a.score ||
      a.passage.doc.url.localeCompare(b.passage.doc.url) ||
      a.passage.number - b.passage.number,
  );
  const peers = related.map((d) => d.page);
  const pages = new Set<string>();
  const seen = new Set<string>();
  const hits = [];
  for (const { passage, score } of matches) {
    if (pages.has(passage.doc.url)) continue;
    const signature = tokens(passage.body).join(" ");
    if (seen.has(signature)) continue;
    seen.add(signature);
    pages.add(passage.doc.url);
    hits.push({
      ...assess(passage),
      bm25: Number(score.toFixed(4)),
      ...overlap(passage, peers),
    });
    if (hits.length === 3) break;
  }
  return hits;
}

export function answerResearch(topic: Topic, corpus: Corpus) {
  const same = originOf(topic) === corpus.origin;
  const index = passageIndex(
    same ? corpus : { ...corpus, docs: new Map<string, Source>() },
  );
  const questions = expand(topic).map((q) => ({
    query: q.query,
    intent: q.intent,
    impressions: q.impressions,
    candidates: retrieve(q, index),
  }));
  return {
    topicId: topic.id,
    origin: originOf(topic),
    entity: topic.entity,
    passages: index.docs.length,
    totalPassages: index.total,
    observedTotal: topic.branches.length,
    questions,
  };
}
export type AnswerReport = ReturnType<typeof answerResearch>;
export type Candidate = AnswerReport["questions"][number]["candidates"][number];
