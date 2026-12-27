import { z } from "zod";
import { articleLimit, paragraphs, reviewArticle } from "./articleReview";

const name = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s) && s !== "prototype");
export const mappingSchema = z
  .object({ collection: name, title: name, body: name })
  .strict()
  .refine((m) => m.title !== m.body);
export const defaultMapping = {
  collection: "posts",
  title: "title",
  body: "content",
};
const plain = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^<>\p{Cc}]+$/u);
export const draftFields = z
  .object({
    text: z.string().min(1).max(articleLimit),
    slug: z
      .string()
      .trim()
      .max(150)
      .regex(/^[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*$/u),
    title: plain.max(200),
    description: plain.max(500),
  })
  .strict();
type Fields = z.infer<typeof draftFields>;
type Mapping = z.infer<typeof mappingSchema>;
export const sendDraftSchema = draftFields
  .extend({
    projectId: z.string().min(1),
    reviewed: z.literal(true),
    provider: z.enum(["emdash", "wordpress"]),
    site: z.string().max(1024),
    mapping: mappingSchema,
  })
  .strict();
export type SendDraft = z.infer<typeof sendDraftSchema>;

export function publicationContent(fields: Fields) {
  const { text, slug, title, description } = fields;
  if (!reviewArticle(text, [], "").ready) return null;
  const [headline, ...rows] = paragraphs(text).filter((row) => row.clean);
  if (!headline || headline.clean.length > 200 || headline.urls.length)
    return null;
  return { slug, headline: headline.clean, seo: { title, description }, rows };
}
type Content = NonNullable<ReturnType<typeof publicationContent>>;

export function emdashDraft(content: Content, mapping: Mapping) {
  const blocks = content.rows.map(({ heading, clean, urls }, i) => {
    const markDefs = urls.map((href, n) => ({
      _type: "link",
      _key: "l" + i + "x" + n,
      href,
    }));
    return {
      _type: "block",
      _key: "b" + i,
      style: heading === "##" ? "h2" : heading === "###" ? "h3" : "normal",
      markDefs,
      children: [
        { _type: "span", _key: "s" + i, text: clean, marks: [] },
        ...markDefs.map((link) => ({
          _type: "span",
          _key: "s" + link._key,
          text: " " + new URL(link.href).hostname,
          marks: [link._key],
        })),
      ],
    };
  });
  return {
    status: "draft" as const,
    slug: content.slug,
    data: { [mapping.title]: content.headline, [mapping.body]: blocks },
    seo: content.seo,
  };
}

export function deliveryFile(
  content: Content,
  mapping: Mapping,
  language: "en" | "zh",
  links: { anchor: string; target: string | null }[],
) {
  return {
    collection: mapping.collection,
    draft: emdashDraft(content, mapping),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: content.headline,
      description: content.seo.description,
      inLanguage: language,
    },
    suggestedLinks: links,
  };
}
