import argparse
import json
import os
import time
import urllib.error
import urllib.request


def load_env_file(env_path: str = ".env") -> None:
    """Muat variabel dari file .env ke os.environ tanpa menimpa env yang sudah ada."""
    if not os.path.exists(env_path):
        return
    with open(env_path, encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value


def is_high_risk(risk_status: str) -> bool:
    upper = (risk_status or "").upper()
    return "HIGH" in upper or "RAWAN" in upper


def send_discord_webhook(webhook_url: str, content: str) -> bool:
    payload = json.dumps({"content": content}).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "isp-local-telemetry-predictor/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            return 200 <= resp.status < 300
    except (urllib.error.URLError, TimeoutError) as err:
        print(f"[Discord] Gagal mengirim notifikasi: {err}")
        return False


class DiscordNotifier:
    """Kirim peringatan Discord saat status berubah menjadi HIGH RISK dengan jeda cooldown."""

    def __init__(self, env_path: str = ".env") -> None:
        load_env_file(env_path)
        self.webhook_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
        self.cooldown_seconds = int(os.environ.get("ALERT_COOLDOWN_SECONDS", "300"))
        self._state: dict[tuple[str, str], dict] = {}

    def notify_if_needed(
        self,
        network_name: str,
        target: str,
        avg_ping: float,
        jitter: float,
        loss: float,
        risk_status: str,
        bottleneck_source: dict | None = None,
    ) -> bool:
        if not self.webhook_url:
            return False

        key = (network_name, target)
        prev = self._state.get(key, {"in_alert": False, "last_sent": 0.0})
        now_ts = time.time()
        high_risk = is_high_risk(risk_status)

        if high_risk:
            cooldown_elapsed = (now_ts - prev["last_sent"]) >= self.cooldown_seconds
            if not prev["in_alert"] or cooldown_elapsed:
                source_line = ""
                if bottleneck_source:
                    source_line = (
                        f"\nSumber Gangguan: **{bottleneck_source.get('category')}**\n"
                        f"Detail: {bottleneck_source.get('detail')}"
                    )
                msg = (
                    f"**[ALERT JARINGAN] {risk_status}**\n"
                    f"Jaringan: `{network_name}` | Target: `{target}`\n"
                    f"Ping: `{avg_ping:.2f} ms` | Jitter: `{jitter:.2f} ms` | Packet Loss: `{loss:.1f}%`"
                    f"{source_line}"
                )
                sent = send_discord_webhook(self.webhook_url, msg)
                if sent:
                    self._state[key] = {"in_alert": True, "last_sent": now_ts}
                return sent
            return False

        if prev["in_alert"]:
            msg = (
                f"**[PULIH] {risk_status}**\n"
                f"Jaringan: `{network_name}` | Target: `{target}` kembali stabil "
                f"(Ping `{avg_ping:.2f} ms`, Jitter `{jitter:.2f} ms`, Loss `{loss:.1f}%`)."
            )
            sent = send_discord_webhook(self.webhook_url, msg)
            self._state[key] = {"in_alert": False, "last_sent": prev["last_sent"]}
            return sent

        return False


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Uji kirim notifikasi Discord Webhook.")
    parser.add_argument("--test", action="store_true", help="Kirim pesan uji coba ke Discord.")
    args = parser.parse_args()
    if args.test:
        load_env_file(".env")
        url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
        if not url:
            print("DISCORD_WEBHOOK_URL belum diisi di file .env.")
        else:
            ok = send_discord_webhook(
                url,
                "**[UJI COBA]** Notifikasi ISP Local Telemetry & Lag Predictor terhubung.",
            )
            print("Berhasil mengirim pesan uji coba ke Discord." if ok else "Gagal mengirim pesan.")
