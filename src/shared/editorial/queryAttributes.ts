// Use the same vocabulary for the attribute in a query and evidence in the
// audit. More specific tasks take precedence over generic question words.
export const attributes = [
  [
    "Pricing",
    /\b(pricing|prices?|fees?|costs?|how much)\b|价格|多少钱|费用|手续费/i,
  ],
  [
    "Comparison",
    /\b(best|compare|comparison|versus|vs|reviews?|alternatives?)\b|对比|比较|最佳|推荐|测评/i,
  ],
  ["Download", /\b(download|install)\b|下载|安装/i],
  ["Account access", /\b(log ?in|sign in)\b|登录|登陆/i],
  ["Purchase", /\b(buy|order|shop|purchase)\b|购买|下单/i],
  [
    "Instructions",
    /\b(how to|how do i|guide|tutorial|steps)\b|教程|指南|如何|怎么/i,
  ],
  [
    "Definition",
    /\b(what is|what are|definition|meaning|explained)\b|什么是|是什么|含义/i,
  ],
] as const;

export function queryAttribute(query: string) {
  return attributes.find(([, pattern]) =>
    pattern.test(query.normalize("NFKC")),
  );
}

export function subject(query: string) {
  const text = query.normalize("NFKC");
  const entity = text
    .replace(
      /^(?:how to |how do i |what (?:is|are) |best |compare |buy |download |如何|怎么|什么是|最佳|购买|下载)+/i,
      "",
    )
    .replace(
      /(?: (?:guide|tutorial|pricing|reviews?|download|login|sign in)|教程|指南|价格|对比|下载|登录|是什么)$/i,
      "",
    )
    .replace(/^(a|an|the) /i, "")
    .trim();
  return entity || text;
}
