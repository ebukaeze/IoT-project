import { useMemo, useState } from "react";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
  type ChartOptions,
} from "chart.js";
import { Line, Bar } from "react-chartjs-2";
import "../TemperatureDashboard.css";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
);
ChartJS.defaults.font.family = "'Schibsted Grotesk', system-ui, sans-serif";
ChartJS.defaults.color = "#5B6E78";

/* ---------- types ---------- */
export interface Reading {
  reading_id: number | string;
  sensor_id: number | string;
  temperature_c: number | string; // SQL Server decimals often arrive as strings
  observed_at_utc: string;
}

interface Row {
  id: string;
  sensor: string;
  t: number;
  ts: number;
}

interface SensorStats {
  sensor: string;
  n: number;
  mean: number;
  min: number;
  max: number;
  std: number;
  last: number;
  lastTs: number;
  spark: number[];
}

interface Props {
  readings: Reading[];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
}

/* ---------- constants & helpers ---------- */
const SENSOR_COLORS = [
  "#1F6F8B",
  "#E4572E",
  "#5E8C31",
  "#8E5BD1",
  "#C98A00",
  "#0E9F8E",
  "#C2185B",
  "#4A5A6A",
];

const RANGES = [
  { label: "1h", ms: 3_600_000 },
  { label: "6h", ms: 6 * 3_600_000 },
  { label: "24h", ms: 24 * 3_600_000 },
  { label: "7d", ms: 7 * 24 * 3_600_000 },
  { label: "All", ms: Infinity },
] as const;

const NICE_BUCKETS = [
  60e3,
  5 * 60e3,
  15 * 60e3,
  30 * 60e3,
  3_600e3,
  3 * 3_600e3,
  6 * 3_600e3,
  24 * 3_600e3,
];

const THERMAL = ["#2B6CB0", "#3FB8AF", "#F2C14E", "#E4572E"];
const GRADIENT = `linear-gradient(90deg, ${THERMAL.join(", ")})`;

/** SQL Server often returns UTC datetimes without a "Z"; treat them as UTC. */
function parseUtc(s: string): number {
  const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  return new Date(hasTz ? s : s.replace(" ", "T") + "Z").getTime();
}

function lerpHex(a: string, b: string, f: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * f)).join(",")})`;
}

function thermalColor(f: number): string {
  const x = Math.min(Math.max(f, 0), 1) * (THERMAL.length - 1);
  const i = Math.min(Math.floor(x), THERMAL.length - 2);
  return lerpHex(THERMAL[i], THERMAL[i + 1], x - i);
}

const fmt = (n: number, d = 1) => n.toFixed(d);

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/* ---------- component ---------- */
export default function TemperatureDashboard({
  readings,
  loading,
  error,
  onRefresh,
}: Props) {
  const [rangeLabel, setRangeLabel] =
    useState<(typeof RANGES)[number]["label"]>("24h");
  const [hidden, setHidden] = useState<string[]>([]);
  const [utc, setUtc] = useState(false);

  /* normalise */
  const rows = useMemo<Row[]>(
    () =>
      readings
        .map((r) => ({
          id: String(r.reading_id),
          sensor: String(r.sensor_id),
          t: Number(r.temperature_c),
          ts: parseUtc(r.observed_at_utc),
        }))
        .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.ts))
        .sort((a, b) => a.ts - b.ts),
    [readings],
  );

  const sensors = useMemo(
    () => [...new Set(rows.map((r) => r.sensor))].sort(),
    [rows],
  );
  const colorOf = (s: string) =>
    SENSOR_COLORS[sensors.indexOf(s) % SENSOR_COLORS.length];

  /* filter (anchored to the newest reading so replayed / simulated data still shows) */
  const end = rows.length ? rows[rows.length - 1].ts : 0;
  const rangeMs = RANGES.find((r) => r.label === rangeLabel)!.ms;
  const start = Number.isFinite(rangeMs) ? end - rangeMs : (rows[0]?.ts ?? 0);

  const filtered = useMemo(
    () => rows.filter((r) => r.ts >= start && !hidden.includes(r.sensor)),
    [rows, start, hidden],
  );

  const tz = utc ? "UTC" : undefined;
  const spanMs = Math.max(end - start, 1);
  const labelFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(
        undefined,
        spanMs <= 36 * 3_600_000
          ? { hour: "2-digit", minute: "2-digit", timeZone: tz }
          : {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              timeZone: tz,
            },
      ),
    [spanMs, tz],
  );
  const fullFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZone: tz,
        timeZoneName: "short",
      }),
    [tz],
  );

  /* bucketed series for the line chart */
  const { labels, datasets, bucketMs } = useMemo(() => {
    const target = spanMs / 120;
    const bucketMs =
      NICE_BUCKETS.find((b) => b >= target) ??
      NICE_BUCKETS[NICE_BUCKETS.length - 1];
    const first = Math.floor(start / bucketMs) * bucketMs;
    const keys: number[] = [];
    for (let k = first; k <= end; k += bucketMs) keys.push(k);

    const sets = sensors
      .filter((s) => !hidden.includes(s))
      .map((s) => {
        const acc = new Map<number, { sum: number; n: number }>();
        for (const r of filtered) {
          if (r.sensor !== s) continue;
          const k = Math.floor(r.ts / bucketMs) * bucketMs;
          const a = acc.get(k) ?? { sum: 0, n: 0 };
          a.sum += r.t;
          a.n += 1;
          acc.set(k, a);
        }
        return {
          label: `Sensor ${s}`,
          data: keys.map((k) =>
            acc.has(k) ? +(acc.get(k)!.sum / acc.get(k)!.n).toFixed(2) : null,
          ),
          borderColor: colorOf(s),
          backgroundColor: colorOf(s),
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.25,
          spanGaps: true,
        };
      });
    return {
      labels: keys.map((k) => labelFmt.format(k)),
      datasets: sets,
      bucketMs,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, sensors, hidden, start, end, spanMs, labelFmt]);

  /* per-sensor stats */
  const stats = useMemo<SensorStats[]>(() => {
    const out: SensorStats[] = [];
    for (const s of sensors) {
      if (hidden.includes(s)) continue;
      const rs = filtered.filter((r) => r.sensor === s);
      if (!rs.length) continue;
      const vals = rs.map((r) => r.t);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const std = Math.sqrt(
        vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length,
      );
      const step = Math.max(1, Math.floor(rs.length / 40));
      out.push({
        sensor: s,
        n: rs.length,
        mean,
        min: Math.min(...vals),
        max: Math.max(...vals),
        std,
        last: rs[rs.length - 1].t,
        lastTs: rs[rs.length - 1].ts,
        spark: rs.filter((_, i) => i % step === 0).map((r) => r.t),
      });
    }
    return out;
  }, [filtered, sensors, hidden]);

  /* overall figures */
  const overall = useMemo(() => {
    if (!filtered.length) return null;
    const vals = filtered.map((r) => r.t);
    return {
      n: vals.length,
      mean: vals.reduce((a, b) => a + b, 0) / vals.length,
      min: Math.min(...vals),
      max: Math.max(...vals),
    };
  }, [filtered]);

  /* anomalies: |z| > 3 within each sensor (needs enough samples to mean something) */
  const anomalies = useMemo(() => {
    const byS = new Map(stats.map((s) => [s.sensor, s]));
    return filtered
      .filter((r) => {
        const s = byS.get(r.sensor);
        return (
          s && s.n >= 20 && s.std > 0 && Math.abs((r.t - s.mean) / s.std) > 3
        );
      })
      .reverse();
  }, [filtered, stats]);

  /* histogram */
  const hist = useMemo(() => {
    if (!overall) return null;
    const bins = 14;
    const width = (overall.max - overall.min) / bins || 1;
    const counts = new Array(bins).fill(0) as number[];
    for (const r of filtered)
      counts[Math.min(bins - 1, Math.floor((r.t - overall.min) / width))]++;
    return {
      labels: counts.map((_, i) => fmt(overall.min + i * width)),
      counts,
      colors: counts.map((_, i) => thermalColor((i + 0.5) / bins)),
    };
  }, [filtered, overall]);

  /* ---------- chart options ---------- */
  const lineOptions: ChartOptions<"line"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y} °C` },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { maxTicksLimit: 8, maxRotation: 0 },
      },
      y: { grid: { color: "#D9E1E5" }, title: { display: true, text: "°C" } },
    },
  };

  const barOptions: ChartOptions<"bar"> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          title: (i) => `from ${i[0].label} °C`,
          label: (c) => `${c.parsed.y} readings`,
        },
      },
    },
    scales: {
      x: { grid: { display: false }, title: { display: true, text: "°C" } },
      y: {
        grid: { color: "#D9E1E5" },
        title: { display: true, text: "Readings" },
      },
    },
  };

  /* ---------- render ---------- */
  if (error) {
    return (
      <div className="td td-state" role="alert">
        <h1>Couldn’t load readings</h1>
        <p>{error}</p>
        {onRefresh && <button onClick={onRefresh}>Try again</button>}
      </div>
    );
  }
  if (!loading && rows.length === 0) {
    return (
      <div className="td td-state">
        <h1>No readings yet</h1>
        <p>
          Start the generator and collector, then refresh. Readings will appear
          here once they reach the database.
        </p>
        {onRefresh && <button onClick={onRefresh}>Refresh</button>}
      </div>
    );
  }

  const gMin = Math.min(...stats.map((s) => s.min), Infinity);
  const gMax = Math.max(...stats.map((s) => s.max), -Infinity);
  const gSpan = gMax - gMin || 1;
  const latest = rows[rows.length - 1];

  return (
    <div className="td">
      <header className="td-head">
        <div>
          <h1>Temperature monitor</h1>
          <p className="td-sub">
            {loading
              ? "Loading readings…"
              : `${sensors.length} sensors · last reading ${fullFmt.format(latest.ts)} (${timeAgo(Date.now() - latest.ts)})`}
          </p>
        </div>
        <div className="td-actions">
          <button
            className="td-ghost"
            onClick={() => setUtc((u) => !u)}
            aria-pressed={utc}
          >
            {utc ? "Showing UTC" : "Showing local time"}
          </button>
          {onRefresh && <button onClick={onRefresh}>Refresh</button>}
        </div>
      </header>

      <div className="td-controls">
        <div
          className="td-seg"
          role="group"
          aria-label="Time range, counted back from the latest reading"
        >
          {RANGES.map((r) => (
            <button
              key={r.label}
              aria-pressed={r.label === rangeLabel}
              onClick={() => setRangeLabel(r.label)}
            >
              {r.label}
            </button>
          ))}
        </div>
        <div className="td-chips" role="group" aria-label="Sensors">
          {sensors.map((s) => {
            const off = hidden.includes(s);
            return (
              <button
                key={s}
                className="td-chip"
                aria-pressed={!off}
                onClick={() =>
                  setHidden((h) => (off ? h.filter((x) => x !== s) : [...h, s]))
                }
              >
                <span
                  className="td-dot"
                  style={{
                    background: off ? "transparent" : colorOf(s),
                    borderColor: colorOf(s),
                  }}
                />
                {s}
              </button>
            );
          })}
        </div>
      </div>

      {!overall ? (
        <p className="td-empty">
          No readings in this range for the selected sensors. Try a longer range
          or turn a sensor back on.
        </p>
      ) : (
        <>
          <dl className="td-kpis">
            <div>
              <dt>Average</dt>
              <dd>
                {fmt(overall.mean)}
                <small> °C</small>
              </dd>
            </div>
            <div>
              <dt>Lowest</dt>
              <dd>
                {fmt(overall.min)}
                <small> °C</small>
              </dd>
            </div>
            <div>
              <dt>Highest</dt>
              <dd>
                {fmt(overall.max)}
                <small> °C</small>
              </dd>
            </div>
            <div>
              <dt>Readings</dt>
              <dd>{overall.n.toLocaleString()}</dd>
            </div>
            <div className={anomalies.length ? "td-warn" : ""}>
              <dt>Outliers</dt>
              <dd>{anomalies.length}</dd>
            </div>
          </dl>

          <section className="td-sec">
            <h2>Temperature over time</h2>
            <p className="td-note">
              Average per{" "}
              {bucketMs >= 3_600e3
                ? `${bucketMs / 3_600e3} h`
                : `${bucketMs / 60e3} min`}{" "}
              interval.
            </p>
            <div className="td-chart td-chart-main">
              <Line data={{ labels, datasets }} options={lineOptions} />
            </div>
          </section>

          <div className="td-two">
            <section className="td-sec">
              <h2>Sensors</h2>
              <p className="td-note">
                Bar shows each sensor’s min–max range; the tick marks its latest
                value.
              </p>
              <ul className="td-sensors">
                {stats.map((s) => {
                  const l = (s.min - gMin) / gSpan;
                  const w = Math.max((s.max - s.min) / gSpan, 0.02);
                  const p = w >= 1 ? 0 : (l / (1 - w)) * 100;
                  const sparkMin = Math.min(...s.spark);
                  const sparkSpan = Math.max(...s.spark) - sparkMin || 1;
                  const pts = s.spark
                    .map(
                      (v, i) =>
                        `${(i / Math.max(s.spark.length - 1, 1)) * 100},${22 - ((v - sparkMin) / sparkSpan) * 20}`,
                    )
                    .join(" ");
                  return (
                    <li key={s.sensor}>
                      <div className="td-s-top">
                        <span className="td-s-name">
                          <span
                            className="td-dot"
                            style={{
                              background: colorOf(s.sensor),
                              borderColor: colorOf(s.sensor),
                            }}
                          />
                          Sensor {s.sensor}
                        </span>
                        <span className="td-s-now">{fmt(s.last)} °C</span>
                      </div>
                      <div
                        className="td-track"
                        style={{ background: GRADIENT }}
                        aria-hidden
                      >
                        <div className="td-track-dim" />
                        <div
                          className="td-range"
                          style={{
                            left: `${l * 100}%`,
                            width: `${w * 100}%`,
                            backgroundImage: GRADIENT,
                            backgroundSize: `${100 / w}% 100%`,
                            backgroundPosition: `${p}% 0`,
                          }}
                        />
                        <div
                          className="td-tick"
                          style={{
                            left: `${((s.last - gMin) / gSpan) * 100}%`,
                          }}
                        />
                      </div>
                      <div className="td-s-meta">
                        <span>
                          {fmt(s.min)} – {fmt(s.max)} °C
                        </span>
                        <span>
                          avg {fmt(s.mean)} · σ {fmt(s.std, 2)}
                        </span>
                        <svg
                          viewBox="0 0 100 24"
                          preserveAspectRatio="none"
                          className="td-spark"
                          aria-hidden
                        >
                          <polyline
                            points={pts}
                            fill="none"
                            stroke={colorOf(s.sensor)}
                            strokeWidth="1.5"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="td-sec">
              <h2>Distribution</h2>
              <p className="td-note">
                How often each temperature band was read.
              </p>
              <div className="td-chart">
                {hist && (
                  <Bar
                    data={{
                      labels: hist.labels,
                      datasets: [
                        {
                          data: hist.counts,
                          backgroundColor: hist.colors,
                          borderRadius: 2,
                        },
                      ],
                    }}
                    options={barOptions}
                  />
                )}
              </div>
            </section>
          </div>

          <div className="td-two">
            <section className="td-sec">
              <h2>Outliers</h2>
              <p className="td-note">
                Readings more than 3 standard deviations from their sensor’s
                average.
              </p>
              {anomalies.length === 0 ? (
                <p className="td-empty">
                  None in this range. Readings look steady.
                </p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Sensor</th>
                      <th className="r">°C</th>
                    </tr>
                  </thead>
                  <tbody>
                    {anomalies.slice(0, 8).map((r) => (
                      <tr key={r.id}>
                        <td>{fullFmt.format(r.ts)}</td>
                        <td>{r.sensor}</td>
                        <td className="r">{fmt(r.t, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="td-sec">
              <h2>Latest readings</h2>
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Sensor</th>
                    <th className="r">°C</th>
                  </tr>
                </thead>
                <tbody>
                  {[...filtered]
                    .reverse()
                    .slice(0, 8)
                    .map((r) => (
                      <tr key={r.id}>
                        <td>{fullFmt.format(r.ts)}</td>
                        <td>{r.sensor}</td>
                        <td className="r">{fmt(r.t, 2)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
