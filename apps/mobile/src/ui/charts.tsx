import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { colors, fonts } from "./theme.ts";
import type { Band, DialView } from "./today.ts";

const fill = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
} as const;

/** A ring filled clockwise from the top, `from` to `to` (0–1). */
export function Ring(props: {
  size: number;
  stroke: number;
  from: number;
  to: number;
  color: string;
}) {
  const { size, stroke } = props;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const length = Math.max(0, props.to - props.from) * c;
  return (
    <Svg width={size} height={size}>
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={colors.track}
        strokeWidth={stroke}
        fill="none"
      />
      {length > 0 ? (
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={props.color}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${length} ${c}`}
          strokeDashoffset={-props.from * c}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      ) : null}
    </Svg>
  );
}

/** Number with a small unit, in the condensed face. */
export function Big(props: { value: string; unit: string; size: number }) {
  return (
    <Text
      style={[
        styles.big,
        { fontSize: props.size, lineHeight: props.size * 1.1 },
      ]}
    >
      {props.value}
      {props.unit ? (
        <Text style={{ fontSize: props.size * 0.42, fontFamily: fonts.semi }}>
          {props.unit === "%" ? "%" : ` ${props.unit}`}
        </Text>
      ) : null}
    </Text>
  );
}

export function Dial(props: {
  view: DialView;
  color: string;
  size: number;
  stroke?: number;
  children?: ReactNode;
}) {
  const stroke = props.stroke ?? Math.round(props.size * 0.075);
  return (
    <View style={{ width: props.size, height: props.size }}>
      <Ring
        size={props.size}
        stroke={stroke}
        from={props.view.from}
        to={props.view.to}
        color={props.color}
      />
      <View style={[fill, styles.center]}>
        {props.children}
        <Big
          value={props.view.value}
          unit={props.view.unit}
          size={Math.round(
            props.size * (props.view.unit === "bpm" ? 0.28 : 0.32),
          )}
        />
      </View>
    </View>
  );
}

/** Full-screen slate gradient behind everything. */
export function Backdrop() {
  return (
    <View style={fill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.bgTop} />
            <Stop offset="0.55" stopColor={colors.bgBottom} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#bg)" />
      </Svg>
    </View>
  );
}

/** Card with a purple-to-teal border, for the day's summary. */
export function GlowCard(props: { children: ReactNode }) {
  return (
    <View style={styles.glow}>
      <View style={fill}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="glow" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.glowA} />
              <Stop offset="1" stopColor={colors.glowB} />
            </LinearGradient>
          </Defs>
          <Rect
            x="0"
            y="0"
            width="100%"
            height="100%"
            rx="14"
            fill="url(#glow)"
          />
        </Svg>
      </View>
      <View style={styles.glowInner}>{props.children}</View>
    </View>
  );
}

const BAND_COLOR: Record<Band, string> = {
  poor: colors.poor,
  sufficient: colors.sufficient,
  optimal: colors.optimal,
};

/** Three short segments, the one for `band` lit. */
export function BandBar({ band }: { band: Band }) {
  const order: Band[] = ["poor", "sufficient", "optimal"];
  return (
    <View style={styles.bandBar}>
      {order.map((b) => (
        <View
          key={b}
          style={[
            styles.bandSeg,
            { backgroundColor: b === band ? BAND_COLOR[b] : colors.track },
          ]}
        />
      ))}
    </View>
  );
}

export function bandColor(band: Band): string {
  return BAND_COLOR[band];
}

/**
 * Vertical bars, one per slot. Null slots are left empty, not drawn as 0,
 * so "not measured" and "zero" look different.
 */
export function Bars(props: {
  values: readonly (number | null)[];
  color: string;
  height?: number;
  /** Slot labels under the chart, e.g. ["00", "06", "12", "18"]. */
  ticks: readonly string[];
}) {
  const height = props.height ?? 80;
  const width = 300;
  const n = props.values.length;
  const max = Math.max(1, ...props.values.map((v) => v ?? 0));
  const slot = width / n;
  return (
    <View>
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
      >
        {[0.5, 1].map((f) => (
          <Line
            key={f}
            x1={0}
            y1={height - f * (height - 4) + 0.5}
            x2={width}
            y2={height - f * (height - 4) + 0.5}
            stroke={colors.track}
            strokeDasharray="2 4"
          />
        ))}
        <Line
          x1={0}
          y1={height - 0.5}
          x2={width}
          y2={height - 0.5}
          stroke={colors.track}
        />
        {props.values.map((v, i) => {
          if (v === null || v === 0) return null;
          const h = Math.max(2, (v / max) * (height - 4));
          return (
            <Rect
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots
              key={i}
              x={i * slot + slot * 0.18}
              y={height - h}
              width={slot * 0.64}
              height={h}
              rx={Math.min(2, slot * 0.3)}
              fill={props.color}
            />
          );
        })}
      </Svg>
      <View style={styles.ticks}>
        {props.ticks.map((t) => (
          <Text key={t} style={styles.tick}>
            {t}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** One horizontal bar split by share, e.g. sleep stages. */
export function Split(props: {
  parts: readonly { label: string; minutes: number; color: string }[];
}) {
  const total = props.parts.reduce((s, p) => s + p.minutes, 0) || 1;
  return (
    <View style={styles.split}>
      {props.parts.map((p) =>
        p.minutes > 0 ? (
          <View
            key={p.label}
            style={{ flex: p.minutes / total, backgroundColor: p.color }}
          />
        ) : null,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  big: { color: colors.text, fontFamily: fonts.bold },
  glow: { borderRadius: 14, padding: 1.5 },
  glowInner: {
    backgroundColor: colors.card,
    borderRadius: 12.5,
    padding: 16,
    gap: 8,
  },
  bandBar: { flexDirection: "row", gap: 3 },
  bandSeg: { width: 14, height: 4, borderRadius: 2 },
  ticks: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
  },
  tick: { color: colors.faint, fontSize: 11, fontFamily: fonts.semi },
  split: {
    flexDirection: "row",
    height: 12,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: colors.track,
    gap: 2,
  },
});
