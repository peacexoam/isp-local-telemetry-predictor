from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import sqlite3
import pandas as pd
from traceroute_analyzer import run_traceroute
from train_model import train as train_ml_model

app = FastAPI(title="ISP Local Telemetry & Predictor API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = "network_telemetry.db"
TARGETS = {
    "cloudflare_dns": "1.1.1.1",
    "sg_server": "103.28.54.1",
}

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

    # Urutkan dari yang terlama ke terbaru untuk grafik time-series.
    df = df.iloc[::-1].reset_index(drop=True)
    return {
        "target": target,
        "latest": df.iloc[-1].to_dict() if not df.empty else None,
        "history": df.to_dict(orient="records")
    }


@app.get("/api/traceroute")
def get_traceroute(target: str = "sg_server"):
    host = TARGETS.get(target)
    if not host:
        raise HTTPException(status_code=400, detail="Target tidak valid.")

    result = run_traceroute(host)
    return {
        "target": target,
        **result,
    }


@app.post("/api/train")
def trigger_training():
    result = train_ml_model()
    if result.get("status") != "trained":
        raise HTTPException(status_code=400, detail=result.get("message", "Training gagal."))
    return result