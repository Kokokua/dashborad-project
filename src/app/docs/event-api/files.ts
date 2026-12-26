import { readFile } from "node:fs/promises";
import path from "node:path";

/** The docs a game team needs (P-29); only these files can be shown or downloaded. */
export const DOC_FILES = {
  spec: "event-api-spec.md",
  standard: "game-integration-standard.md",
  "spot-the-scam": "spot-the-scam.json",
  template: "framework-template.json",
} as const;
export type DocKey = keyof typeof DOC_FILES;

const byName = new Map<string, string>(Object.entries(DOC_FILES).map(([k, f]) => [f, k]));
/** relative links inside the docs point at sibling files: turn known ones into download links */
export const docLink = (href: string) => {
  const key = byName.get(href.replace(/^\.\//, ""));
  return key ? `/docs/event-api/download?file=${key}` : /^https?:\/\//.test(href) ? href : null;
};

/** The demo ingest keys from the seed are working keys, so only admin sees them. */
export async function readDoc(key: DocKey, isAdmin: boolean) {
  const text = await readFile(path.join(process.cwd(), "docs", DOC_FILES[key]), "utf8");
  return isAdmin ? text : text.replace(/demo-[\w-]+-key-\d+/gi, "<ขอจาก DITC>");
}
