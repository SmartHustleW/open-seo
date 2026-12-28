import type { z } from "zod";
import { attributes } from "@/shared/editorial/queryAttributes";
import { safeHttpUrl } from "@/shared/safe-url";
import { normalizeKeyword } from "@/shared/keyword-text";
import type { PageDraft } from "@/shared/page-brief";
import type { articleResponse } from "@/shared/article";
import type { BriefRequest } from "./page-brief";

export const articleLimit = 40000;
const oneLine = (s: string) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
export function composeArticle(
  draft: PageDraft,
  language: BriefRequest["language"],
  generated?: z.infer<typeof articleResponse>,
) {
  const todo = (en: string, zh: string) =>
    language === "zh" ? "［待核实 · " + zh + "］" : "[VERIFY · " + en + "]";
  const sections = draft.outline.map((s, i) => {
    const text = generated?.sections[i];
    return [
      "## " + oneLine(s.heading),
      text?.body ?? todo(s.detail, s.detail),
      "### " + oneLine(s.subheading),
      text?.example ?? todo(s.proof, s.proof),
    ];
  });
  return [
    "# " + oneLine(draft.h1),
    generated?.introduction ??
      todo("Answer the main question", "直接回答核心问题"),
    ...sections.flat(),
    generated?.conclusion ??
      todo("Give a practical next step", "给出可执行的下一步"),
  ].join("\n\n");
}

const tokens = (text: string) =>
  normalizeKeyword(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const source = /<(https?:\/\/[^<>\s]+)>/giu;
function parseLine(line: string) {
  const text = oneLine(line);
  let invalid = false;
  const urls: string[] = [];
  const content = text
    .replace(source, (_, value: string) => {
      if (!safeHttpUrl(value) || /[\\\p{Cf}]/u.test(value)) {
        invalid = true;
        return "<invalid source>";
      } else urls.push(new URL(value).href);
      return " ";
    })
    .trim();
  return {
    content,
    urls,
    invalid: invalid || /[<>]|https?:\/\/|www\./i.test(content),
  };
}
export function paragraphs(text: string) {
  return text.split(/\r?\n/).map((raw, index) => {
    const parsed = parseLine(raw);
    const heading = parsed.content.match(/^(#{1,3})\s+/)?.[1] ?? "";
    const clean = parsed.content.slice(heading.length).trim();
    return { ...parsed, index: index + 1, heading, clean, key: tokens(clean) };
  });
}

function includesPhrase(body: string, phrase: string) {
  if (!phrase) return false;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(phrase))
    return body.includes(phrase);
  return (" " + body + " ").includes(" " + phrase + " ");
}
const fact =
  /\p{N}|[$£€¥]|\b(?:guarantee[ds]?|always|never|fastest|cheapest|best|only)\b|保证|绝对|第一(?!次|步|天|个|节|项|阶段)|唯一|最高|最低|最便宜|免费/iu;
const pricing = /\b(?:costs?|pricing|prices?|fees?)\b|价格|费用/i;
const placeholder = /\[|\]|［|］|\b(?:TODO|TBD)\b|待核实|待补充/i;

export function reviewArticle(
  text: string,
  targets: string[],
  reference: string,
) {
  const rows = paragraphs(text);
  const comparison = new Set(
    paragraphs(reference)
      .filter((r) => !r.heading)
      .map((r) => r.key),
  );
  const seen = new Map<string, number>();
  const duplicates: { line: number; other?: number }[] = [];
  const claims: { line: number; quote: string; urls: string[] }[] = [];
  const pending: number[] = [];
  const invalid: number[] = [];
  const body: string[] = [];
  for (const row of rows) {
    const { index, clean, urls, key } = row;
    if (row.invalid || (!key && urls.length > 0)) invalid.push(index);
    if (placeholder.test(clean)) {
      pending.push(index);
      continue;
    }
    if (fact.test(clean) || (!row.heading && pricing.test(clean)))
      claims.push({ line: index, quote: clean.slice(0, 110), urls });
    if (row.heading || !key) continue;
    body.push(key);
    if (key.length < (/[\p{Script=Han}]/u.test(key) ? 8 : 18)) continue;
    const other = seen.get(key);
    if (other || comparison.has(key)) duplicates.push({ line: index, other });
    seen.set(key, index);
  }
  const terms = [
    ...new Map(
      targets.filter((t) => tokens(t)).map((t) => [tokens(t), t]),
    ).values(),
  ];
  const missing = terms.filter(
    (term) => !body.some((content) => includesPhrase(content, tokens(term))),
  );
  const topics = attributes.flatMap(([name, pattern]) =>
    terms.some((term) => pattern.test(term))
      ? [{ name, present: body.some((content) => pattern.test(content)) }]
      : [],
  );
  const score = terms.length
    ? Math.round((100 * (terms.length - missing.length)) / terms.length)
    : null;
  const first = rows.find((r) => r.content);
  const structure =
    first?.heading === "#" &&
    !!first.key &&
    rows.filter((r) => r.heading === "#").length === 1 &&
    rows.some((r) => r.heading === "##" && r.key) &&
    body.length > 0;
  const ready =
    structure &&
    !invalid.length &&
    !pending.length &&
    !duplicates.length &&
    claims.every((c) => c.urls.length > 0);
  return {
    score,
    topics,
    missing,
    total: terms.length,
    structure,
    pending,
    invalid,
    duplicates,
    claims,
    ready,
  };
}

// Render a deliberately small Markdown subset. Only validated source URLs
// become links. Pasted HTML and link syntax remain literal text.
export function articleMarkdown(text: string) {
  return (
    paragraphs(text)
      .flatMap((row) => {
        const escaped = row.clean
          .replace(/[\\`*_[\]<>~|&!#]/g, "\\$&")
          .replace(
            /^([+-]|\d+[.)])(?=\s)/,
            (m) => m.slice(0, -1) + "\\" + m.slice(-1),
          );
        if (!escaped && !row.urls.length) return [];
        return [
          (row.heading ? row.heading + " " : "") +
            [escaped, ...row.urls.map((url) => "<" + url + ">")].join(" "),
        ];
      })
      .join("\n\n") + "\n"
  );
}
