// Shared by Scene3D.tsx (statically) and the lazily loaded engine.

/** The airframes are drawn this many times their real size so they read from the follow camera. */
export const UAV_SCALE = 8;
/** Target cylinder radius (m), the paper's headline target region. */
export const TARGET_R = 10;

export type Layer = "map" | "aerial" | "relief";
export type View = "chase" | "top" | "side";
