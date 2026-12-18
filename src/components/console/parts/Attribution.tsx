// Map credits inside a view frame: 12 px muted text on a solid plate. The
// OpenStreetMap credit links to its copyright page, as the ODbL attribution guidelines ask; the
// plate itself ignores the pointer so it never blocks the view under it, only the link takes it.
import { FOCUS } from "../../../lib/gap/ui";

/** OpenStreetMap copyright and licence page (ODbL 1.0). */
export const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";

/**
 * `focusable = false`: the link stays clickable but leaves the tab order, where a second identical
 * credit link right after it (3-D view, then map) would be a repeated stop.
 */
export function Credit({ text, osm, focusable = true }: { text: string; osm: string; focusable?: boolean }) {
  if (text !== osm) return <>{text}</>;
  return (
    <a
      href={OSM_COPYRIGHT}
      tabIndex={focusable ? undefined : -1}
      className={
        // inline-block with 4 px of padding inside a 16 px line, and a transparent ::before that
        // widens the hit area to about 44 px tall without changing the look (DESIGN: 40 px targets).
        "pointer-events-auto relative -my-1 inline-block py-1 underline decoration-transparent underline-offset-2 hover:text-foreground hover:decoration-current " +
        "before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] " +
        FOCUS
      }
      rel="license noopener"
      target="_blank"
    >
      {text}
    </a>
  );
}
