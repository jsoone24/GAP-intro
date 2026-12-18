// Installed only by the standalone movie entry point, in its own iframe.
// The page console and the movie share one renderer without patching source at build time.
import type { SharedClock } from "../../../lib/flight/clock";
import type { SceneEngine } from "./engine";

interface Presentation {
  readonly trailColor?: string;
  onClock(clock: SharedClock): void;
  onWorld(engine: SceneEngine): void;
  beforeRender(engine: SceneEngine): void;
}
export let presentation: Presentation | undefined;
export function installPresentation(hooks: Presentation) {
  presentation = hooks;
}
