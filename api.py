from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import sqlite3
import pandas as pd
from network_profile import ensure_telemetry_schema, get_current_network_name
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

@app.get("/api/networks")
def get_networks():
    active = get_current_network_name()
    conn = sqlite3.connect(DB_PATH)
    ensure_telemetry_schema(conn)
    rows = conn.execute(
        "SELECT DISTINCT network_name FROM telemetry WHERE network_name IS NOT NULL ORDER BY network_name"
    ).fetchall()
    conn.close()

    networks = [row[0] for row in rows]
    if active not in networks:
        networks.insert(0, active)
    return {
        "active_network": active,
        "networks": networks,
    }


@app.get("/api/metrics")
def get_metrics(target: str = "sg_server", limit: int = 60, network: str | None = None):
    selected_network = (
        get_current_network_name() if not network or network == "active" else network
    )
    conn = sqlite3.connect(DB_PATH)
    ensure_telemetry_schema(conn)

    if selected_network == "all":
        query = """
            SELECT timestamp, avg_ping_ms, jitter_ms, packet_loss_pct, predicted_risk, network_name
            FROM telemetry 
            WHERE target = ? 
            ORDER BY id DESC LIMIT ?
        """
        df = pd.read_sql_query(query, conn, params=(target, limit))
        bottleneck_row = conn.execute(
            """
            SELECT timestamp, network_name, category, detail
            FROM bottleneck_events
            WHERE target = ?
            ORDER BY id DESC LIMIT 1
            """,
            (target,),
        ).fetchone()
    else:
        query = """
            SELECT timestamp, avg_ping_ms, jitter_ms, packet_loss_pct, predicted_risk, network_name
            FROM telemetry 
            WHERE target = ? AND network_name = ?
            ORDER BY id DESC LIMIT ?
        """
        df = pd.read_sql_query(query, conn, params=(target, selected_network, limit))
        bottleneck_row = conn.execute(
            """
            SELECT timestamp, network_name, category, detail
            FROM bottleneck_events
            WHERE target = ? AND network_name = ?
            ORDER BY id DESC LIMIT 1
            """,
            (target, selected_network),
        ).fetchone()
    conn.close()

    latest_bottleneck = None
    if bottleneck_row:
        latest_bottleneck = {
            "timestamp": bottleneck_row[0],
            "network_name": bottleneck_row[1],
            "category": bottleneck_row[2],
            "detail": bottleneck_row[3],
        }

    # Urutkan dari yang terlama ke terbaru untuk grafik time-series.
    df = df.iloc[::-1].reset_index(drop=True)
    return {
        "target": target,
        "network_name": selected_network,
        "latest": df.iloc[-1].to_dict() if not df.empty else None,
        "latest_bottleneck": latest_bottleneck,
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
def trigger_training(network: str | None = None):
    selected_network = (
        get_current_network_name() if not network or network == "active" else network
    )
    result = train_ml_model(network_name=selected_network)
    if result.get("status") != "trained":
        raise HTTPException(status_code=400, detail=result.get("message", "Training gagal."))
    return result