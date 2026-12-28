import type { KeywordIntent } from "@/types/keywords";

// These are query wording hints. Never substitute them for provider intent
// when saving a keyword or acquiring paid metrics.
export function inferIntent(text: string): KeywordIntent {
  if (/\b(log ?in|sign in|official site|dashboard)\b|登录|登陆|官网/.test(text))
    return "navigational";
  if (
    /\b(how|what|why|when|where|tutorial|guide)\b|如何|怎么|什么|教程|指南/.test(
      text,
    )
  )
    return "informational";
  if (
    /\b(buy|order|book now|download|subscribe|coupon)\b|购买|下载|订阅|优惠券/.test(
      text,
    )
  )
    return "transactional";
  if (
    /\b(best|top|vs|versus|compare|comparison|reviews?|alternatives?|pricing|prices?)\b|最好|最佳|推荐|对比|测评|价格/.test(
      text,
    )
  )
    return "commercial";
  return "unknown";
}

const modifiers = new Set(
  "the a an for and to of in is on with how what why where when do i use best top vs versus compare comparison review reviews price prices pricing buy guide tutorial download".split(
    " ",
  ),
);

// Latin words and overlapping Han character pairs work without shipping
// dictionaries to the worker. Keep numbers, e.g. product model numbers.
function terms(text: string) {
  const words =
    text
      .replace(
        /如何|怎么|什么|教程|指南|购买|下载|最佳|最好|推荐|对比|价格/g,
        " ",
      )
      .match(/\p{Script=Han}+|[\p{Script=Latin}\p{N}]+/gu) ?? [];
  const tokens = new Set<string>();
  for (const word of words) {
    if (modifiers.has(word)) continue;
    if (/\p{Script=Han}/u.test(word)) {
      const chars = Array.from(word);
      for (let i = 1; i < chars.length; i++)
        tokens.add(chars[i - 1] + chars[i]);
    } else tokens.add(word);
  }
  return tokens;
}

export type Topic = { query: string; page: string; tokens: Set<string> };

export function topicSeed(query: string, page: string): Topic {
  return { query, page, tokens: terms(query.normalize("NFKC").toLowerCase()) };
}

// Match against the leading query of each topic, so a broad phrase cannot
// join two unrelated clusters through a chain of weaker matches.
export function topicFor(topics: Topic[], query: string, page: string) {
  const candidate = topicSeed(query, page);
  let best: Topic | undefined;
  let bestScore = 0;
  for (const topic of topics) {
    let shared = 0;
    for (const token of candidate.tokens) if (topic.tokens.has(token)) shared++;
    if (!shared) continue;
    const samePage = !!page && topic.page === page;
    if (shared < 2 && !samePage) continue;
    const similarity =
      shared / Math.sqrt(topic.tokens.size * candidate.tokens.size);
    if (similarity >= (samePage ? 0.6 : 0.8) && similarity > bestScore) {
      bestScore = similarity;
      best = topic;
    }
  }
  if (best) return best.query;
  topics.push(candidate);
  return candidate.query;
}
