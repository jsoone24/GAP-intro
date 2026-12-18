// The flight clock already includes the user's playback speed. Sample and
// animate from the same whole-second boundary, including after a seek.
export const heldTime = 45.3;
export function resultFrame(f) {
  const held = f >= heldTime;
  const ticks = Math.max(0, Math.min(f, heldTime) + 10);
  const second = Math.floor(ticks);
  return {
    active: !held,
    stateIndex: held ? Math.round(ticks * 10) : second * 10,
    detailIndex: Math.floor(ticks * 10 + 1e-8),
    progress: held ? 1 : ticks - second,
  };
}
