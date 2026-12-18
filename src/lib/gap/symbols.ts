// Outline symbols shared by HTML, SVG figures and the explainer's canvas.
export const symbols = {
  observe: "M2 12Q12 -3 22 12Q12 27 2 12ZM15.5 12a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0",
  target: "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0M13 12a1 1 0 1 1-2 0a1 1 0 1 1 2 0",
  reward: "M6.5 3h11v6a5.5 5.5 0 0 1-11 0ZM6.5 5H2v2q0 5 5 5M17.5 5H22v2q0 5-5 5M12 15v5M7 21h10",
  actor: "M7 6a2 2 0 1 1-4 0a2 2 0 1 1 4 0M7 18a2 2 0 1 1-4 0a2 2 0 1 1 4 0M14 12a2 2 0 1 1-4 0a2 2 0 1 1 4 0M21 6a2 2 0 1 1-4 0a2 2 0 1 1 4 0M21 18a2 2 0 1 1-4 0a2 2 0 1 1 4 0M6.5 7.5l4 3m3 0 4-3m-11 9 4-3m3 0 4 3",
  critic: "M3 3v17h18M6 14l4-5 4 3 6-8M16 4h4v4",
  learn: "M3 5h9m4 0h5M3 12h3m4 0h11M3 19h11m4 0h3M16 5a2 2 0 1 1-4 0a2 2 0 1 1 4 0M10 12a2 2 0 1 1-4 0a2 2 0 1 1 4 0M18 19a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
  sim: "M2 4h20v13H2zM8 21h8m-4-4v4M6 12l4-4 3 3 2-2 3 3",
  drone: "M9 9L7 7m8 2 2-2m-8 8-2 2m8-2 2 2M9 9h6v6H9z"+[5,19].flatMap(x=>[5,19].map(y=>"M"+(x+3)+" "+y+"a3 3 0 1 1-6 0a3 3 0 1 1 6 0")).join(""),
  antenna: "M6 5a9 9 0 0 0 0 12M18 5a9 9 0 0 1 0 12M9 8a4 4 0 0 0 0 6M15 8a4 4 0 0 1 0 6M13 11a1 1 0 1 1-2 0a1 1 0 1 1 2 0M12 13v8m-4 0h8",
  signal: "M2 12h5l3-9 4 18 3-9h5",
  clock: "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M12 6v6l4 2",
  bolt: "M14 2 4 14h7l-1 8L20 10h-7z",
  chip: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  shield: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8.5 12l2.5 2.5 5-5",
  search: "M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6M6 10h2l1-3 2 6 1-3h2",
  transfer: "M3 7h18l-5-5m5 15H3l5 5",
  gps: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0M15 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
  layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  attacker: "M3 20l1.6-6.5L3 10C5 4 9 1.5 12 1.5S19 4 21 10l-1.6 3.5L21 20l-6.5-1.8L12 22l-2.5-3.8ZM5 10Q12 3 19 10l-2 5-5 3-5-3ZM8 11l2 1m6-1-2 1",
  user: "M16 7a4 4 0 1 1-8 0a4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0z",
} as const;
export type SymbolName = keyof typeof symbols;
