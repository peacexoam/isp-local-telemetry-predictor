import { useState, useEffect, useCallback } from "react";
import { Activity, AlertTriangle, CheckCircle, Cpu, RefreshCw, Route, Wifi } from "lucide-react";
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
  const [networks, setNetworks] = useState([]);
  const [activeNetwork, setActiveNetwork] = useState("");
  const [selectedNetwork, setSelectedNetwork] = useState("active");
  const [data, setData] = useState({ latest: null, latestBottleneck: null, history: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [traceData, setTraceData] = useState(null);
  const [traceLoading, setTraceLoading] = useState(false);
  const [traceError, setTraceError] = useState(null);
  const [trainResult, setTrainResult] = useState(null);
  const [trainLoading, setTrainLoading] = useState(false);
  const [trainError, setTrainError] = useState(null);

  const handleTrainModel = async () => {
    setTrainLoading(true);
    setTrainError(null);
    try {
      const networkParam = encodeURIComponent(selectedNetwork);
      const res = await fetch(`http://127.0.0.1:8000/api/train?network=${networkParam}`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.detail || `HTTP ${res.status}`);
      }
      setTrainResult(json);
    } catch (err) {
      console.error("Gagal melatih model:", err);
      setTrainError(err.message || "Gagal menghubungi endpoint /api/train.");
    } finally {
      setTrainLoading(false);
    }
  };

  const runTraceroute = async () => {
    setTraceLoading(true);
    setTraceError(null);
    try {
      const res = await fetch(`http://127.0.0.1:8000/api/traceroute?target=${target}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      setTraceData(json);
    } catch (err) {
      console.error("Gagal menjalankan traceroute:", err);
      setTraceError("Gagal menjalankan analisis traceroute. Pastikan api.py berjalan dan target dapat dijangkau.");
    } finally {
      setTraceLoading(false);
    }
  };

  const fetchNetworks = useCallback(async () => {
    try {
      const res = await fetch("http://127.0.0.1:8000/api/networks");
      if (!res.ok) return;
      const json = await res.json();
      setActiveNetwork(json.active_network || "");
      setNetworks(json.networks || []);
    } catch (err) {
      console.error("Gagal mengambil daftar jaringan:", err);
    }
  }, []);

  const fetchMetrics = useCallback(async () => {
    try {
      const networkParam = encodeURIComponent(selectedNetwork);
      const res = await fetch(
        `http://127.0.0.1:8000/api/metrics?target=${target}&limit=40&network=${networkParam}`
      );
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
      setData({
        latest: json.latest,
        latestBottleneck: json.latest_bottleneck || null,
        history: formattedHistory,
      });
      if (json.network_name && selectedNetwork === "active") {
        setActiveNetwork(json.network_name);
      }
      setError(null);
    } catch (err) {
      console.error("Gagal mengambil data API:", err);
      setError("Tidak dapat terhubung ke API lokal (http://127.0.0.1:8000). Pastikan api.py sedang berjalan.");
    } finally {
      setLoading(false);
    }
  }, [target, selectedNetwork]);

  useEffect(() => {
    fetchNetworks();
  }, [fetchNetworks]);

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 10000);
    return () => clearInterval(interval);
  }, [fetchMetrics]);

  const latest = data.latest;
  const activeTargetLabel = TARGETS.find((item) => item.id === target)?.label ?? target;
  const displayedNetwork =
    selectedNetwork === "active" ? activeNetwork || "Jaringan Aktif" : selectedNetwork;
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
              {activeNetwork ? ` (Jaringan aktif: ${activeNetwork})` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="network-select" className="text-xs text-slate-400">
                Profil:
              </label>
              <select
                id="network-select"
                value={selectedNetwork}
                onChange={(e) => {
                  setLoading(true);
                  setTrainResult(null);
                  setTrainError(null);
                  setSelectedNetwork(e.target.value);
                }}
                className="min-h-[44px] px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100"
              >
                <option value="active">
                  {activeNetwork ? `Otomatis (${activeNetwork})` : "Jaringan Aktif"}
                </option>
                {networks.map((net) => (
                  <option key={net} value={net}>
                    {net}
                  </option>
                ))}
              </select>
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
                      setTraceData(null);
                      setTraceError(null);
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
          </div>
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

          <section className="bg-slate-900 border border-slate-800 p-4 sm:p-5 rounded-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2 text-slate-200">
                  <Route className="w-5 h-5 text-cyan-400 shrink-0" aria-hidden="true" />
                  <span>Analisis Hop &amp; Titik Kemacetan (Traceroute)</span>
                </h2>
                <p className="text-sm text-slate-400 mt-1">
                  Melacak apakah hambatan terjadi di Wi-Fi/router lokal, gateway ISP lokal, atau routing internasional.
                </p>
              </div>
              <button
                type="button"
                disabled={traceLoading}
                aria-busy={traceLoading}
                onClick={runTraceroute}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-cyan-400 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-cyan-300 disabled:opacity-60 transition shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${traceLoading ? "animate-spin" : ""}`} aria-hidden="true" />
                <span>{traceLoading ? "Melacak rute..." : "Jalankan Traceroute"}</span>
              </button>
            </div>

            {data.latestBottleneck && (
              <div className="bg-amber-950/30 border border-amber-800 rounded-lg p-3.5 text-sm text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">
                    Diagnosis otomatis terakhir (
                    {new Date(data.latestBottleneck.timestamp).toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    ): {data.latestBottleneck.category}
                  </p>
                  <p className="text-xs text-amber-200/85 mt-0.5">{data.latestBottleneck.detail}</p>
                </div>
              </div>
            )}

            {traceLoading ? (
              <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-6 text-sm text-slate-300">
                Melacak rute hop ke {activeTargetLabel}. Proses ini membutuhkan sekitar 5 sampai 15 detik.
              </div>
            ) : traceError ? (
              <div
                role="alert"
                className="bg-rose-950/40 border border-rose-700 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-sm text-rose-200">
                  <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{traceError}</span>
                </div>
                <button
                  type="button"
                  onClick={runTraceroute}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-200 text-slate-950 font-semibold text-sm shrink-0 hover:bg-white transition"
                >
                  Coba lagi
                </button>
              </div>
            ) : !traceData ? (
              <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-6 text-sm text-slate-400">
                Klik <span className="text-slate-200 font-medium">Jalankan Traceroute</span> untuk memeriksa latensi tiap router menuju {activeTargetLabel}.
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  className={`border rounded-lg p-4 flex items-start gap-3 text-sm ${
                    traceData.bottleneck.status === "bottleneck" || traceData.bottleneck.status === "error"
                      ? "bg-rose-950/40 border-rose-700 text-rose-200"
                      : traceData.bottleneck.status === "warning"
                        ? "bg-amber-950/40 border-amber-700 text-amber-200"
                        : "bg-emerald-950/30 border-emerald-800 text-emerald-200"
                  }`}
                >
                  {traceData.bottleneck.status === "optimal" ? (
                    <CheckCircle className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div>
                    <p className="font-semibold">{traceData.bottleneck.summary}</p>
                    {traceData.source_classification && (
                      <p className="text-xs mt-1 font-medium">
                        Kategori sumber: {traceData.source_classification.category} ({traceData.source_classification.detail})
                      </p>
                    )}
                    <p className="text-xs opacity-85 mt-1">
                      Target: {traceData.host} ({traceData.hops.length} hop tercatat)
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-800 rounded-lg">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead className="bg-slate-950 text-slate-300 text-xs uppercase">
                      <tr>
                        <th className="py-3 px-3 font-semibold">Hop</th>
                        <th className="py-3 px-3 font-semibold">Segmen</th>
                        <th className="py-3 px-3 font-semibold">IP Router</th>
                        <th className="py-3 px-3 font-semibold">Rata-rata RTT</th>
                        <th className="py-3 px-3 font-semibold">Lonjakan</th>
                        <th className="py-3 px-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {traceData.hops.map((hop) => {
                        const isBottleneckHop = traceData.bottleneck.hop === hop.hop;
                        const statusLabel =
                          hop.status === "timeout"
                            ? "Timeout (RTO)"
                            : hop.status === "partial_loss"
                              ? `Loss (${hop.timeouts}/3)`
                              : isBottleneckHop
                                ? "Titik Lonjakan"
                                : "Normal";
                        return (
                          <tr
                            key={hop.hop}
                            className={isBottleneckHop ? "bg-rose-950/25" : "hover:bg-slate-800/40"}
                          >
                            <td className="py-2.5 px-3 font-semibold text-slate-200">#{hop.hop}</td>
                            <td className="py-2.5 px-3 text-slate-200">{hop.segment}</td>
                            <td className="py-2.5 px-3 font-mono text-xs text-slate-300">
                              {hop.ip ?? "Tidak merespons"}
                            </td>
                            <td className="py-2.5 px-3 text-slate-200">
                              {hop.avg_ms !== null ? `${hop.avg_ms} ms` : "-"}
                            </td>
                            <td className="py-2.5 px-3 text-slate-300">
                              {hop.delta_ms !== null ? `+${hop.delta_ms} ms` : "-"}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={
                                  hop.status === "timeout" || isBottleneckHop
                                    ? "text-rose-300 font-medium"
                                    : hop.status === "partial_loss"
                                      ? "text-amber-300 font-medium"
                                      : "text-emerald-300"
                                }
                              >
                                {statusLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="bg-slate-900 border border-slate-800 p-4 sm:p-5 rounded-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold flex items-center gap-2 text-slate-200">
                  <Cpu className="w-5 h-5 text-cyan-400 shrink-0" aria-hidden="true" />
                  <span>Pelatihan Model Prediksi ML</span>
                </h2>
                <p className="text-sm text-slate-400 mt-1">
                  Latih ulang model RandomForest khusus untuk profil jaringan{" "}
                  <span className="text-slate-200 font-medium">{displayedNetwork}</span>.
                </p>
              </div>
              <button
                type="button"
                disabled={trainLoading}
                aria-busy={trainLoading}
                onClick={handleTrainModel}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-cyan-400 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-cyan-300 disabled:opacity-60 transition shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${trainLoading ? "animate-spin" : ""}`} aria-hidden="true" />
                <span>{trainLoading ? "Melatih model..." : "Latih Ulang Model"}</span>
              </button>
            </div>

            {trainLoading ? (
              <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-6 text-sm text-slate-300">
                Sedang melatih ulang model dari data telemetri terbaru...
              </div>
            ) : trainError ? (
              <div
                role="alert"
                className="bg-rose-950/40 border border-rose-700 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 text-sm text-rose-200">
                  <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{trainError}</span>
                </div>
                <button
                  type="button"
                  onClick={handleTrainModel}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-200 text-slate-950 font-semibold text-sm shrink-0 hover:bg-white transition"
                >
                  Coba lagi
                </button>
              </div>
            ) : !trainResult ? (
              <div className="bg-slate-950/60 border border-slate-800 rounded-lg p-6 text-sm text-slate-400">
                Klik <span className="text-slate-200 font-medium">Latih Ulang Model</span> setelah data bertambah atau saat berpindah jaringan Wi-Fi agar prediksi menyesuaikan kondisi terbaru.
              </div>
            ) : (
              <div className="bg-emerald-950/30 border border-emerald-800 rounded-lg p-4 space-y-3 text-sm">
                <div className="flex items-start gap-2.5 text-emerald-200">
                  <CheckCircle className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">{trainResult.message}</p>
                    <p className="text-xs text-emerald-300/80 mt-0.5">
                      Selesai pada{" "}
                      {new Date(trainResult.trained_at).toLocaleTimeString("id-ID", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div className="bg-slate-950/60 border border-slate-800 rounded-md p-3">
                    <span className="text-xs text-slate-400 block">Total Sampel</span>
                    <span className="font-semibold text-slate-100">{trainResult.total_samples}</span>
                  </div>
                  <div className="bg-slate-950/60 border border-slate-800 rounded-md p-3">
                    <span className="text-xs text-slate-400 block">Normal / Rawan Lag</span>
                    <span className="font-semibold text-slate-100">
                      {trainResult.normal_count} / {trainResult.lag_count}
                    </span>
                  </div>
                  <div className="bg-slate-950/60 border border-slate-800 rounded-md p-3">
                    <span className="text-xs text-slate-400 block">Akurasi Uji</span>
                    <span className="font-semibold text-slate-100">
                      {(trainResult.accuracy * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="bg-slate-950/60 border border-slate-800 rounded-md p-3">
                    <span className="text-xs text-slate-400 block">Recall Rawan Lag</span>
                    <span className="font-semibold text-slate-100">
                      {(trainResult.lag_recall * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}