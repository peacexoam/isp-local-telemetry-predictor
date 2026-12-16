from datetime import datetime
import ipaddress
import os
import re
import statistics
import subprocess

CGNAT_NETWORK = ipaddress.ip_network("100.64.0.0/10")
HOP_LINE_RE = re.compile(r"^\s*(\d+)\s+(.*)$")
PROBE_RE = re.compile(r"(<1|\d+(?:\.\d+)?)\s*ms|\*")
IP_RE = re.compile(r"(\d{1,3}(?:\.\d{1,3}){3})\s*$")


def _parse_tracert_line(line: str) -> dict | None:
    match = HOP_LINE_RE.match(line)
    if not match:
        return None

    hop_num = int(match.group(1))
    rest = match.group(2).strip()

    ip_match = IP_RE.search(rest)
    ip_addr = ip_match.group(1) if ip_match else None
    probe_part = rest[: ip_match.start()].strip() if ip_match else rest

    rtts = []
    timeouts = 0
    for token in PROBE_RE.finditer(probe_part):
        val = token.group(1)
        if val is None:
            timeouts += 1
        elif val == "<1":
            rtts.append(0.5)
        else:
            rtts.append(float(val))

    if rtts:
        avg_ms = round(statistics.mean(rtts), 2)
        status = "partial_loss" if timeouts > 0 else "ok"
    else:
        avg_ms = None
        status = "timeout"

    return {
        "hop": hop_num,
        "ip": ip_addr,
        "rtts_ms": rtts,
        "avg_ms": avg_ms,
        "timeouts": timeouts,
        "status": status,
    }


def _classify_segment(hop_num: int, ip_addr: str | None, avg_ms: float | None) -> str:
    if ip_addr is None:
        return "Router Tidak Merespons"

    try:
        addr = ipaddress.ip_address(ip_addr)
    except ValueError:
        return "Routing Eksternal"

    if hop_num == 1:
        return "Wi-Fi / Router Lokal"
    if addr in CGNAT_NETWORK or addr.is_private:
        return "Gateway / Backbone ISP Lokal"
    if avg_ms is not None and avg_ms >= 25.0:
        return "Routing Internasional"
    if hop_num <= 5:
        return "Gateway / Backbone ISP Lokal"
    return "Routing Internasional"


def _summarize_bottleneck(hops: list[dict]) -> dict:
    if not hops:
        return {
            "status": "error",
            "hop": None,
            "segment": None,
            "delta_ms": None,
            "summary": "Tidak ada hop yang berhasil dibaca dari traceroute.",
        }

    # Cari hop dengan lonjakan latensi terbesar dibanding hop responsif sebelumnya.
    worst_jump_hop = None
    worst_delta = 0.0
    for hop in hops:
        delta = hop.get("delta_ms")
        if delta is not None and delta > worst_delta:
            worst_delta = delta
            worst_jump_hop = hop

    timeout_hops = [h for h in hops if h["status"] == "timeout"]
    partial_hops = [h for h in hops if h["status"] == "partial_loss"]

    if worst_jump_hop and worst_delta >= 15.0:
        return {
            "status": "bottleneck",
            "hop": worst_jump_hop["hop"],
            "segment": worst_jump_hop["segment"],
            "delta_ms": worst_delta,
            "summary": (
                f"Lonjakan latensi terbesar terjadi di Hop {worst_jump_hop['hop']} "
                f"({worst_jump_hop['segment']}) sebesar +{worst_delta:.1f} ms."
            ),
        }

    if partial_hops:
        first_loss = partial_hops[0]
        return {
            "status": "warning",
            "hop": first_loss["hop"],
            "segment": first_loss["segment"],
            "delta_ms": first_loss.get("delta_ms"),
            "summary": (
                f"Packet loss parsial terdeteksi di Hop {first_loss['hop']} "
                f"({first_loss['segment']})."
            ),
        }

    if len(timeout_hops) == len(hops):
        return {
            "status": "error",
            "hop": hops[0]["hop"],
            "segment": hops[0]["segment"],
            "delta_ms": None,
            "summary": "Semua hop mengalami timeout. Periksa koneksi lokal atau firewall ICMP.",
        }

    return {
        "status": "optimal",
        "hop": None,
        "segment": None,
        "delta_ms": worst_delta if worst_jump_hop else 0.0,
        "summary": "Rute jaringan stabil tanpa lonjakan latensi signifikan antar hop.",
    }


def classify_bottleneck_source(hops: list[dict]) -> dict:
    """Klasifikasikan sumber gangguan otomatis ke Local Wi-Fi, ISP Core, atau International."""
    if not hops:
        return {
            "category": "Tidak Diketahui",
            "detail": "Tidak ada respons hop dari traceroute ringan.",
        }

    hop1 = hops[0]
    if hop1["status"] == "timeout" or hop1["timeouts"] > 0 or (hop1["avg_ms"] is not None and hop1["avg_ms"] >= 20.0):
        rtt_info = f"{hop1['avg_ms']} ms" if hop1["avg_ms"] is not None else "timeout"
        return {
            "category": "Local Wi-Fi / Router",
            "detail": f"Hop #1 ({hop1['ip'] or 'gateway'}) terganggu ({rtt_info}, loss {hop1['timeouts']}/3).",
        }

    isp_hops = [h for h in hops if 2 <= h["hop"] <= 5]
    for h in isp_hops:
        if h["timeouts"] > 0 and h["status"] == "partial_loss":
            return {
                "category": "ISP Core / Gateway Lokal",
                "detail": f"Hop #1 aman ({hop1['avg_ms']} ms), packet loss mulai di Hop #{h['hop']} ({h['ip']}).",
            }
        if h["delta_ms"] is not None and h["delta_ms"] >= 15.0:
            return {
                "category": "ISP Core / Gateway Lokal",
                "detail": f"Hop #1 aman ({hop1['avg_ms']} ms), lonjakan +{h['delta_ms']} ms di Hop #{h['hop']} ({h['ip']}).",
            }

    intl_hops = [h for h in hops if h["hop"] > 5]
    for h in intl_hops:
        if (h["delta_ms"] is not None and h["delta_ms"] >= 15.0) or h["status"] == "partial_loss":
            return {
                "category": "International Routing / Submarine Cable",
                "detail": f"Jalur lokal/ISP aman, hambatan muncul di Hop #{h['hop']} ({h['ip'] or 'rute internasional'}).",
            }

    return {
        "category": "Stabil / Tidak Terlokalisasi",
        "detail": "Hop awal sampai rute keluar tidak menunjukkan kemacetan signifikan.",
    }


def run_traceroute(host: str, max_hops: int = 18, timeout_ms: int = 800) -> dict:
    """Jalankan traceroute tanpa DNS lookup dan analisis titik kemacetan tiap hop."""
    if os.name == "nt":
        cmd = ["tracert", "-d", "-h", str(max_hops), "-w", str(timeout_ms), host]
    else:
        cmd = ["traceroute", "-n", "-m", str(max_hops), "-w", "1", host]

    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=45,
        check=False,
    )

    hops = []
    prev_avg = None
    for line in proc.stdout.splitlines():
        parsed = _parse_tracert_line(line)
        if not parsed:
            continue

        parsed["segment"] = _classify_segment(parsed["hop"], parsed["ip"], parsed["avg_ms"])
        if parsed["avg_ms"] is not None and prev_avg is not None:
            parsed["delta_ms"] = round(max(0.0, parsed["avg_ms"] - prev_avg), 2)
        elif parsed["avg_ms"] is not None:
            parsed["delta_ms"] = round(parsed["avg_ms"], 2)
        else:
            parsed["delta_ms"] = None

        if parsed["avg_ms"] is not None:
            prev_avg = parsed["avg_ms"]

        hops.append(parsed)

    return {
        "host": host,
        "timestamp": datetime.now().isoformat(),
        "bottleneck": _summarize_bottleneck(hops),
        "source_classification": classify_bottleneck_source(hops),
        "hops": hops,
    }
