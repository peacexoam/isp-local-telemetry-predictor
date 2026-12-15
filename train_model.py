import sqlite3
import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report

DB_PATH = "network_telemetry.db"
MODEL_PATH = "isp_degradation_model.pkl"
FEATURE_COLS = [
    "hour",
    "day_of_week",
    "avg_ping_ms",
    "jitter_ms",
    "packet_loss_pct",
    "rolling_ping_mean",
    "rolling_jitter_max",
    "ping_trend",
]


def build_dataset(db_path: str = DB_PATH) -> pd.DataFrame:
    """Bangun fitur rolling dan label target objektif 1 menit ke depan."""
    conn = sqlite3.connect(db_path)
    df = pd.read_sql_query(
        """
        SELECT id, timestamp, hour, day_of_week, target,
               avg_ping_ms, jitter_ms, packet_loss_pct
        FROM telemetry
        ORDER BY target, id ASC
        """,
        conn,
    )
    conn.close()

    if df.empty:
        return df

    frames = []
    for _, group in df.groupby("target", sort=False):
        g = group.copy()

        # Samakan perhitungan rolling window 5 sampel terakhir dengan network_agent.py.
        prev_ping_mean = g["avg_ping_ms"].shift(1).rolling(5, min_periods=1).mean()
        g["rolling_ping_mean"] = prev_ping_mean.fillna(g["avg_ping_ms"])
        g["rolling_jitter_max"] = g["jitter_ms"].rolling(6, min_periods=1).max()
        g["ping_trend"] = g["avg_ping_ms"] - g["rolling_ping_mean"]

        next_ping = g["avg_ping_ms"].shift(-1)
        next_jitter = g["jitter_ms"].shift(-1)
        next_loss = g["packet_loss_pct"].shift(-1)
        next_ping_jump = next_ping - g["rolling_ping_mean"]

        # Label 1 jika siklus berikutnya mengalami loss, jitter tinggi, atau lonjakan ping.
        g["target_lag"] = (
            (next_loss > 2.0) | (next_jitter > 25.0) | (next_ping_jump > 30.0)
        ).astype(int)

        # Baris terakhir tiap target tidak punya nilai siklus berikutnya.
        g = g.iloc[:-1]
        frames.append(g)

    if not frames:
        return pd.DataFrame()
    return pd.concat(frames, ignore_index=True).sort_values("id").reset_index(drop=True)


def train():
    dataset = build_dataset(DB_PATH)
    if len(dataset) < 30:
        print(f"Data belum cukup untuk training ({len(dataset)} baris). Kumpulkan minimal 30 baris.")
        return

    y = dataset["target_lag"]
    if y.nunique() < 2:
        print("Label hanya memiliki 1 kelas (belum ada variasi kondisi normal dan rawan lag).")
        return

    X = dataset[FEATURE_COLS]

    # Split kronologis 80/20 agar data masa depan tidak bocor ke data latih.
    split_idx = int(len(dataset) * 0.8)
    X_train, X_test = X.iloc[:split_idx], X.iloc[split_idx:]
    y_train, y_test = y.iloc[:split_idx], y.iloc[split_idx:]

    eval_model = RandomForestClassifier(
        n_estimators=150,
        max_depth=8,
        class_weight="balanced",
        random_state=42,
    )
    eval_model.fit(X_train, y_train)
    y_pred = eval_model.predict(X_test)

    print(f"Total sampel berlabel : {len(dataset)}")
    print(f"Distribusi label      : Normal={int((y == 0).sum())}, Rawan Lag={int((y == 1).sum())}")
    print("\nEvaluasi pada 20% data terbaru:")
    print(classification_report(y_test, y_pred, target_names=["Normal", "Rawan Lag"], zero_division=0))

    # Latih ulang pada seluruh dataset sebelum menyimpan model produksi.
    final_model = RandomForestClassifier(
        n_estimators=150,
        max_depth=8,
        class_weight="balanced",
        random_state=42,
    )
    final_model.fit(X, y)
    joblib.dump(final_model, MODEL_PATH)
    print(f"Model disimpan ke {MODEL_PATH}.")


if __name__ == "__main__":
    train()
