import os
import re
import sqlite3
import subprocess

MODELS_DIR = "models"
LEGACY_NETWORK_NAME = "Lokasi Sebelumnya"


def get_current_network_name() -> str:
    """Deteksi nama profil jaringan aktif (Wi-Fi SSID atau profil LAN Windows)."""
    if os.name != "nt":
        return "default"

    try:
        proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "Get-NetConnectionProfile | Select-Object -First 1 -ExpandProperty Name",
            ],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        name = proc.stdout.strip()
        if name and name.lower() not in {"unidentified network", "network"}:
            return name
    except Exception:
        pass

    try:
        proc = subprocess.run(
            ["netsh", "wlan", "show", "interfaces"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        for line in proc.stdout.splitlines():
            if "SSID" in line and "BSSID" not in line and ":" in line:
                ssid = line.split(":", 1)[1].strip()
                if ssid:
                    return ssid
    except Exception:
        pass

    return "default"


def sanitize_profile_slug(network_name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", network_name.lower()).strip("_")
    return slug or "default"


def get_model_path(network_name: str) -> str:
    slug = sanitize_profile_slug(network_name)
    return os.path.join(MODELS_DIR, f"isp_degradation_{slug}.pkl")


def ensure_telemetry_schema(conn: sqlite3.Connection) -> None:
    """Pastikan tabel telemetry memiliki kolom network_name dan migrasi baris lama."""
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS telemetry (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT,
            hour INTEGER,
            day_of_week INTEGER,
            target TEXT,
            network_name TEXT,
            avg_ping_ms REAL,
            jitter_ms REAL,
            packet_loss_pct REAL,
            predicted_risk TEXT
        )
    """)

    columns = {
        row[1] for row in cursor.execute("PRAGMA table_info(telemetry)").fetchall()
    }
    if "network_name" not in columns:
        cursor.execute("ALTER TABLE telemetry ADD COLUMN network_name TEXT")

    # Baris lama sebelum fitur profil jaringan dipisahkan agar tidak bercampur dengan jaringan baru.
    cursor.execute(
        "UPDATE telemetry SET network_name = ? WHERE network_name IS NULL OR network_name = ''",
        (LEGACY_NETWORK_NAME,),
    )

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS bottleneck_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT,
            network_name TEXT,
            target TEXT,
            category TEXT,
            detail TEXT
        )
    """)
    conn.commit()
