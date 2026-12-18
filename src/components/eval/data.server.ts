// Build-time reads of the page data under public/data/ for the evaluation figures. Imported only
// from .astro frontmatter (server side), never from client code: the figures that use it are
// rendered to static HTML / SVG, so the reader downloads markup, not the JSON.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Parse public/<rel> (e.g. "data/corpus/rq4-ci-detector.json"). Astro runs from the project root. */
export function readPublicJson<T>(rel: string): T {
  return JSON.parse(
    readFileSync(join(process.cwd(), "public", rel), "utf8"),
  ) as T;
}

/** Round for compact SVG path strings: 1 decimal by default, no trailing ".0". */
export function r(v: number, d = 1): string {
  const s = v.toFixed(d);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}
