"""
Persistent flowing vehicle simulation for Bengaluru.
Maintains vehicle state across ticks so vehicles move smoothly along road segments
instead of teleporting randomly, reacting to scenarios, incidents, and signal phases.
"""
import random
import time
from datetime import datetime
from typing import List, Dict, Any, Optional

ROAD_SEGMENTS = [
    {"id": 1, "name": "MG Road", "capacity": 55, "max_speed_kmh": 40, "base_weight": 1.3, "lat_start": 12.9756, "lng_start": 77.6063, "lat_end": 12.9716, "lng_end": 77.5963},
    {"id": 2, "name": "Outer Ring Road - Marathahalli", "capacity": 65, "max_speed_kmh": 50, "base_weight": 1.8, "lat_start": 12.9594, "lng_start": 77.6972, "lat_end": 12.9694, "lng_end": 77.6872},
    {"id": 3, "name": "Silk Board Junction", "capacity": 50, "max_speed_kmh": 30, "base_weight": 2.2, "lat_start": 12.9172, "lng_start": 77.6233, "lat_end": 12.9182, "lng_end": 77.6243},
    {"id": 4, "name": "Whitefield Main Road", "capacity": 50, "max_speed_kmh": 45, "base_weight": 1.4, "lat_start": 12.9698, "lng_start": 77.7499, "lat_end": 12.9598, "lng_end": 77.7399},
    {"id": 5, "name": "Koramangala 80 Feet Road", "capacity": 45, "max_speed_kmh": 35, "base_weight": 1.2, "lat_start": 12.9352, "lng_start": 77.6245, "lat_end": 12.9452, "lng_end": 77.6145},
    {"id": 6, "name": "Indiranagar 100 Feet Road", "capacity": 45, "max_speed_kmh": 40, "base_weight": 1.1, "lat_start": 12.9789, "lng_start": 77.6402, "lat_end": 12.9689, "lng_end": 77.6502},
    {"id": 7, "name": "Hebbal Flyover", "capacity": 60, "max_speed_kmh": 50, "base_weight": 1.6, "lat_start": 13.0352, "lng_start": 77.5933, "lat_end": 13.0252, "lng_end": 77.6033},
    {"id": 8, "name": "Bannerghatta Road", "capacity": 50, "max_speed_kmh": 45, "base_weight": 1.0, "lat_start": 12.8854, "lng_start": 77.5972, "lat_end": 12.8954, "lng_end": 77.5872},
    {"id": 9, "name": "KR Puram - Tin Factory", "capacity": 55, "max_speed_kmh": 40, "base_weight": 1.9, "lat_start": 13.0123, "lng_start": 77.6987, "lat_end": 13.0023, "lng_end": 77.6887},
    {"id": 10, "name": "Jayanagar 4th Block", "capacity": 40, "max_speed_kmh": 30, "base_weight": 0.9, "lat_start": 12.9256, "lng_start": 77.5934, "lat_end": 12.9156, "lng_end": 77.6034},
]

VEHICLE_WEIGHTS = [
    ("bike", 35),
    ("car", 30),
    ("auto", 15),
    ("truck", 10),
    ("bus", 8),
    ("ambulance", 2),
]

SCENARIOS = {
    "normal": {"label": "Normal Traffic", "target_count": 160, "speed_factor": (0.4, 0.9)},
    "peak_hour": {"label": "Peak Hour Rush", "target_count": 260, "speed_factor": (0.15, 0.55)},
    "monsoon": {"label": "Monsoon Slowdown", "target_count": 200, "speed_factor": (0.12, 0.45)},
}

_current_scenario = "normal"
_vehicles_state: List[Dict[str, Any]] = []
_next_vehicle_seq = 1
_last_advance_ts = time.monotonic()


def get_scenario() -> str:
    return _current_scenario


def set_scenario(scenario: str) -> str:
    global _current_scenario
    if scenario not in SCENARIOS:
        raise ValueError(f"Invalid scenario: {scenario}")
    _current_scenario = scenario
    return _current_scenario


def _weighted_choice() -> str:
    total = sum(w for _, w in VEHICLE_WEIGHTS)
    r = random.uniform(0, total)
    for vtype, w in VEHICLE_WEIGHTS:
        r -= w
        if r <= 0:
            return vtype
    return "car"


def _interpolate(seg: Dict, t: float) -> tuple:
    lat = seg["lat_start"] + t * (seg["lat_end"] - seg["lat_start"])
    lng = seg["lng_start"] + t * (seg["lng_end"] - seg["lng_start"])
    return (lat, lng)


def _spawn_vehicle(seg: Dict, spd_lo: float, spd_hi: float) -> Dict[str, Any]:
    global _next_vehicle_seq
    vid = f"veh_{_next_vehicle_seq}"
    _next_vehicle_seq += 1
    max_speed = seg["max_speed_kmh"]
    speed = max(5.0, max_speed * random.uniform(spd_lo, spd_hi))
    return {
        "id": vid,
        "type": _weighted_choice(),
        "segment_id": seg["id"],
        "segment_name": seg["name"],
        "t": random.uniform(0.0, 1.0),
        "dir": random.choice([-1, 1]),
        "speed_kmh": round(speed, 1),
    }


def generate_vehicles(
    count: Optional[int] = None,
    incident_segment_ids: Optional[set] = None,
    scenario: Optional[str] = None,
    signal_overrides: Optional[Dict[int, str]] = None,
) -> List[Dict[str, Any]]:
    """Advance persistent vehicles smoothly along corridors and return snapshot coordinates."""
    global _last_advance_ts
    cfg = SCENARIOS.get(scenario or _current_scenario, SCENARIOS["normal"])
    target = count if count is not None else cfg["target_count"]
    spd_lo, spd_hi = cfg["speed_factor"]
    blocked = incident_segment_ids or set()
    overrides = signal_overrides or {}

    now_mono = time.monotonic()
    dt = max(0.5, min(6.0, now_mono - _last_advance_ts))
    _last_advance_ts = now_mono

    seg_by_id = {s["id"]: s for s in ROAD_SEGMENTS}
    seg_weights = [seg["base_weight"] for seg in ROAD_SEGMENTS]

    # Adjust fleet size to match target smoothly
    while len(_vehicles_state) < target:
        seg = random.choices(ROAD_SEGMENTS, weights=seg_weights, k=1)[0]
        _vehicles_state.append(_spawn_vehicle(seg, spd_lo, spd_hi))
    if len(_vehicles_state) > target:
        del _vehicles_state[target:]

    now_iso = datetime.utcnow().isoformat() + "Z"
    out = []
    for v in _vehicles_state:
        seg = seg_by_id.get(v["segment_id"], ROAD_SEGMENTS[0])
        sid = seg["id"]
        is_inc = sid in blocked
        is_red = overrides.get(sid) == "force_red"

        if is_inc:
            target_speed = max(4.0, seg["max_speed_kmh"] * random.uniform(0.08, 0.22))
        elif is_red:
            target_speed = max(3.0, seg["max_speed_kmh"] * 0.1)
        else:
            target_speed = max(6.0, seg["max_speed_kmh"] * random.uniform(spd_lo, spd_hi))

        # Smooth acceleration/deceleration
        v["speed_kmh"] = round(v["speed_kmh"] * 0.6 + target_speed * 0.4, 1)

        # Advance t along ~1.5km segment
        step = (v["speed_kmh"] / 3600.0) * dt / 1.5
        v["t"] += v["dir"] * step
        if v["t"] > 1.0:
            v["t"] = 1.0 - (v["t"] - 1.0)
            v["dir"] = -1
        elif v["t"] < 0.0:
            v["t"] = -v["t"]
            v["dir"] = 1

        lat, lng = _interpolate(seg, v["t"])
        out.append({
            "id": v["id"],
            "type": v["type"],
            "segment_id": sid,
            "segment_name": seg["name"],
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "speed_kmh": v["speed_kmh"],
            "timestamp": now_iso,
        })
    return out


def get_road_segments() -> List[Dict]:
    return list(ROAD_SEGMENTS)
