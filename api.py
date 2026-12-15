from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import sqlite3
import pandas as pd

app = FastAPI(title="ISP Local Telemetry & Predictor API")

# Izinkan akses dari frontend React (Vite/Next.js)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = "network_telemetry.db"

@app.get("/api/metrics")
def get_metrics(target: str = "sg_server", limit: int = 60):
    conn = sqlite3.connect(DB_PATH)
    query = """
        SELECT timestamp, avg_ping_ms, jitter_ms, packet_loss_pct, predicted_risk 
        FROM telemetry 
        WHERE target = ? 
        ORDER BY id DESC LIMIT ?
    """
    df = pd.read_sql_query(query, conn, params=(target, limit))
    conn.close()

    # Urutkan kembali dari yang terlama ke terbaru untuk grafik time-series
    df = df.iloc[::-1].reset_index(drop=True)
    return {
        "target": target,
        "latest": df.iloc[-1].to_dict() if not df.empty else None,
        "history": df.to_dict(orient="records")
    }