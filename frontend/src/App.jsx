import { useState, useEffect, useCallback } from "react";
import { Activity, AlertTriangle, CheckCircle, RefreshCw, Wifi } from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

const TARGETS = [
  { id: "sg_server", label: "Singapore Node (Game/Cloud)" },
  { id: "cloudflare_dns", label: "Cloudflare DNS (1.1.1.1)" },
];

export default function App() {
  const [target, setTarget] = useState("sg_server");
  const [data, setData] = useState({ latest: null, history: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchMetrics = useCallback(async () => {
    try {
      const res = await fetch(`http://127.0.0.1:8000/api/metrics?target=${target}&limit=40`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      const formattedHistory = json.history.map((item) => ({
        ...item,
        time: new Date(item.timestamp).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      }));
      setData({ latest: json.latest, history: formattedHistory });
      setError(null);
    } catch (err) {
      console.error("Gagal mengambil data API:", err);
      setError("Tidak dapat terhubung ke API lokal (http://127.0.0.1:8000). Pastikan api.py sedang berjalan.");
    } finally {
      setLoading(false);
    }
  }, [target]);

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 10000);
    return () => clearInterval(interval);
  }, [fetchMetrics]);

  const latest = data.latest;
  const activeTargetLabel = TARGETS.find((item) => item.id === target)?.label ?? target;
  const riskText = latest?.predicted_risk ?? "";
  const isHighRisk = riskText.includes("HIGH") || riskText.includes("RAWAN");
  const isModerateRisk = riskText.includes("MODERATE");

  const statusCardStyle = isHighRisk
    ? "bg-rose-950/40 border-rose-700"
    : isModerateRisk
      ? "bg-amber-950/40 border-amber-700"
      : "bg-emerald-950/30 border-emerald-800";

  const statusTextColor = isHighRisk
    ? "text-rose-300"
    : isModerateRisk
      ? "text-amber-300"
      : "text-emerald-300";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2 text-cyan-400">
              <Wifi className="w-6 h-6 shrink-0" aria-hidden="true" />
              <span>ISP Local Telemetry &amp; Lag Predictor</span>
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              Pemantauan kualitas rute jaringan dan deteksi dini micro-outage
            </p>
          </div>

          <nav aria-label="Pilih target pemantauan" className="flex flex-wrap items-center gap-2 bg-slate-900 p-1.5 rounded-lg border border-slate-800">
            {TARGETS.map((item) => {
              const isActive = target === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    if (!isActive) {
                      setLoading(true);
                      setTarget(item.id);
                    }
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-md text-sm transition ${
                    isActive
                      ? "bg-cyan-400 text-slate-950 font-semibold"
                      : "text-slate-300 hover:text-white hover:bg-slate-800"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="space-y-6">
          {loading ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-slate-300">
              Memuat telemetri jaringan untuk {activeTargetLabel}...
            </div>
          ) : error ? (
            <div
              role="alert"
              className="bg-rose-950/40 border border-rose-700 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="font-semibold text-rose-200">Gagal memuat data telemetri</h2>
                  <p className="text-sm text-rose-300 mt-1">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={fetchMetrics}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-200 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-white transition shrink-0"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>Coba muat ulang</span>
              </button>
            </div>
          ) : !latest ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-3">
              <p className="text-slate-200 font-medium">
                Belum ada data telemetri untuk {activeTargetLabel}.
              </p>
              <p className="text-sm text-slate-400">
                Jalankan <code className="text-cyan-300">python network_agent.py</code> untuk mulai mengumpulkan sampel ping.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={fetchMetrics}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-cyan-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 hover:bg-cyan-300 transition"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Periksa ulang</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                  <span className="text-xs text-slate-400 uppercase tracking-wide">Rata-rata Ping</span>
                  <div className="text-3xl font-bold mt-1 text-white">
                    {latest.avg_ping_ms} <span className="text-sm font-normal text-slate-400">ms</span>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                  <span className="text-xs text-slate-400 uppercase tracking-wide">Jitter (Fluktuasi)</span>
                  <div className="text-3xl font-bold mt-1 text-amber-400">
                    {latest.jitter_ms} <span className="text-sm font-normal text-slate-400">ms</span>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                  <span className="text-xs text-slate-400 uppercase tracking-wide">Packet Loss</span>
                  <div className="text-3xl font-bold mt-1 text-rose-400">
                    {latest.packet_loss_pct}%
                  </div>
                </div>

                <div className={`border p-4 rounded-xl ${statusCardStyle}`}>
                  <span className="text-xs text-slate-300 uppercase tracking-wide">Status Prediksi ML</span>
                  <div className="flex items-center gap-2 mt-2 font-semibold text-sm">
                    {isHighRisk || isModerateRisk ? (
                      <AlertTriangle
                        className={`w-5 h-5 shrink-0 ${statusTextColor}`}
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle
                        className="w-5 h-5 text-emerald-300 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className={statusTextColor}>{latest.predicted_risk}</span>
                  </div>
                </div>
              </div>

              <section className="bg-slate-900 border border-slate-800 p-4 sm:p-5 rounded-xl">
                <h2 className="text-base font-semibold mb-4 flex items-center gap-2 text-slate-200">
                  <Activity className="w-5 h-5 text-cyan-400 shrink-0" aria-hidden="true" />
                  <span>Ping dan jitter 40 sampel terakhir (ms)</span>
                </h2>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.history}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#94a3b8" fontSize={12} />
                      <YAxis stroke="#94a3b8" fontSize={12} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0f172a",
                          borderColor: "#334155",
                          color: "#f8fafc",
                        }}
                      />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="avg_ping_ms"
                        name="Ping (ms)"
                        stroke="#22d3ee"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="jitter_ms"
                        name="Jitter (ms)"
                        stroke="#fbbf24"
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}