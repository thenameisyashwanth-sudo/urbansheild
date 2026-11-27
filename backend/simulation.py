"""
Vehicle and traffic simulation for Bengaluru.
Supports traffic scenarios (normal, peak_hour, monsoon) and live road incidents.
"""
import random
from datetime import datetime
from typing import List, Dict, Any, Optional

# Bengaluru road segments with realistic coordinates and baseline congestion weights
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

# Vehicle type distribution: 35% bike, 30% car, 15% auto, 10% truck, 8% bus, 2% ambulance
VEHICLE_WEIGHTS = [
    ("bike", 35),
    ("car", 30),
    ("auto", 15),
    ("truck", 10),
    ("bus", 8),
    ("ambulance", 2),
]

SCENARIOS = {
    "normal": {"label": "Normal Traffic", "count_range": (140, 190), "speed_factor": (0.35, 0.9)},
    "peak_hour": {"label": "Peak Hour Rush", "count_range": (240, 310), "speed_factor": (0.15, 0.55)},
    "monsoon": {"label": "Monsoon Slowdown", "count_range": (180, 240), "speed_factor": (0.12, 0.45)},
}

# Current active simulation state (mutated by scenario endpoints)
_current_scenario = "normal"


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
    """t in [0,1] along segment."""
    lat = seg["lat_start"] + t * (seg["lat_end"] - seg["lat_start"])
    lng = seg["lng_start"] + t * (seg["lng_end"] - seg["lng_start"])
    return (lat, lng)


def generate_vehicles(
    count: Optional[int] = None,
    incident_segment_ids: Optional[set] = None,
    scenario: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Generate simulated vehicles weighted by corridor demand, scenario, and active incidents."""
    cfg = SCENARIOS.get(scenario or _current_scenario, SCENARIOS["normal"])
    lo, hi = cfg["count_range"]
    n = count if count is not None else random.randint(lo, hi)
    spd_lo, spd_hi = cfg["speed_factor"]
    blocked = incident_segment_ids or set()

    seg_weights = [
        seg["base_weight"] * (1.8 if seg["id"] in blocked else 1.0)
        for seg in ROAD_SEGMENTS
    ]

    out = []
    now_ts = datetime.utcnow().timestamp()
    now_iso = datetime.utcnow().isoformat() + "Z"
    for i in range(n):
        seg = random.choices(ROAD_SEGMENTS, weights=seg_weights, k=1)[0]
        t = random.uniform(0, 1)
        lat, lng = _interpolate(seg, t)
        vtype = _weighted_choice()
        max_speed = seg["max_speed_kmh"]
        # Incidents drastically slow traffic on that corridor
        factor = random.uniform(0.08, 0.25) if seg["id"] in blocked else random.uniform(spd_lo, spd_hi)
        speed = max(4.0, max_speed * factor) if max_speed else 25.0
        out.append({
            "id": f"v_{i}_{now_ts}",
            "type": vtype,
            "segment_id": seg["id"],
            "segment_name": seg["name"],
            "lat": round(lat, 6),
            "lng": round(lng, 6),
            "speed_kmh": round(speed, 1),
            "timestamp": now_iso,
        })
    return out


def get_road_segments() -> List[Dict]:
    return list(ROAD_SEGMENTS)
