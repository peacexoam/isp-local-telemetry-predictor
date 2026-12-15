import { useState, useEffect } from "react";
import { Activity, AlertTriangle, CheckCircle, Server, Wifi } from "lucide-react";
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

export default function App() {
  const [target, setTarget] = useState("sg_server");
  const [data, setData] = useState({ latest: null, history: [] });
  const [loading, setLoading] = useState(true);

  const fetchMetrics = async () => {
    try {
      const res = await fetch(`http://127.0.0.1:8000/api/metrics?target=${target}&limit=40`);
      const json = await res.json();
      const formattedHistory = json.history.map((item) => ({
        ...item,
        time: new Date(item.timestamp).toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      }));
      setData({ latest: json.latest, history: formattedHistory });
      setLoading(false);
    } catch (err) {
      console.error("Gagal mengambil data API:", err);
    }
  };

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 10000); // Update otomatis tiap 10 detik
    return () => clearInterval(interval);
  }, [target]);

  const latest = data.latest;
  const isHighRisk = latest?.predicted_risk?.includes("HIGH") || latest?.predicted_risk?.includes("RAWAN");

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2 text-cyan-400">
              <Wifi className="w-6 h-6" /> ISP Local Telemetry & Lag Predictor
            </h1>
            <p className="text-sm text-slate-400">
              Pemantauan kualitas rute jaringan real-time & deteksi dini micro-outage
            </p>
          </div>

          {/* Target Selector */}
          <div className="flex items-center gap-2 bg-slate-900 p-1 rounded-lg border border-slate-800">
            <button
              onClick={() => setTarget("sg_server")}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition ${
                target === "sg_server"
                  ? "bg-cyan-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Singapore Node (Game/Cloud)
            </button>
            <button
              onClick={() => setTarget("cloudflare_dns")}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition ${
                target === "cloudflare_dns"
                  ? "bg-cyan-600 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Cloudflare DNS (1.1.1.1)
            </button>
          </div>
        </div>

        {/* Kartu Metrik Utama */}
        {loading || !latest ? (
          <div className="text-center py-12 text-slate-400">Memuat telemetri jaringan...</div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                <span className="text-xs text-slate-400 uppercase">Rata-rata Ping</span>
                <div className="text-3xl font-bold mt-1 text-white">
                  {latest.avg_ping_ms} <span className="text-sm font-normal text-slate-400">ms</span>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                <span className="text-xs text-slate-400 uppercase">Jitter (Fluktuasi)</span>
                <div className="text-3xl font-bold mt-1 text-amber-400">
                  {latest.jitter_ms} <span className="text-sm font-normal text-slate-400">ms</span>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                <span className="text-xs text-slate-400 uppercase">Packet Loss</span>
                <div className="text-3xl font-bold mt-1 text-rose-400">
                  {latest.packet_loss_pct}%
                </div>
              </div>

              <div
                className={`border p-4 rounded-xl ${
                  isHighRisk
                    ? "bg-rose-950/40 border-rose-700"
                    : "bg-emerald-950/30 border-emerald-800"
                }`}
              >
                <span className="text-xs text-slate-400 uppercase">Status Prediksi ML</span>
                <div className="flex items-center gap-2 mt-2 font-semibold text-sm">
                  {isHighRisk ? (
                    <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                  ) : (
                    <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
                  )}
                  <span className={isHighRisk ? "text-rose-300" : "text-emerald-300"}>
                    {latest.predicted_risk}
                  </span>
                </div>
              </div>
            </div>

            {/* Grafik Real-Time */}
            <div className="bg-slate-900 border border-slate-800 p-5 rounded-xl">
              <h2 className="text-base font-semibold mb-4 flex items-center gap-2 text-slate-200">
                <Activity className="w-5 h-5 text-cyan-400" /> Tren Ping & Jitter Real-Time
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
            </div>
          </>
        )}
      </div>
    </div>
  );
}