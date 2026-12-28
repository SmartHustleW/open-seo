import { ALPHA2 } from "@/shared/search-countries";

const regionNames =
  typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;

/** "United States" for "usa"; the code in capitals when it isn't known. */
export function countryName(alpha3: string): string {
  const code = alpha3.toLowerCase();
  if (code === "zzz") return "Unknown region";
  const alpha2 = ALPHA2.get(code);
  if (!alpha2 || !regionNames) return code.toUpperCase();
  try {
    return regionNames.of(alpha2.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}
