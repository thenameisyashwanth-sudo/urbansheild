"""
Emergency corridor & Safe Travel routing:
OSRM driving routes with real street names and live congestion/incident route scoring.
"""
import math
import random
from typing import List, Dict, Any

import httpx

HOSPITALS = [
    {"name": "Victoria Hospital", "lat": 12.9589, "lng": 77.5865},
    {"name": "Manipal Hospital", "lat": 12.9342, "lng": 77.6102},
    {"name": "Fortis Bannerghatta", "lat": 12.8776, "lng": 77.5972},
]

SPAWN_POINTS = [
    {"name": "Silk Board", "lat": 12.9172, "lng": 77.6233},
    {"name": "Whitefield", "lat": 12.9698, "lng": 77.7499},
    {"name": "Koramangala", "lat": 12.9352, "lng": 77.6245},
    {"name": "Indiranagar", "lat": 12.9789, "lng": 77.6402},
    {"name": "Hebbal", "lat": 13.0352, "lng": 77.5933},
    {"name": "MG Road", "lat": 12.9716, "lng": 77.5963},
]


def _extract_osrm_road_names(route_obj: Dict[str, Any]) -> List[str]:
    names: List[str] = []
    for leg in route_obj.get("legs", []):
        for step in leg.get("steps", []):
            name = (step.get("name") or "").strip()
            if name and name not in names:
                names.append(name)
            if len(names) >= 6:
                return names
    return names or ["Bengaluru Arterial Corridor"]


def match_corridors_near_route(
    route_coords: List[List[float]],
    segments: List[Dict[str, Any]],
    threshold_deg: float = 0.015,
) -> set:
    """Identify road segment IDs close to a route polyline."""
    if not route_coords:
        return set()
    matched = set()
    sample = route_coords[:: max(1, len(route_coords) // 25)]
    for seg in segments:
        mid_lat = (seg["lat_start"] + seg["lat_end"]) / 2
        mid_lng = (seg["lng_start"] + seg["lng_end"]) / 2
        for pt in sample:
            if abs(pt[0] - mid_lat) <= threshold_deg and abs(pt[1] - mid_lng) <= threshold_deg:
                sid = seg.get("id") or seg.get("segment_id")
                if sid is not None:
                    matched.add(sid)
                break
    return matched


def score_route_against_traffic(
    coords: List[List[float]],
    base_duration_sec: float,
    segment_stats: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Add real congestion + incident delay penalty based on live corridor states along the route."""
    hit_ids = match_corridors_near_route(coords, segment_stats, threshold_deg=0.014)
    delay_sec = 0.0
    incidents_hit = []
    for seg in segment_stats:
        if seg["segment_id"] not in hit_ids:
            continue
        cong = seg.get("congestion_index", 0)
        if cong >= 0.6:
            delay_sec += 180
        elif cong >= 0.3:
            delay_sec += 75
        if seg.get("incident"):
            delay_sec += 300
            incidents_hit.append(seg["incident"])
    return {
        "congestion_delay_seconds": round(delay_sec),
        "effective_duration_seconds": round(base_duration_sec + delay_sec),
        "incident_warnings": incidents_hit,
    }


async def get_route_osrm(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    alternatives: bool = False,
    segment_stats: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    """Fetch route(s) from OSRM with real road names and congestion-aware scoring."""
    url = (
        "https://router.project-osrm.org/route/v1/driving/"
        f"{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
        f"?overview=full&geometries=geojson&steps=true&alternatives={'true' if alternatives else 'false'}"
    )
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(url)
            data = r.json()
        if data.get("code") != "Ok" or not data.get("routes"):
            return _fallback_route(origin_lat, origin_lng, dest_lat, dest_lng, segment_stats)

        routes = data["routes"]
        primary = routes[0]
        coords = [[c[1], c[0]] for c in primary.get("geometry", {}).get("coordinates", [])]
        base_dur = primary.get("duration", 600)
        result: Dict[str, Any] = {
            "coordinates": coords,
            "duration_seconds": base_dur,
            "distance_meters": primary.get("distance", 5000),
            "road_names": _extract_osrm_road_names(primary),
        }
        if segment_stats:
            result.update(score_route_against_traffic(coords, base_dur, segment_stats))

        if alternatives and len(routes) > 1:
            alt = routes[1]
            alt_coords = [[c[1], c[0]] for c in alt.get("geometry", {}).get("coordinates", [])]
            alt_dur = alt.get("duration", 660)
            alt_obj: Dict[str, Any] = {
                "coordinates": alt_coords,
                "duration_seconds": alt_dur,
                "distance_meters": alt.get("distance", 5400),
                "road_names": _extract_osrm_road_names(alt),
            }
            if segment_stats:
                alt_obj.update(score_route_against_traffic(alt_coords, alt_dur, segment_stats))
            result["alternative"] = alt_obj

            p_eff = result.get("effective_duration_seconds", base_dur)
            a_eff = alt_obj.get("effective_duration_seconds", alt_dur)
            result["recommended_choice"] = "alternative" if a_eff + 30 < p_eff else "primary"
        else:
            result["recommended_choice"] = "primary"
        return result
    except Exception:
        return _fallback_route(origin_lat, origin_lng, dest_lat, dest_lng, segment_stats)


def _fallback_route(
    olat: float,
    olng: float,
    dlat: float,
    dlng: float,
    segment_stats: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    d = math.sqrt((dlat - olat) ** 2 + (dlng - olng) ** 2) * 111 * 1000
    duration_sec = max(120.0, (d / 1000) / 35 * 3600)
    steps = 20
    coords = [
        [olat + (dlat - olat) * i / steps, olng + (dlng - olng) * i / steps]
        for i in range(steps + 1)
    ]
    res: Dict[str, Any] = {
        "coordinates": coords,
        "duration_seconds": duration_sec,
        "distance_meters": max(500.0, d),
        "road_names": ["Primary Corridor", "Approach Road"],
        "recommended_choice": "primary",
    }
    if segment_stats:
        res.update(score_route_against_traffic(coords, duration_sec, segment_stats))
    return res


def pick_ambulance_origin_destination() -> tuple:
    origin = random.choice(SPAWN_POINTS)
    dest = random.choice(HOSPITALS)
    return (
        {"name": origin["name"], "lat": origin["lat"], "lng": origin["lng"]},
        {"name": dest["name"], "lat": dest["lat"], "lng": dest["lng"]},
    )


def get_hospitals() -> List[Dict]:
    return list(HOSPITALS)
