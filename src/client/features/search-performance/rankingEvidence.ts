import { safeHostname } from "@/shared/safe-url";
import type { SerpResultItem } from "@/types/keywords";

export function organicSnapshot(
  results: Pick<
    SerpResultItem,
    "url" | "title" | "rank" | "referringDomains"
  >[],
) {
  // A cached 100-result response can satisfy a depth-10 request.
  const items = results.slice(0, 10).flatMap((item) => {
    const host = safeHostname(item.url);
    return host ? [{ ...item, host }] : [];
  });
  const counts = new Map<string, number>();
  for (const item of items)
    counts.set(item.host, (counts.get(item.host) ?? 0) + 1);
  return {
    items,
    hosts: counts.size,
    mostSlots: Math.max(0, ...counts.values()),
  };
}

// Parse text without creating browser elements or letting the HTML load assets.
export async function readOutline(html: string) {
  const { Parser } = await import("htmlparser2");
  const headings: { level: string; text: string }[] = [];
  let active = "";
  let text = "";
  let skip = 0;
  const ignored = new Set([
    "script",
    "style",
    "template",
    "noscript",
    "nav",
    "footer",
    "aside",
    "svg",
  ]);
  const parser = new Parser({
    onopentag(name) {
      if (ignored.has(name)) skip++;
      if (!skip && /^(title|h[123])$/.test(name)) {
        active = name;
        text = "";
      }
    },
    ontext(value) {
      if (!skip && active && text.length < 500) text += value.slice(0, 500);
    },
    onclosetag(name) {
      if (!skip && name === active) {
        const clean = text.replace(/\s+/g, " ").trim();
        if (clean && headings.length < 60)
          headings.push({
            level: name.toUpperCase(),
            text: clean.slice(0, 220),
          });
        active = "";
      }
      if (ignored.has(name)) skip--;
    },
  });
  parser.end(html);
  return headings;
}
