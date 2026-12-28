import type { PageAnalysis } from "./types";
import { MAX_HTML_BYTES } from "./html-response";
import { safeHttpUrl } from "@/shared/safe-url";
import { sha256Hex } from "./ids";
import { normalizeUrl } from "./url-utils";

type Item = { kind: string; label: string; target: string | null };
export type AuditDocument = {
  body: string;
  fingerprint: string;
  truncated: boolean;
  partialLinks: boolean;
  partialSchema: boolean;
  items: Item[];
};

const excluded = new Set([
  "script",
  "style",
  "title",
  "svg",
  "noscript",
  "template",
  "form",
  "textarea",
  "select",
  "iframe",
  "canvas",
]);
const chrome = new Set(["nav", "footer", "aside"]);
const limit = 12000;
const clean = (s: string) =>
  s
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim()
    .replace(/\p{Cs}/gu, "�");

function addTypes(child: unknown, types: Set<string>) {
  for (const item of Array.isArray(child) ? child : [child]) {
    if (typeof item !== "string") continue;
    const name = item.replace(/^https?:\/\/schema\.org\//i, "");
    if (/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name)) {
      if (types.size >= 16 && !types.has(name)) return false;
      types.add(name);
    }
  }
  return true;
}

// Only keep Schema.org type names. Never persist whole scripts, free-form
// properties, authors or external contexts. Bound traversal of untrusted graphs.
function schemaNames(raw: string, types: Set<string>) {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return false;
  }
  const pending: unknown[] = [value];
  let budget = 2048;
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    for (const [key, child] of Object.entries(node) as [string, unknown][]) {
      if (--budget < 0) return false;
      if (key === "@type") {
        if (!addTypes(child, types)) return false;
      } else if (child && typeof child === "object") pending.push(child);
    }
  }
  return true;
}

export function documentCollector(pageUrl: string) {
  let linkChars = 0;
  const origin = new URL(pageUrl).origin;
  const headings: Item[] = [];
  const links = new Map<string, string>();
  const types = new Set<string>();
  const segments: string[] = [];
  let size = 0;
  let truncated = false;
  let partialLinks = false;
  let partialSchema = false;
  let base: string | null = null;
  let depth = 0;
  let ignored = 0;
  let navigation = 0;
  let heading = "";
  let line = "";
  let anchor: { url: string; text: string } | null = null;
  let script: string | null = null;
  let scriptBudget = 32000;
  let blocked = false;

  function flush() {
    const text = clean(line);
    line = "";
    if (!text) return;
    if (heading) {
      if (headings.length < 32)
        headings.push({
          kind: heading,
          label: text.slice(0, 240).replace(/\p{Cs}/gu, "�"),
          target: null,
        });
      else truncated = true;
    }
    if (size >= limit || segments.length >= 600) {
      truncated = true;
      return;
    }
    const part = text.slice(0, limit - size).replace(/\p{Cs}/gu, "�");
    if (part.length < text.length) truncated = true;
    segments.push(part);
    size += part.length + 1;
  }
  function open(name: string, attrs: Record<string, string>, block: boolean) {
    depth++;
    if (ignored) return;
    if (name === "base" && attrs.href && base === null)
      base = normalizeUrl(attrs.href, pageUrl);
    if (
      name === "meta" &&
      /^(robots|googlebot)$/i.test(attrs.name ?? "") &&
      /\b(noindex|nosnippet|none|noarchive)\b|max-snippet:\s*0/i.test(
        attrs.content ?? "",
      )
    )
      blocked = true;
    if (
      name === "script" &&
      attrs.type?.split(";")[0].trim().toLowerCase() === "application/ld+json"
    ) {
      script = "";
      return;
    }
    if (name === "head") return;
    if (
      excluded.has(name) ||
      "hidden" in attrs ||
      "data-nosnippet" in attrs ||
      attrs["aria-hidden"] === "true" ||
      /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs.style ?? "")
    ) {
      ignored = depth;
      return;
    }
    if (block) flush();
    if (!navigation && chrome.has(name)) navigation = depth;
    if (!navigation && /^h[1-6]$/.test(name)) heading = name.toUpperCase();
    if (name === "a" && attrs.href) {
      const url = normalizeUrl(attrs.href, base ?? pageUrl);
      if (
        url &&
        safeHttpUrl(url) &&
        new URL(url).origin === origin &&
        !new URL(url).search &&
        url !== pageUrl
      ) {
        if (
          links.size >= 64 ||
          url.length > 1024 ||
          linkChars + url.length > 8192
        )
          partialLinks = true;
        else anchor = { url, text: "" };
      }
    }
  }
  function append(value: string) {
    if (ignored) return;
    if (script !== null) {
      scriptBudget -= value.length;
      if (scriptBudget < 0) partialSchema = true;
      else script += value;
      return;
    }
    if (anchor && anchor.text.length < 200)
      anchor.text += value.slice(0, 200 - anchor.text.length);
    if (navigation) return;
    const remaining = Math.max(0, limit - size - line.length);
    if (value.length > remaining) truncated = true;
    line += value.slice(0, remaining);
  }
  function close(name: string, block: boolean) {
    const at = depth--;
    if (ignored) {
      if (at === ignored) ignored = 0;
      return;
    }
    if (name === "script" && script !== null) {
      if (scriptBudget >= 0 && !schemaNames(script, types))
        partialSchema = true;
      script = null;
    }
    if (block) flush();
    if (name === "a" && anchor) {
      if (!links.has(anchor.url)) linkChars += anchor.url.length;
      if (!links.get(anchor.url)) links.set(anchor.url, clean(anchor.text));
      anchor = null;
    }
    if (name.toUpperCase() === heading) heading = "";
    if (navigation === at) navigation = 0;
  }
  async function finish(
    incomplete: boolean,
  ): Promise<AuditDocument | undefined> {
    flush();
    if (blocked) return;
    const body = segments.join("\n");
    const items: Item[] = [
      ...headings,
      ...Array.from(links, ([target, label]) => ({
        kind: "link",
        target,
        label,
      })),
      ...Array.from(types, (label) => ({
        kind: "schema",
        label,
        target: null,
      })),
    ];
    if (!body && !items.length) return;
    const data = {
      body,
      items,
      truncated: truncated || incomplete,
      partialLinks: partialLinks || incomplete,
      partialSchema: partialSchema || incomplete,
    };
    return { ...data, fingerprint: await sha256Hex(JSON.stringify(data)) };
  }
  return { open, text: append, close, finish };
}

export function collectForAudit(
  url: string,
  statusCode: number,
  xRobotsTag: string | null,
  headers: Headers,
) {
  return statusCode === 200 &&
    !new URL(url).search &&
    !/\b(noindex|nosnippet|none|noarchive)\b|max-snippet:\s*0/i.test(
      xRobotsTag ?? "",
    ) &&
    !/\b(private|no-store)\b/i.test(headers.get("cache-control") ?? "")
    ? documentCollector(url)
    : undefined;
}

export function auditSample(
  collector: ReturnType<typeof documentCollector> | undefined,
  analysis: PageAnalysis,
  headerCanonicalUrl: string | null,
  body: string,
) {
  const { url, canonical } = analysis;
  if (
    !collector ||
    analysis.javascriptShell ||
    new URL(url).username ||
    new URL(url).password ||
    (headerCanonicalUrl && headerCanonicalUrl !== url) ||
    (canonical &&
      normalizeUrl(canonical, url, { keepTrackingParams: true }) !== url)
  )
    return;
  const almostFull = MAX_HTML_BYTES - 4;
  return collector.finish(
    body.length * 3 >= almostFull &&
      new TextEncoder().encode(body).length >= almostFull,
  );
}
