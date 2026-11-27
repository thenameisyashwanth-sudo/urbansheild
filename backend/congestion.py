"""
Congestion index, live signal phase simulation, operator signal overrides,
Green-Wave preemption, and PCU-weighted signal recommendations.
"""
import time
from typing import List, Dict, Any, Optional

from simulation import get_road_segments


def congestion_index(vehicle_count: int, capacity: int, avg_speed: float, max_speed: float) -> float:
    """congestion_index = (vehicle_count / capacity) * (1 - avg_speed/max_speed), clamped to [0, 1]."""
    if capacity <= 0 or max_speed <= 0:
        return 0.0
    utilization = vehicle_count / capacity
    speed_factor = max(0.05, 1 - (avg_speed / max_speed))
    return round(min(1.0, utilization * speed_factor), 4)


def segment_color(index: float) -> str:
    """Green (<0.3), Yellow (0.3-0.6), Red (>0.6)."""
    if index < 0.3:
        return "green"
    if index <= 0.6:
        return "yellow"
    return "red"


def recommended_green_time(
    bike_count: int, car_count: int, auto_count: int,
    truck_count: int, bus_count: int, ambulance_count: int,
    total_vehicles: int,
) -> float:
    """Weighted green signal duration based on PCU (Passenger Car Unit) vehicle mix."""
    if total_vehicles <= 0:
        return 30.0
    weighted = (
        bike_count * 2 + car_count * 4 + auto_count * 3
        + truck_count * 9 + bus_count * 7 + ambulance_count * 8
    )
    return round((weighted / total_vehicles) * 10, 1)


def _signal_phase_for_segment(
    seg_id: int,
    green_seconds: float,
    green_wave: bool,
    override_mode: str = "auto",
) -> Dict[str, Any]:
    """Compute live signal phase respecting Green-Wave preemption > Operator Override > Adaptive cycle."""
    if green_wave:
        return {"phase": "GREEN", "phase_seconds_left": 45, "green_wave": True, "override": override_mode}
    if override_mode == "force_green":
        return {"phase": "GREEN", "phase_seconds_left": 99, "green_wave": False, "override": "force_green"}
    if override_mode == "force_red":
        return {"phase": "RED", "phase_seconds_left": 99, "green_wave": False, "override": "force_red"}

    cycle_green = max(20, min(60, int(round(green_seconds))))
    cycle_yellow = 4
    cycle_red = 30
    total = cycle_green + cycle_yellow + cycle_red
    t = int(time.time() + seg_id * 17) % total
    if t < cycle_green:
        return {"phase": "GREEN", "phase_seconds_left": cycle_green - t, "green_wave": False, "override": "auto"}
    if t < cycle_green + cycle_yellow:
        return {"phase": "YELLOW", "phase_seconds_left": cycle_green + cycle_yellow - t, "green_wave": False, "override": "auto"}
    return {"phase": "RED", "phase_seconds_left": total - t, "green_wave": False, "override": "auto"}


def compute_segment_stats(
    vehicles: List[Dict[str, Any]],
    active_incidents: Optional[Dict[int, Dict[str, Any]]] = None,
    green_wave_segment_ids: Optional[set] = None,
    signal_overrides: Optional[Dict[int, str]] = None,
) -> List[Dict[str, Any]]:
    """Aggregate vehicles by segment and compute congestion, incident impact, and signal state."""
    segments = get_road_segments()
    incidents_map = active_incidents or {}
    gw_ids = green_wave_segment_ids or set()
    overrides = signal_overrides or {}

    by_seg: Dict[int, List[Dict]] = {s["id"]: [] for s in segments}
    for v in vehicles:
        sid = v.get("segment_id")
        if sid in by_seg:
            by_seg[sid].append(v)

    result = []
    for seg in segments:
        sid = seg["id"]
        vs = by_seg.get(sid, [])
        count = len(vs)
        inc = incidents_map.get(sid)
        effective_capacity = int(seg.get("capacity", 50) * (0.45 if inc else 1.0))
        max_speed = seg.get("max_speed_kmh", 40)
        avg_speed = sum(v.get("speed_kmh", 0) for v in vs) / count if count else max_speed * 0.8
        idx = congestion_index(count, effective_capacity, avg_speed, max_speed)
        if inc:
            idx = max(idx, 0.72)

        bike = sum(1 for v in vs if v.get("type") == "bike")
        car = sum(1 for v in vs if v.get("type") == "car")
        auto = sum(1 for v in vs if v.get("type") == "auto")
        truck = sum(1 for v in vs if v.get("type") == "truck")
        bus = sum(1 for v in vs if v.get("type") == "bus")
        ambulance = sum(1 for v in vs if v.get("type") == "ambulance")
        green = recommended_green_time(bike, car, auto, truck, bus, ambulance, count) if count else 30.0
        if idx >= 0.6:
            green = round(min(75.0, green * 1.25), 1)

        is_gw = sid in gw_ids or ambulance > 0
        override_mode = overrides.get(sid, "auto")
        signal = _signal_phase_for_segment(sid, green, is_gw, override_mode)

        result.append({
            "segment_id": sid,
            "name": seg["name"],
            "lat_start": seg["lat_start"],
            "lng_start": seg["lng_start"],
            "lat_end": seg["lat_end"],
            "lng_end": seg["lng_end"],
            "vehicle_count": count,
            "capacity": effective_capacity,
            "avg_speed_kmh": round(avg_speed, 1),
            "max_speed_kmh": max_speed,
            "congestion_index": idx,
            "color": segment_color(idx),
            "recommended_green_seconds": green,
            "signal_phase": signal["phase"],
            "signal_seconds_left": signal["phase_seconds_left"],
            "signal_override": signal["override"],
            "green_wave": signal["green_wave"],
            "incident": inc,
            "vehicle_mix": {"bike": bike, "car": car, "auto": auto, "truck": truck, "bus": bus, "ambulance": ambulance},
        })
    return result


def top_congested(segment_stats: List[Dict], n: int = 5) -> List[Dict]:
    """Return top N most congested segments."""
    sorted_stats = sorted(segment_stats, key=lambda x: x["congestion_index"], reverse=True)
    return sorted_stats[:n]
