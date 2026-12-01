import { z } from "zod";

export const PROJECT_CATEGORIES = [
  "Full Stack",
  "Frontend",
  "API & Backend",
  "Mobile",
  "UI/UX",
] as const;

/**
 * Validates that a URL parses cleanly and uses strictly http: or https:.
 */
export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function requiredHttpUrlSchema(invalidMsg: string) {
  return z
    .string()
    .trim()
    .url(invalidMsg)
    .refine(isSafeHttpUrl, "Must begin with http:// or https://");
}

export function optionalHttpUrlSchema(invalidMsg: string) {
  return z
    .string()
    .trim()
    .refine(
      (val) => val === "" || (z.string().url().safeParse(val).success && isSafeHttpUrl(val)),
      invalidMsg
    )
    .optional();
}
