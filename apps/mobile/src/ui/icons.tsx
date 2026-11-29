import Svg, { Circle, Path, Rect } from "react-native-svg";

// Small line icons drawn here, so the app needs no icon font.

type P = { color: string; size?: number };

const line = (color: string) => ({
  stroke: color,
  strokeWidth: 2,
  fill: "none",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
});

export function Chevron({ color, size = 12, left }: P & { left?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12">
      <Path d={left ? "M8 2 L4 6 L8 10" : "M4 2 L8 6 L4 10"} {...line(color)} />
    </Svg>
  );
}

export function Moon({ color, size = 18 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"
        {...line(color)}
      />
    </Svg>
  );
}

export function Heart({ color, size = 18 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"
        {...line(color)}
      />
    </Svg>
  );
}

export function Walk({ color, size = 18 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={13} cy={4.5} r={1.8} {...line(color)} />
      <Path
        d="M9 21l2.5-6.5L14 17v4M11.5 14.5l1-5.5-3.5 2v3M12.5 9l3 3h3"
        {...line(color)}
      />
    </Svg>
  );
}

export function Bolt({ color, size = 14 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" fill={color} />
    </Svg>
  );
}

export function Band({ color, size = 16 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={7} y={6} width={10} height={12} rx={3} {...line(color)} />
      <Path d="M9 6V2h6v4M9 18v4h6v-4" {...line(color)} />
    </Svg>
  );
}

export function Home({ color, size = 22 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 11 12 4l8 7v9h-5v-6H9v6H4Z" {...line(color)} />
    </Svg>
  );
}

export function Sync({ color, size = 24 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9"
        {...line(color)}
      />
      <Path d="M18.5 3v4.2h-4.2M5.5 21v-4.2h4.2" {...line(color)} />
    </Svg>
  );
}

export function Dumbbell({ color, size = 18 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" {...line(color)} />
    </Svg>
  );
}
