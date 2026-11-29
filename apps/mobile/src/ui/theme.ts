// Dark slate, one color per kind of data, used the same way on every screen.
export const colors = {
  bgTop: "#2b3642",
  bgBottom: "#0c1014",
  card: "#1a2229",
  cardHi: "#232d36",
  track: "rgba(255,255,255,0.10)",
  text: "#ffffff",
  muted: "#97a3ae",
  faint: "#5f6b76",
  sleep: "#7ba1c2",
  steps: "#2ee06c",
  heart: "#0093e7",
  workout: "#f5b544",
  poor: "#ff8a3d",
  sufficient: "#8d99a6",
  optimal: "#2ee06c",
  deep: "#4f74a8",
  light: "#a9c2db",
  awake: "#f2b66d",
  glowA: "#7b61ff",
  glowB: "#2bd4c5",
  link: "#8fa0ff",
} as const;

/** Bold condensed numbers and labels; body text stays on the system font. */
export const fonts = {
  bold: "BarlowCondensed_700Bold",
  semi: "BarlowCondensed_600SemiBold",
} as const;
