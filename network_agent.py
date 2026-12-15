import time
import sqlite3
import statistics
from datetime import datetime
import numpy as np
import pandas as pd
from ping3 import ping
import joblib
import os

# --- KONFIGURASI ---
TARGETS = {
    "cloudflare_dns": "1.1.1.1",
    "sg_server": "103.28.54.1",  # Contoh IP node Singapura (bisa diganti IP server game/cloud)
}
PING_COUNT = 10          # Jumlah paket per siklus (ringan, < 2 KB)
INTERVAL_SECONDS = 60    # Jalankan setiap 1 menit
DB_PATH = "network_telemetry.db"
MODEL_PATH = "isp_degradation_model.pkl"

# 1. Inisialisasi Database SQLite
def init_db():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS telemetry (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT,
            hour INTEGER,
            day_of_week INTEGER,
            target TEXT,
            avg_ping_ms REAL,
            jitter_ms REAL,
            packet_loss_pct REAL,
            predicted_risk TEXT
        )
    """)
    conn.commit()
    conn.close()

# 2. Fungsi Pengukur Metrik Jaringan (Lightweight Probing)
def measure_network(host: str, count: int = 10):
    latencies = []
    lost = 0

    for _ in range(count):
        try:
            # Timeout 1.5 detik agar tidak menggantung jika RTO
            rtt = ping(host, timeout=1.5, unit="ms")
            if rtt is None or rtt is False:
                lost += 1
            else:
                latencies.append(round(rtt, 2))
        except Exception:
            lost += 1
        time.sleep(0.1)  # Jeda 100ms antar paket agar tidak dianggap flood

    packet_loss_pct = (lost / count) * 100.0

    if len(latencies) >= 2:
        avg_ping = round(statistics.mean(latencies), 2)
        # Jitter dihitung dari rata-rata selisih absolut antar paket berurutan (RFC 3550)
        diffs = [abs(latencies[i] - latencies[i - 1]) for i in range(1, len(latencies))]
        jitter = round(statistics.mean(diffs), 2)
    elif len(latencies) == 1:
        avg_ping = latencies[0]
        jitter = 0.0
    else:
        avg_ping = 999.0
        jitter = 999.0

    return avg_ping, jitter, packet_loss_pct

# 3. Fungsi Ekstraksi Fitur Rolling & Inferensi Model ML
def predict_degradation(conn, target: str, current_ping: float, current_jitter: float, current_loss: float, now: datetime):
    # Ambil 5 data terakhir (5 menit terakhir) untuk fitur time-series (rolling window)
    query = """
        SELECT avg_ping_ms, jitter_ms, packet_loss_pct 
        FROM telemetry 
        WHERE target = ? 
        ORDER BY id DESC LIMIT 5
    """
    df_recent = pd.read_sql_query(query, conn, params=(target,))

    # Hitung fitur rolling (tren perubahan dalam 5 menit terakhir)
    if len(df_recent) > 0:
        rolling_ping_mean = df_recent["avg_ping_ms"].mean()
        rolling_jitter_max = max(df_recent["jitter_ms"].max(), current_jitter)
        ping_trend = current_ping - rolling_ping_mean
    else:
        rolling_ping_mean = current_ping
        rolling_jitter_max = current_jitter
        ping_trend = 0.0

    # Susun vektor fitur untuk model ML
    features = pd.DataFrame([{
        "hour": now.hour,
        "day_of_week": now.weekday(),
        "avg_ping_ms": current_ping,
        "jitter_ms": current_jitter,
        "packet_loss_pct": current_loss,
        "rolling_ping_mean": rolling_ping_mean,
        "rolling_jitter_max": rolling_jitter_max,
        "ping_trend": ping_trend
    }])

    # Jika model terlatih sudah ada, gunakan model ML; jika belum (fase pengumpulan data awal), gunakan heuristik baseline
    if os.path.exists(MODEL_PATH):
        model = joblib.load(MODEL_PATH)
        prob_lag = model.predict_proba(features)[0][1]  # Probabilitas kelas 1 (Rawan Lag / Micro-Outage)
        if prob_lag >= 0.70:
            return f"HIGH RISK ({prob_lag:.0%})"
        elif prob_lag >= 0.40:
            return f"MODERATE ({prob_lag:.0%})"
        else:
            return f"OPTIMAL ({prob_lag:.0%})"
    else:
        # Fase Cold-Start (saat mengumpulkan dataset pertama kali)
        if current_loss > 2.0 or current_jitter > 25.0 or ping_trend > 30.0:
            return "RAWAN LAG (Rule-Baseline)"
        return "OPTIMAL (Collecting Data)"

# 4. Loop Utama Real-Time
def run_agent():
    init_db()
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Agen Monitoring Jaringan aktif. Menyimpan ke {DB_PATH}...")

    while True:
        now = datetime.now()
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()

        for name, ip in TARGETS.items():
            avg_ping, jitter, loss = measure_network(ip, PING_COUNT)
            risk_status = predict_degradation(conn, name, avg_ping, jitter, loss, now)

            cursor.execute("""
                INSERT INTO telemetry (timestamp, hour, day_of_week, target, avg_ping_ms, jitter_ms, packet_loss_pct, predicted_risk)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, (now.isoformat(), now.hour, now.weekday(), name, avg_ping, jitter, loss, risk_status))

            print(f"[{now.strftime('%H:%M:%S')}] {name:15} | Ping: {avg_ping:6.2f} ms | Jitter: {jitter:5.2f} ms | Loss: {loss:4.1f}% | Status: {risk_status}")

        conn.commit()
        conn.close()
        time.sleep(INTERVAL_SECONDS)

if __name__ == "__main__":
    run_agent()