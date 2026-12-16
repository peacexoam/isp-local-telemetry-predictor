import time
import sqlite3
import statistics
from datetime import datetime
import numpy as np
import pandas as pd
from ping3 import ping
import joblib
import os
from network_profile import (
    ensure_telemetry_schema,
    get_current_network_name,
    get_model_path,
)
from notifier import DiscordNotifier, is_high_risk
from traceroute_analyzer import run_traceroute

TARGETS = {
    "cloudflare_dns": "1.1.1.1",
    "sg_server": "103.28.54.1",  # Contoh IP node Singapura (bisa diganti IP server game/cloud)
}
PING_COUNT = 10          # Jumlah paket per siklus (ringan, < 2 KB)
INTERVAL_SECONDS = 60    # Jalankan setiap 1 menit
DB_PATH = "network_telemetry.db"

def init_db():
    conn = sqlite3.connect(DB_PATH)
    ensure_telemetry_schema(conn)
    conn.close()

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

def predict_degradation(
    conn,
    target: str,
    network_name: str,
    current_ping: float,
    current_jitter: float,
    current_loss: float,
    now: datetime,
):
    # Lima sampel terakhir pada jaringan yang sama dipakai sebagai jendela rolling 5 menit.
    query = """
        SELECT avg_ping_ms, jitter_ms, packet_loss_pct 
        FROM telemetry 
        WHERE target = ? AND network_name = ?
        ORDER BY id DESC LIMIT 5
    """
    df_recent = pd.read_sql_query(query, conn, params=(target, network_name))

    if len(df_recent) > 0:
        rolling_ping_mean = df_recent["avg_ping_ms"].mean()
        rolling_jitter_max = max(df_recent["jitter_ms"].max(), current_jitter)
        ping_trend = current_ping - rolling_ping_mean
    else:
        rolling_ping_mean = current_ping
        rolling_jitter_max = current_jitter
        ping_trend = 0.0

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

    model_path = get_model_path(network_name)

    # Gunakan model ML khusus jaringan ini jika sudah dilatih; jika belum, pakai aturan baseline.
    if os.path.exists(model_path):
        model = joblib.load(model_path)
        prob_lag = model.predict_proba(features)[0][1]  # Probabilitas kelas 1 (Rawan Lag / Micro-Outage)
        if prob_lag >= 0.70:
            return f"HIGH RISK ({prob_lag:.0%})"
        elif prob_lag >= 0.40:
            return f"MODERATE ({prob_lag:.0%})"
        else:
            return f"OPTIMAL ({prob_lag:.0%})"
    else:
        if current_loss > 2.0 or current_jitter > 25.0 or ping_trend > 30.0:
            return "RAWAN LAG (Rule-Baseline)"
        return "OPTIMAL (Collecting Data)"

def run_agent():
    init_db()
    notifier = DiscordNotifier()
    print(f"[{datetime.now().strftime('%H:%M:%S')}] Agen Monitoring Jaringan aktif. Menyimpan ke {DB_PATH}...")

    while True:
        now = datetime.now()
        network_name = get_current_network_name()
        conn = sqlite3.connect(DB_PATH)
        ensure_telemetry_schema(conn)
        cursor = conn.cursor()

        for name, ip in TARGETS.items():
            avg_ping, jitter, loss = measure_network(ip, PING_COUNT)
            risk_status = predict_degradation(
                conn, name, network_name, avg_ping, jitter, loss, now
            )

            cursor.execute("""
                INSERT INTO telemetry (timestamp, hour, day_of_week, target, network_name, avg_ping_ms, jitter_ms, packet_loss_pct, predicted_risk)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (now.isoformat(), now.hour, now.weekday(), name, network_name, avg_ping, jitter, loss, risk_status))

            bottleneck_source = None
            if is_high_risk(risk_status) or jitter > 25.0 or loss > 2.0:
                try:
                    trace_result = run_traceroute(ip, max_hops=12, timeout_ms=500)
                    bottleneck_source = trace_result.get("source_classification")
                    if bottleneck_source:
                        cursor.execute(
                            """
                            INSERT INTO bottleneck_events (timestamp, network_name, target, category, detail)
                            VALUES (?, ?, ?, ?, ?)
                            """,
                            (
                                now.isoformat(),
                                network_name,
                                name,
                                bottleneck_source["category"],
                                bottleneck_source["detail"],
                            ),
                        )
                        print(
                            f"           -> Titik Macet: {bottleneck_source['category']} | {bottleneck_source['detail']}"
                        )
                except Exception as err:
                    print(f"           -> Gagal traceroute otomatis: {err}")

            print(f"[{now.strftime('%H:%M:%S')}] [{network_name}] {name:15} | Ping: {avg_ping:6.2f} ms | Jitter: {jitter:5.2f} ms | Loss: {loss:4.1f}% | Status: {risk_status}")
            notifier.notify_if_needed(
                network_name,
                name,
                avg_ping,
                jitter,
                loss,
                risk_status,
                bottleneck_source=bottleneck_source,
            )

        conn.commit()
        conn.close()
        time.sleep(INTERVAL_SECONDS)

if __name__ == "__main__":
    run_agent()