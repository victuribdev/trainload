import type { DaySummary } from "@trainload/core";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { Days, SyncLog } from "./src/store/days.ts";
import { openDays } from "./src/store/open";
import { connectWatch } from "./src/watch/ble";
import { localDay, syncToday } from "./src/watch/sync.ts";

export default function App() {
  const store = useRef<Days | null>(null);
  const [day, setDay] = useState<DaySummary | null>(null);
  const [last, setLast] = useState<SyncLog | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const s = await openDays();
      await s.init();
      store.current = s;
      setDay(await s.get(localDay().date));
      setLast(await s.lastSync());
    })().catch((e: unknown) => setStatus(String(e)));
  }, []);

  const sync = useCallback(async () => {
    const s = store.current;
    if (!s || busy) return;
    setBusy(true);
    setStatus("Looking for the watch…");
    let watch: Awaited<ReturnType<typeof connectWatch>> | null = null;
    try {
      watch = await connectWatch();
      setStatus("Reading…");
      const today = localDay();
      const r = await syncToday(watch.link, today);
      const log: SyncLog = {
        at: new Date().toISOString(),
        date: today.date,
        batteryPercent: r.batteryPercent,
        missing: [...r.missing, ...r.unreadable],
      };
      setDay(await s.save(r.day, log));
      setLast(log);
      setStatus(
        [
          r.missing.length ? `No answer for: ${r.missing.join(", ")}` : "",
          r.unreadable.length
            ? `Could not read: ${r.unreadable.join(", ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      await watch?.disconnect().catch(() => {});
      setBusy(false);
    }
  }, [busy]);

  const hr = day?.heartRate;
  const sleep = day?.sleep;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Today</Text>
        <Text style={styles.muted}>
          {last
            ? `Synced ${new Date(last.at).toLocaleTimeString()}`
            : "Not synced yet"}
        </Text>

        <Card label="Steps" value={day?.steps ? fmt(day.steps.value) : "–"} />
        <Card
          label="Sleep"
          value={sleep ? hours(sleep.asleepMinutes) : "–"}
          detail={
            sleep
              ? `deep ${hours(sleep.stages.deep ?? 0)} · awake ${hours(sleep.stages.awake ?? 0)}`
              : undefined
          }
        />
        <Card
          label="Heart rate"
          value={hr ? `${hr.average}` : "–"}
          detail={hr ? `min ${hr.min} · max ${hr.max} bpm` : undefined}
        />
        <Card
          label="Battery"
          value={last?.batteryPercent != null ? `${last.batteryPercent}%` : "–"}
        />

        <Pressable
          onPress={sync}
          disabled={busy}
          style={({ pressed }) => [
            styles.button,
            (pressed || busy) && styles.buttonDown,
          ]}
        >
          <Text style={styles.buttonText}>{busy ? "Syncing…" : "Sync"}</Text>
        </Pressable>
        {status ? <Text style={styles.muted}>{status}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Card(props: {
  label: string;
  value: string;
  detail?: string | undefined;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.label}>{props.label}</Text>
      <Text style={styles.value}>{props.value}</Text>
      {props.detail ? <Text style={styles.muted}>{props.detail}</Text> : null}
    </View>
  );
}

const fmt = (n: number) => n.toLocaleString();
const hours = (min: number) =>
  `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0b0d10" },
  content: { padding: 16, gap: 12 },
  title: { color: "#f2f4f7", fontSize: 32, fontWeight: "700" },
  muted: { color: "#8a93a0", fontSize: 14 },
  card: { backgroundColor: "#161a20", borderRadius: 14, padding: 16, gap: 4 },
  label: { color: "#8a93a0", fontSize: 13, textTransform: "uppercase" },
  value: { color: "#f2f4f7", fontSize: 34, fontWeight: "600" },
  button: {
    backgroundColor: "#2f7cf6",
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 8,
  },
  buttonDown: { opacity: 0.6 },
  buttonText: { color: "#fff", fontSize: 17, fontWeight: "600" },
});
