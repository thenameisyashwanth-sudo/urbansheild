"""
Emergency corridor & Safe Travel routing: OSRM driving routes with real street names & alternate routes.
"""
import math
import random
from typing import List, Dict, Any

import httpx

# Fixed hospital locations in Bengaluru
HOSPITALS = [
    {"name": "Victoria Hospital", "lat": 12.9589, "lng": 77.5865},
    {"name": "Manipal Hospital", "lat": 12.9342, "lng": 77.6102},
    {"name": "Fortis Bannerghatta", "lat": 12.8776, "lng": 77.5972},
]

# Possible spawn points (area names)
SPAWN_POINTS = [
    {"name": "Silk Board", "lat": 12.9172, "lng": 77.6233},
    {"name": "Whitefield", "lat": 12.9698, "lng": 77.7499},
    {"name": "Koramangala", "lat": 12.9352, "lng": 77.6245},
    {"name": "Indiranagar", "lat": 12.9789, "lng": 77.6402},
    {"name": "Hebbal", "lat": 13.0352, "lng": 77.5933},
    {"name": "MG Road", "lat": 12.9716, "lng": 77.5963},
]


def _extract_osrm_road_names(route_obj: Dict[str, Any]) -> List[str]:
    """Extract deduplicated ordered street names from OSRM step metadata."""
    names: List[str] = []
    for leg in route_obj.get("legs", []):
        for step in leg.get("steps", []):
            name = (step.get("name") or "").strip()
            if name and name not in names:
                names.append(name)
            if len(names) >= 6:
                return names
    return names or ["Bengaluru Arterial Corridor"]


async def get_route_osrm(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    alternatives: bool = False,
) -> Dict[str, Any]:
    """Fetch route (and optional alternative) from OSRM with real road names."""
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
            return _fallback_route(origin_lat, origin_lng, dest_lat, dest_lng)

        routes = data["routes"]
        primary = routes[0]
        coords = [[c[1], c[0]] for c in primary.get("geometry", {}).get("coordinates", [])]
        result: Dict[str, Any] = {
            "coordinates": coords,
            "duration_seconds": primary.get("duration", 600),
            "distance_meters": primary.get("distance", 5000),
            "road_names": _extract_osrm_road_names(primary),
        }
        if alternatives and len(routes) > 1:
            alt = routes[1]
            result["alternative"] = {
                "coordinates": [[c[1], c[0]] for c in alt.get("geometry", {}).get("coordinates", [])],
                "duration_seconds": alt.get("duration", 660),
                "distance_meters": alt.get("distance", 5400),
                "road_names": _extract_osrm_road_names(alt),
            }
        return result
    except Exception:
        return _fallback_route(origin_lat, origin_lng, dest_lat, dest_lng)


def _fallback_route(olat: float, olng: float, dlat: float, dlng: float) -> Dict[str, Any]:
    """Straight-line fallback with mock duration when OSRM is unreachable."""
    d = math.sqrt((dlat - olat) ** 2 + (dlng - olng) ** 2) * 111 * 1000
    duration_sec = (d / 1000) / 35 * 3600
    steps = 20
    coords = [
        [olat + (dlat - olat) * i / steps, olng + (dlng - olng) * i / steps]
        for i in range(steps + 1)
    ]
    return {
        "coordinates": coords,
        "duration_seconds": max(120, duration_sec),
        "distance_meters": max(500, d),
        "road_names": ["Primary Corridor", "Hospital Approach Road"],
    }


def match_corridors_near_route(route_coords: List[List[float]], segments: List[Dict[str, Any]], threshold_deg: float = 0.015) -> set:
    """Identify road segment IDs close to an ambulance route for Green-Wave preemption."""
    if not route_coords:
        return set()
    matched = set()
    sample = route_coords[:: max(1, len(route_coords) // 25)]
    for seg in segments:
        mid_lat = (seg["lat_start"] + seg["lat_end"]) / 2
        mid_lng = (seg["lng_start"] + seg["lng_end"]) / 2
        for pt in sample:
            if abs(pt[0] - mid_lat) <= threshold_deg and abs(pt[1] - mid_lng) <= threshold_deg:
                matched.add(seg["id"])
                break
    return matched


def pick_ambulance_origin_destination() -> tuple:
    """Random origin from SPAWN_POINTS, random hospital as destination."""
    origin = random.choice(SPAWN_POINTS)
    dest = random.choice(HOSPITALS)
    return (
        {"name": origin["name"], "lat": origin["lat"], "lng": origin["lng"]},
        {"name": dest["name"], "lat": dest["lat"], "lng": dest["lng"]},
    )


def get_hospitals() -> List[Dict]:
    return list(HOSPITALS)
