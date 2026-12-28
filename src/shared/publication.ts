import { z } from "zod";
import { safeHttpUrl } from "./safe-url";

export function publicationDay() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Los_Angeles",
  }).format(new Date());
}

export function belongsToProperty(page: string, property: string) {
  if (!safeHttpUrl(page) || page.includes("#")) return false;
  const url = new URL(page);
  if (property.startsWith("sc-domain:")) {
    const domain = property.slice("sc-domain:".length).toLowerCase();
    return (
      !!domain &&
      (url.hostname === domain || url.hostname.endsWith("." + domain))
    );
  }
  if (!safeHttpUrl(property)) return false;
  const prefix = new URL(property);
  return url.origin === prefix.origin && url.href.startsWith(prefix.href);
}

export const publicationSchema = z.object({
  page: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((value) => !!safeHttpUrl(value) && !value.includes("#")),
  date: z.iso
    .date()
    .refine((value) => value >= "2000-01-01" && value <= publicationDay()),
});

export const publicationImpactSchema = publicationSchema
  .extend({
    projectId: z.string().min(1),
    property: z.string().min(1).max(4096),
  })
  .refine((input) => belongsToProperty(input.page, input.property));
