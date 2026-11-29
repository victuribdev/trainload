import { BarlowCondensed_600SemiBold } from "@expo-google-fonts/barlow-condensed/600SemiBold";
import { BarlowCondensed_700Bold } from "@expo-google-fonts/barlow-condensed/700Bold";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import type { Days, StoredDay, SyncLog } from "./src/store/days.ts";
import { changed, importText, rebuild, withSync } from "./src/store/history.ts";
import { openDays } from "./src/store/open";
import {
  Backdrop,
  BandBar,
  Bars,
  bandColor,
  Dial,
  GlowCard,
  Split,
} from "./src/ui/charts.tsx";
import { exportText } from "./src/ui/export.ts";
import {
  Band,
  Bolt,
  Chevron,
  Heart,
  Home,
  Moon,
  Sync,
  Walk,
} from "./src/ui/icons.tsx";
import { colors, fonts } from "./src/ui/theme.ts";
import { duration, type Row, todayView } from "./src/ui/today.ts";
import { connectWatch } from "./src/watch/ble";
import { localDay, syncToday } from "./src/watch/sync.ts";

type Screen = "today" | "sleep" | "activity";
type View_ = ReturnType<typeof todayView>;

export default function App() {
  const [fontsLoaded] = useFonts({
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
  });
  const store = useRef<Days | null>(null);
  const [days, setDays] = useState<StoredDay[]>([]);
  const [date, setDate] = useState(localDay().date);
  const [last, setLast] = useState<SyncLog | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState<Screen>("today");
  /** Start time of the workout on screen, over whatever screen is open. */
  const [workoutKey, setWorkoutKey] = useState<string | null>(null);
  /** Export text shown in a box when neither share nor copy works. */
  const [shown, setShown] = useState<string | null>(null);
  /** Text pasted to import, null when the import sheet is closed. */
  const [pasted, setPasted] = useState<string | null>(null);
  const { width } = useWindowDimensions();

  const reload = useCallback(async (s: Days) => {
    setDays(await s.recent(60));
    setLast(await s.lastSync());
  }, []);

  useEffect(() => {
    (async () => {
      const s = await openDays();
      await s.init();
      store.current = s;
      // Build the days again from the kept answers, so a better decoder
      // fixes old days too. The last sync's answers predate the raw list.
      const all = await s.recent(10_000);
      const log = await s.lastSync();
      const next = log?.raw
        ? withSync(all, {
            at: log.at,
            date: log.date,
            utcOffsetMinutes: localDay().utcOffsetMinutes,
            answers: log.raw,
          })
        : rebuild(all);
      const diff = changed(all, next);
      if (diff.length > 0) await s.put(diff);
      await reload(s);
    })().catch((e: unknown) => setStatus(String(e)));
  }, [reload]);

  // While the device picker is open, a tap starts over instead of being
  // ignored: if the browser never answers, the button would stay dead.
  const picking = useRef(false);
  const run = useRef(0);

  const sync = useCallback(async () => {
    const s = store.current;
    if (!s || (busy && !picking.current)) return;
    const me = ++run.current;
    setBusy(true);
    setStatus("Looking for the watch…");
    let watch: Awaited<ReturnType<typeof connectWatch>> | null = null;
    try {
      picking.current = true;
      watch = await connectWatch().finally(() => {
        if (run.current === me) picking.current = false;
      });
      if (run.current !== me) return; // a newer tap took over
      setStatus("Reading…");
      const today = localDay();
      const r = await syncToday(watch.link, today);
      const log: SyncLog = {
        at: new Date().toISOString(),
        date: today.date,
        batteryPercent: r.batteryPercent,
        heartRateNow: r.lastHeartRate,
        missing: [...r.missing, ...r.unreadable],
        raw: r.raw,
      };
      const all = await s.recent(10_000);
      const next = withSync(all, {
        at: log.at,
        date: today.date,
        utcOffsetMinutes: today.utcOffsetMinutes,
        answers: r.raw,
      });
      await s.put(changed(all, next), log);
      await reload(s);
      setDate(today.date);
      setStatus(
        [
          r.missing.length ? `No answer for: ${r.missing.join(", ")}` : "",
          r.unreadable.length
            ? `Could not read: ${r.unreadable.join(", ")}`
            : "",
          r.watchClockDate
            ? `The watch's clock says ${r.watchClockDate}. Sleep and workouts were not saved until its time is set.`
            : "",
        ]
          .filter(Boolean)
          .join("\n") || "Synced.",
      );
    } catch (e) {
      if (run.current === me) {
        setStatus(e instanceof Error ? e.message : String(e));
      }
    } finally {
      await watch?.disconnect().catch(() => {});
      if (run.current === me) setBusy(false);
    }
  }, [busy, reload]);

  const send = useCallback(async () => {
    const text = exportText(days, last);
    try {
      const r = await Share.share({ message: text });
      if (r.action !== Share.dismissedAction) setStatus("Data shared.");
      return;
    } catch {
      // No share sheet here: try the clipboard.
    }
    const clip = (
      navigator as { clipboard?: { writeText(t: string): Promise<void> } }
    ).clipboard;
    try {
      if (!clip) throw new Error("no clipboard");
      await clip.writeText(text);
      setStatus("Data copied. Paste it where you want to send it.");
    } catch {
      setShown(text);
    }
  }, [days, last]);

  const doImport = useCallback(async () => {
    const s = store.current;
    if (!s || pasted === null) return;
    try {
      const all = await s.recent(10_000);
      const r = importText(all, pasted, localDay().utcOffsetMinutes);
      await s.put(changed(all, r.days));
      await reload(s);
      setPasted(null);
      setStatus(`Imported ${r.syncs} sync${r.syncs === 1 ? "" : "s"}.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }, [pasted, reload]);

  // Today first, then every stored day, newest first.
  const today = localDay().date;
  const dates = [today, ...days.map((d) => d.date).filter((d) => d !== today)];
  const at = Math.max(0, dates.indexOf(date));
  const day = days.find((d) => d.date === date) ?? null;
  const v = todayView(day, days);
  const inner = Math.min(width, 480) - 32;
  const workout = v.workouts.find((w) => w.key === workoutKey) ?? null;

  if (!fontsLoaded) {
    return (
      <View style={styles.screen}>
        <Backdrop />
      </View>
    );
  }

  const pill = (
    <DatePill
      label={dayLabel(date, today)}
      older={
        at < dates.length - 1 ? () => setDate(dates[at + 1] ?? date) : null
      }
      newer={at > 0 ? () => setDate(dates[at - 1] ?? date) : null}
    />
  );

  return (
    <View style={styles.screen}>
      <Backdrop />
      <SafeAreaView style={styles.flex}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={styles.content}>
          {workout ? (
            <WorkoutScreen
              w={workout}
              pill={pill}
              back={() => setWorkoutKey(null)}
            />
          ) : screen === "today" ? (
            <TodayScreen
              v={v}
              inner={inner}
              pill={pill}
              last={last}
              date={date}
              open={setScreen}
              send={send}
              importData={() => setPasted("")}
              openWorkout={setWorkoutKey}
            />
          ) : (
            <Detail
              screen={screen}
              v={v}
              inner={inner}
              pill={pill}
              back={() => setScreen("today")}
              openWorkout={setWorkoutKey}
            />
          )}
        </ScrollView>
        {status ? (
          <Pressable style={styles.toast} onPress={() => setStatus("")}>
            <Text style={styles.toastText}>{status}</Text>
          </Pressable>
        ) : null}
        <TabBar
          screen={screen}
          open={(next) => {
            setWorkoutKey(null);
            setScreen(next);
          }}
          sync={sync}
          busy={busy}
        />
        {shown !== null ? (
          <View style={styles.sheet}>
            <Text style={styles.cardTitle}>
              SELECT ALL AND COPY, THEN PASTE IT WHERE YOU WANT
            </Text>
            <TextInput
              style={styles.sheetText}
              value={shown}
              multiline
              selectTextOnFocus
              showSoftInputOnFocus={false}
            />
            <Pressable onPress={() => setShown(null)} style={styles.sheetClose}>
              <Text style={styles.sendDataText}>CLOSE</Text>
            </Pressable>
          </View>
        ) : null}
        {pasted !== null ? (
          <View style={styles.sheet}>
            <Text style={styles.cardTitle}>PASTE THE TEXT FROM SEND DATA</Text>
            <TextInput
              style={styles.sheetText}
              value={pasted}
              onChangeText={setPasted}
              multiline
              autoCorrect={false}
              autoCapitalize="none"
              placeholder="Paste here"
              placeholderTextColor={colors.faint}
            />
            <View style={styles.sheetButtons}>
              <Pressable
                onPress={() => setPasted(null)}
                style={styles.sheetClose}
              >
                <Text style={styles.sendDataText}>CANCEL</Text>
              </Pressable>
              <Pressable onPress={doImport} style={styles.sheetClose}>
                <Text style={styles.sendDataText}>IMPORT</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

function TodayScreen(props: {
  v: View_;
  inner: number;
  pill: ReactNode;
  last: SyncLog | null;
  date: string;
  open: (s: Screen) => void;
  send: () => void;
  importData: () => void;
  openWorkout: (key: string) => void;
}) {
  const { v, last } = props;
  const size = Math.min(124, Math.floor((props.inner - 24) / 3));
  return (
    <>
      <View style={styles.topBar}>
        <Text style={styles.wordmark}>TRAINLOAD</Text>
        {props.pill}
        <View style={styles.battery}>
          <Bolt color={colors.text} size={12} />
          <Text style={styles.batteryText}>
            {last?.batteryPercent != null ? `${last.batteryPercent}%` : "–"}
          </Text>
          <Band color={colors.muted} size={15} />
        </View>
      </View>

      <View style={styles.dials}>
        <DialButton
          label="SLEEP"
          onPress={() => props.open("sleep")}
          dial={<Dial view={v.sleep} color={colors.sleep} size={size} />}
        />
        <DialButton
          label="STEPS"
          onPress={() => props.open("activity")}
          dial={<Dial view={v.steps} color={colors.steps} size={size} />}
        />
        <DialButton
          label="HEART RATE"
          onPress={() => props.open("activity")}
          dial={<Dial view={v.heart} color={colors.heart} size={size} />}
        />
      </View>

      <GlowCard>
        <Text style={styles.glowTitle}>Your day</Text>
        {v.insight.map((line) => (
          <Text key={line} style={styles.body}>
            {line}
          </Text>
        ))}
        <Text style={styles.note}>
          Goals are 8 h and 8,000 steps. No recovery or strain score: this watch
          sends one heart rate per half hour and no HRV.
        </Text>
      </GlowCard>

      <View style={styles.tiles}>
        <Pressable style={styles.tile} onPress={() => props.open("activity")}>
          <TileHead label="HEART RATE" />
          <Text style={[styles.tileValue, { color: colors.heart }]}>
            {v.heartRange ?? "–"}
          </Text>
          <Text style={styles.tileSub}>
            {last?.heartRateNow && last.date === props.date
              ? `BPM, LOW–HIGH · LAST ${last.heartRateNow}`
              : "BPM, LOW–HIGH"}
          </Text>
        </Pressable>
        <View style={styles.tile}>
          <TileHead label="BLOOD OXYGEN" chevron={false} />
          <Text style={[styles.tileValue, { color: colors.sleep }]}>
            {v.spo2 ?? "–"}
          </Text>
          <Text style={styles.tileSub}>SPO2, LAST READING</Text>
        </View>
      </View>
      <View style={[styles.tile, styles.watchTile]}>
        <View>
          <TileHead label="WATCH" chevron={false} />
          <Text style={styles.tileSub}>
            {last ? `SYNCED ${syncedAt(last.at)}` : "NOT SYNCED YET"}
            {v.distance ? `  ·  ${v.distance.toUpperCase()} TODAY` : ""}
          </Text>
          <View style={styles.dataLinks}>
            <Pressable onPress={props.send} hitSlop={8}>
              <Text style={styles.sendDataText}>SEND DATA ›</Text>
            </Pressable>
            <Pressable onPress={props.importData} hitSlop={8}>
              <Text style={styles.sendDataText}>IMPORT ›</Text>
            </Pressable>
          </View>
        </View>
        <Text style={styles.tileValue}>
          {last?.batteryPercent != null ? `${last.batteryPercent}%` : "–"}
        </Text>
      </View>

      <View style={styles.myDay}>
        <Text style={styles.h1}>My Day</Text>
      </View>

      <Activities v={v} open={props.openWorkout} />

      <Card title="HEART RATE" sub="Every half hour">
        {v.heartByHalfHour?.some((x) => x !== null) ? (
          <Bars
            values={v.heartByHalfHour}
            color={colors.heart}
            ticks={["00", "06", "12", "18", "24"]}
          />
        ) : (
          <Empty text="No readings yet. The watch saves one value per half hour when automatic heart rate is on." />
        )}
      </Card>

      <Card title="STEPS" sub="Every hour">
        {v.stepsByHour?.some((x) => x > 0) ? (
          <Bars
            values={v.stepsByHour}
            color={colors.steps}
            ticks={["00", "06", "12", "18", "24"]}
          />
        ) : (
          <Empty text="No steps yet." />
        )}
      </Card>
    </>
  );
}

function Detail(props: {
  screen: "sleep" | "activity";
  v: View_;
  inner: number;
  pill: ReactNode;
  back: () => void;
  openWorkout: (key: string) => void;
}) {
  const { v } = props;
  const sleep = props.screen === "sleep";
  const rows = sleep ? v.sleepRows : v.activityRows;
  const size = Math.min(230, props.inner * 0.62);
  const deltaDays = rows.find((r) => r.delta)?.delta?.days;
  return (
    <>
      <View style={styles.topBar}>
        <Pressable onPress={props.back} style={styles.back} hitSlop={12}>
          <Chevron color={colors.text} size={14} left />
          <Text style={styles.backText}>HOME</Text>
        </Pressable>
        {props.pill}
        <View style={styles.backSpacer} />
      </View>

      <View style={styles.hero}>
        <Dial
          view={sleep ? v.sleep : v.steps}
          color={sleep ? colors.sleep : colors.steps}
          size={size}
          stroke={Math.round(size * 0.075)}
        >
          <Text style={styles.heroKicker}>TRAINLOAD</Text>
        </Dial>
        <Text style={styles.heroLabel}>
          {sleep ? "HOURS VS. NEEDED" : "STEPS VS. GOAL"}
        </Text>
      </View>

      <View style={styles.rows}>
        {rows.length ? (
          rows.map((r) => <MetricRow key={r.label} row={r} />)
        ) : (
          <Empty
            text={
              sleep ? "No sleep recorded for last night." : "No activity yet."
            }
          />
        )}
        {rows.some((r) => r.band) ? (
          <View style={styles.legend}>
            {(["poor", "sufficient", "optimal"] as const).map((b) => (
              <Text key={b} style={styles.legendText}>
                <Text style={{ color: bandColor(b) }}>● </Text>
                {b[0]?.toUpperCase() + b.slice(1)}
              </Text>
            ))}
          </View>
        ) : null}
        {deltaDays ? (
          <Text style={styles.legendText}>
            ▲▼ vs. average of {deltaDays} earlier{" "}
            {deltaDays === 1 ? "day" : "days"}
          </Text>
        ) : null}
      </View>

      {sleep ? (
        <Card title="SLEEP STAGES" sub={v.sleepNight?.time ?? ""}>
          {v.sleepNight ? (
            <View style={styles.gap}>
              <Split
                parts={v.sleepNight.stages.map((s) => ({
                  ...s,
                  color: stageColor(s.label),
                }))}
              />
              <View style={styles.legend}>
                {v.sleepNight.stages.map((s) => (
                  <Text key={s.label} style={styles.legendText}>
                    <Text style={{ color: stageColor(s.label) }}>● </Text>
                    {s.label} {duration(s.minutes)}
                  </Text>
                ))}
              </View>
            </View>
          ) : (
            <Empty text="No sleep recorded for last night." />
          )}
        </Card>
      ) : (
        <>
          <Activities v={v} open={props.openWorkout} />
          <Card title="STEPS" sub="Every hour">
            {v.stepsByHour?.some((x) => x > 0) ? (
              <Bars
                values={v.stepsByHour}
                color={colors.steps}
                ticks={["00", "06", "12", "18", "24"]}
              />
            ) : (
              <Empty text="No steps yet." />
            )}
          </Card>
        </>
      )}

      <GlowCard>
        <Text style={styles.glowTitle}>{sleep ? "Last night" : "Today"}</Text>
        {v.insight
          .filter((l) => (sleep ? l.includes("slept") : !l.includes("slept")))
          .map((line) => (
            <Text key={line} style={styles.body}>
              {line}
            </Text>
          ))}
      </GlowCard>
    </>
  );
}

function Activities({ v, open }: { v: View_; open: (key: string) => void }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>ACTIVITIES</Text>
      {v.workouts.length ? (
        v.workouts.map((w) => (
          <Pressable
            key={w.key}
            style={styles.activity}
            onPress={() => open(w.key)}
          >
            <View style={styles.activityBadge}>
              <Text style={styles.activityBadgeText}>{w.duration}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.activityTitle}>{w.title.toUpperCase()}</Text>
              <Text style={styles.activitySub}>
                {w.time}
                {w.distance ? `  ·  ${w.distance}` : ""}
                {w.kcal ? `  ·  ${w.kcal}` : ""}
              </Text>
            </View>
            {w.heartRate ? (
              <Text style={styles.activityHr}>{w.heartRate.average} bpm</Text>
            ) : null}
            <Chevron color={colors.muted} size={12} />
          </Pressable>
        ))
      ) : (
        <Empty text="No workouts on the watch for this day." />
      )}
    </View>
  );
}

function WorkoutScreen(props: {
  w: View_["workouts"][number];
  pill: ReactNode;
  back: () => void;
}) {
  const { w } = props;
  const hr = w.heartRate;
  const rows: Row[] = [
    { label: "Time", value: w.time },
    ...(hr
      ? [
          { label: "Average heart rate", value: `${hr.average} bpm` },
          { label: "Highest / lowest", value: `${hr.max} / ${hr.min} bpm` },
        ]
      : []),
    ...(w.distance ? [{ label: "Distance", value: w.distance }] : []),
    ...(w.steps ? [{ label: "Steps", value: w.steps }] : []),
    ...(w.kcal ? [{ label: "Energy", value: w.kcal }] : []),
  ];
  return (
    <>
      <View style={styles.topBar}>
        <Pressable onPress={props.back} style={styles.back} hitSlop={12}>
          <Chevron color={colors.text} size={14} left />
          <Text style={styles.backText}>BACK</Text>
        </Pressable>
        {props.pill}
        <View style={styles.backSpacer} />
      </View>

      <View style={styles.hero}>
        <Text style={styles.heroLabel}>{w.title.toUpperCase()}</Text>
        <Text style={styles.workoutBig}>{w.duration}</Text>
        {hr ? (
          <Text style={[styles.heroLabel, { color: colors.heart }]}>
            {hr.average} BPM AVERAGE
          </Text>
        ) : null}
      </View>

      <Card title="HEART RATE" sub="Every minute">
        {hr ? (
          <Bars
            values={hr.perMinute}
            color={colors.heart}
            height={110}
            ticks={[w.start, w.end]}
          />
        ) : (
          <Empty text="The watch sent no heart rate for this workout." />
        )}
      </Card>

      <View style={styles.rows}>
        {rows.map((r) => (
          <MetricRow key={r.label} row={r} />
        ))}
      </View>
    </>
  );
}

function DialButton(props: {
  label: string;
  dial: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.dialButton} onPress={props.onPress}>
      {props.dial}
      <View style={styles.dialLabel}>
        <Text style={styles.dialLabelText}>{props.label}</Text>
        <Chevron color={colors.text} size={10} />
      </View>
    </Pressable>
  );
}

function DatePill(props: {
  label: string;
  older: (() => void) | null;
  newer: (() => void) | null;
}) {
  return (
    <View style={styles.datePill}>
      <Pressable
        onPress={props.older ?? undefined}
        disabled={!props.older}
        hitSlop={10}
      >
        <Chevron
          color={props.older ? colors.text : colors.faint}
          size={12}
          left
        />
      </Pressable>
      <Text style={styles.datePillText}>{props.label}</Text>
      <Pressable
        onPress={props.newer ?? undefined}
        disabled={!props.newer}
        hitSlop={10}
      >
        <Chevron color={props.newer ? colors.text : colors.faint} size={12} />
      </Pressable>
    </View>
  );
}

function MetricRow({ row }: { row: Row }) {
  const icon = rowIcon(row.label);
  return (
    <View style={styles.metric}>
      <View style={styles.metricIcon}>{icon}</View>
      <Text style={styles.metricLabel}>{row.label.toUpperCase()}</Text>
      <View style={styles.metricRight}>
        {row.band ? <BandBar band={row.band} /> : null}
        {row.delta ? (
          <Text style={styles.delta}>
            <Text style={{ color: colors.text }}>
              {row.delta.up ? "▲" : "▼"}
            </Text>{" "}
            {row.delta.text}
          </Text>
        ) : null}
        <Text style={styles.metricValue}>{row.value}</Text>
      </View>
    </View>
  );
}

function TabBar(props: {
  screen: Screen;
  open: (s: Screen) => void;
  sync: () => void;
  busy: boolean;
}) {
  const tab = (s: Screen, icon: (c: string) => ReactNode) => {
    const c = props.screen === s ? colors.text : colors.faint;
    return (
      <Pressable key={s} style={styles.tab} onPress={() => props.open(s)}>
        {icon(c)}
      </Pressable>
    );
  };
  return (
    <View style={styles.tabWrap} pointerEvents="box-none">
      <View style={styles.tabBar}>
        {tab("today", (c) => (
          <Home color={c} />
        ))}
        {tab("sleep", (c) => (
          <Moon color={c} size={22} />
        ))}
        {tab("activity", (c) => (
          <Walk color={c} size={22} />
        ))}
      </View>
      <Pressable
        onPress={props.sync}
        accessibilityLabel="Sync watch"
        style={({ pressed }) => [
          styles.syncButton,
          (pressed || props.busy) && styles.down,
        ]}
      >
        <Sync color={colors.bgBottom} />
      </Pressable>
    </View>
  );
}

function Card(props: { title: string; sub?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{props.title}</Text>
        {props.sub ? <Text style={styles.cardSub}>{props.sub}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

function TileHead(props: { label: string; chevron?: boolean }) {
  return (
    <View style={styles.dialLabel}>
      <Text style={styles.cardTitle}>{props.label}</Text>
      {props.chevron === false ? null : (
        <Chevron color={colors.text} size={10} />
      )}
    </View>
  );
}

function Empty(props: { text: string }) {
  return <Text style={styles.empty}>{props.text}</Text>;
}

function rowIcon(label: string): ReactNode {
  const c = colors.muted;
  if (/sleep|asleep|bed|awake|needed/i.test(label)) return <Moon color={c} />;
  if (/heart|lowest/i.test(label)) return <Heart color={c} />;
  if (/energy/i.test(label)) return <Bolt color={c} size={16} />;
  return <Walk color={c} />;
}

function dayLabel(date: string, today: string): string {
  if (date === today) return "TODAY";
  const d = new Date(`${date}T12:00:00`);
  const weekday = d
    .toLocaleDateString(undefined, { weekday: "short" })
    .replace(".", "");
  return `${weekday} ${d.getDate()}`.toUpperCase();
}

function syncedAt(iso: string): string {
  return new Date(iso)
    .toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    .toUpperCase();
}

function stageColor(label: string): string {
  if (label === "Deep") return colors.deep;
  if (label === "Light") return colors.light;
  return colors.awake;
}

const label = {
  color: colors.text,
  fontFamily: fonts.semi,
  letterSpacing: 1.2,
} as const;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bgBottom },
  flex: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 120,
    gap: 14,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 40,
  },
  wordmark: {
    ...label,
    fontFamily: fonts.bold,
    fontSize: 14,
    letterSpacing: 2.5,
    width: 92,
  },
  datePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  datePillText: { ...label, fontSize: 15, minWidth: 54, textAlign: "center" },
  battery: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    width: 92,
  },
  batteryText: { ...label, fontSize: 15 },
  dials: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  dialButton: { alignItems: "center", gap: 10, flex: 1 },
  dialLabel: { flexDirection: "row", alignItems: "center", gap: 4 },
  dialLabelText: { ...label, fontSize: 14 },
  glowTitle: {
    ...label,
    fontFamily: fonts.bold,
    fontSize: 20,
    letterSpacing: 0.3,
  },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  note: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  tiles: { flexDirection: "row", gap: 10 },
  tile: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  tileValue: { color: colors.text, fontFamily: fonts.bold, fontSize: 30 },
  tileSub: {
    color: colors.muted,
    fontFamily: fonts.semi,
    fontSize: 12,
    letterSpacing: 1,
  },
  myDay: { marginTop: 8 },
  h1: { color: colors.text, fontFamily: fonts.bold, fontSize: 28 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  cardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  cardTitle: { ...label, fontSize: 14 },
  cardSub: { color: colors.muted, fontSize: 12 },
  activity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.cardHi,
    borderRadius: 10,
    padding: 8,
  },
  activityBadge: {
    backgroundColor: colors.workout,
    borderRadius: 8,
    width: 54,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  activityBadgeText: {
    color: colors.bgBottom,
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  activityTitle: { ...label, fontSize: 16 },
  activitySub: { color: colors.muted, fontSize: 13 },
  gap: { gap: 12 },
  legend: { flexDirection: "row", gap: 16, flexWrap: "wrap" },
  legendText: { color: colors.muted, fontSize: 12 },
  empty: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  dataLinks: { flexDirection: "row", gap: 20, marginTop: 8 },
  sheetButtons: { flexDirection: "row", justifyContent: "space-around" },
  watchTile: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  activityHr: { color: colors.heart, fontFamily: fonts.bold, fontSize: 16 },
  workoutBig: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 72,
    lineHeight: 78,
  },
  sheet: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bgBottom,
    padding: 16,
    gap: 12,
  },
  sheetText: {
    flex: 1,
    color: colors.text,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 12,
    fontSize: 12,
    fontFamily: "monospace",
  },
  sheetClose: { alignSelf: "center", padding: 12 },
  sendDataText: { ...label, color: colors.link, fontSize: 13 },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 92,
    maxWidth: 448,
    alignSelf: "center",
    backgroundColor: colors.cardHi,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.15)",
  },
  toastText: { color: colors.text, fontSize: 14, lineHeight: 19 },
  back: { flexDirection: "row", alignItems: "center", gap: 4, width: 92 },
  backText: { ...label, fontSize: 14 },
  backSpacer: { width: 92 },
  hero: { alignItems: "center", gap: 12, marginVertical: 12 },
  heroKicker: {
    ...label,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 2.5,
    color: colors.muted,
  },
  heroLabel: { ...label, fontSize: 16, letterSpacing: 1.8 },
  rows: { gap: 4 },
  metric: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  metricIcon: { width: 22, alignItems: "center" },
  metricLabel: { ...label, fontSize: 14, flex: 1 },
  metricRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  metricValue: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 20,
    minWidth: 56,
    textAlign: "right",
  },
  delta: { color: colors.muted, fontFamily: fonts.semi, fontSize: 13 },
  tabWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 20,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "rgba(30,38,46,0.96)",
    borderRadius: 999,
    paddingHorizontal: 10,
    height: 58,
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.12)",
  },
  tab: {
    width: 56,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
  },
  syncButton: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.text,
    alignItems: "center",
    justifyContent: "center",
  },
  down: { opacity: 0.5 },
});
