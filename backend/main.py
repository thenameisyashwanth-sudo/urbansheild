"""
UrbanShield 2.0 — FastAPI backend.
Separated Citizen & Operator RBAC, flowing vehicles, Green-Wave preemption,
signal overrides, citizen hazard reports, congestion-scored routing, and live analytics.
"""
import asyncio
import json
import os
import random
import re
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from typing import Dict, List, Optional

import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from auth import (
    verify_operator_credentials,
    create_operator_token,
    require_operator,
    get_optional_operator,
    normalize_phone,
    hash_password,
    verify_password,
    hash_otp,
    send_email_otp,
    send_email_message,
    create_citizen_token,
    require_citizen,
)
from models import (
    init_db,
    get_db,
    SessionLocal,
    CitizenUser,
    EmailOTP,
    EmergencyLog,
    AmbulanceVerificationVote,
    SOSEvent,
    Alert,
    DeviationAlert,
    IncidentPoint,
    RoadIncident,
    TrafficSnapshot,
)
from simulation import (
    generate_vehicles,
    get_road_segments,
    ROAD_SEGMENTS,
    SCENARIOS,
    get_scenario,
    set_scenario,
)
from congestion import compute_segment_stats, top_congested
from corridor import (
    get_route_osrm,
    pick_ambulance_origin_destination,
    get_hospitals,
    match_corridors_near_route,
)
from whatsapp import send_whatsapp_to_trusted_contact, format_sos_message, format_deviation_message


# ---------- Pydantic schemas ----------
class OperatorLoginPayload(BaseModel):
    username: str
    password: str


class CitizenSendOtpPayload(BaseModel):
    email: str


class CitizenSignupPayload(BaseModel):
    display_name: str
    email: str
    phone: str
    city: str
    dob: str
    age: Optional[int] = None
    address: Optional[str] = ""
    password: str
    otp_code: str


class CitizenLoginPayload(BaseModel):
    phone: str
    password: str


class SOSPayload(BaseModel):
    user_uid: Optional[str] = None
    lat: float
    lng: float
    user_name: str = "Citizen User"
    emergency_type: str = "Personal Safety"
    blood_type: str = ""
    address: Optional[str] = None
    contact_phone: Optional[str] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None
    include_112: bool = True


class AmbulanceDispatch(BaseModel):
    origin_lat: Optional[float] = None
    origin_lng: Optional[float] = None
    dest_lat: Optional[float] = None
    dest_lng: Optional[float] = None
    hospital_or_provider_name: Optional[str] = None
    vehicle_number: Optional[str] = None


class AmbulanceVerifyVote(BaseModel):
    ambulance_log_id: int
    user_id: str = "anonymous"
    lat: float
    lng: float
    vote: str


class DeviationPayload(BaseModel):
    user_uid: Optional[str] = None
    user_name: str = "Citizen User"
    lat: float
    lng: float
    expected_route: str = "Planned route"
    contact_phone: Optional[str] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None


class RoadIncidentPayload(BaseModel):
    segment_id: int
    kind: str = "accident"
    severity: str = "high"
    description: Optional[str] = None


class CitizenHazardPayload(BaseModel):
    segment_id: int
    kind: str = "accident"
    description: Optional[str] = None
    reported_by: str = "Citizen"


class SignalOverridePayload(BaseModel):
    mode: str  # auto | force_green | force_red


class ScenarioPayload(BaseModel):
    scenario: str


# ---------- WebSocket & Signal State ----------
class ConnectionManager:
    def __init__(self):
        self.connections: List[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.connections.append(ws)

    def disconnect(self, ws: WebSocket):
        if ws in self.connections:
            self.connections.remove(ws)

    async def broadcast(self, data: dict):
        dead = []
        for conn in list(self.connections):
            try:
                await conn.send_json(data)
            except Exception:
                dead.append(conn)
        for conn in dead:
            self.disconnect(conn)


manager = ConnectionManager()
_signal_overrides: Dict[int, str] = {}
_last_snapshot_saved_at: Optional[datetime] = None


def _seed_initial_snapshots():
    db = SessionLocal()
    try:
        if db.query(TrafficSnapshot).count() == 0:
            now = datetime.utcnow()
            for i in range(12, 0, -1):
                t = now - timedelta(minutes=i * 5)
                base_cong = 18.0 + (i % 4) * 6.5 + random.uniform(-2.0, 3.5)
                db.add(TrafficSnapshot(
                    active_vehicles=random.randint(145, 195),
                    avg_congestion_pct=round(base_cong, 1),
                    avg_speed_kmh=round(max(16.0, 36.0 - base_cong * 0.35), 1),
                    top_segment=ROAD_SEGMENTS[i % len(ROAD_SEGMENTS)]["name"],
                    scenario="normal",
                    created_at=t,
                ))
            db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    _seed_initial_snapshots()
    yield


app = FastAPI(title="UrbanShield 2.0 API", lifespan=lifespan)

_cors_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:3000,"
    "https://urbansheild.vercel.app,https://urbansheild-qjjb08tsy-yashwanth-ss-projects-9b1f702d.vercel.app",
)
_cors_list = [o.strip() for o in _cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Operator Auth ----------
@app.post("/api/operator/login")
def operator_login(body: OperatorLoginPayload):
    if not verify_operator_credentials(body.username, body.password):
        raise HTTPException(status_code=401, detail="Invalid operator credentials")
    token = create_operator_token(body.username.strip())
    return {"access_token": token, "username": body.username.strip(), "role": "operator"}


@app.get("/api/operator/me")
def operator_me(claims: dict = Depends(require_operator)):
    return {"username": claims["sub"], "role": "operator"}


# ---------- Citizen Auth (Email OTP Signup + Mobile/Password Login) ----------
def _citizen_response_dict(u: CitizenUser) -> dict:
    return {
        "user": {"uid": u.uid, "email": u.email},
        "profile": {
            "displayName": u.display_name,
            "email": u.email,
            "phone": u.phone,
            "city": u.city,
            "dob": u.dob,
            "age": u.age,
            "address": u.address or "",
            "emailVerified": bool(u.email_verified),
        },
    }


@app.post("/api/citizen/send-otp")
def citizen_send_otp(body: CitizenSendOtpPayload, db: Session = Depends(get_db)):
    email = (body.email or "").strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(400, "Please enter a valid email address")
    if db.query(CitizenUser).filter(CitizenUser.email == email).first():
        raise HTTPException(400, "This email is already registered. Please Sign In instead.")

    # Mark previous unused OTPs for this email as used
    db.query(EmailOTP).filter(EmailOTP.email == email, EmailOTP.used == False).update({"used": True})  # noqa: E712

    code = str(secrets.randbelow(900000) + 100000)
    db.add(EmailOTP(
        email=email,
        otp_hash=hash_otp(email, code),
        expires_at=datetime.utcnow() + timedelta(minutes=10),
        used=False,
    ))
    db.commit()

    sent, mode = send_email_otp(email, code)
    if sent:
        return {"ok": True, "mode": "smtp_sent", "message": f"6-digit verification code sent to {email}."}
    return {
        "ok": True,
        "mode": mode,
        "demo_otp": code,
        "message": "Email server not configured on server — use the verification code shown below.",
    }


@app.post("/api/citizen/signup")
def citizen_signup(body: CitizenSignupPayload, db: Session = Depends(get_db)):
    name = (body.display_name or "").strip()
    city = (body.city or "").strip()
    dob = (body.dob or "").strip()
    email = (body.email or "").strip().lower()
    phone = normalize_phone(body.phone)
    password = body.password or ""
    otp_code = (body.otp_code or "").strip()

    if not name or not city or not dob:
        raise HTTPException(400, "Full name, city, and date of birth are required")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(400, "Valid email address is required")
    if len(re.sub(r"\D", "", phone)) < 10:
        raise HTTPException(400, "Valid mobile number (at least 10 digits) is required")
    if len(password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    if not otp_code:
        raise HTTPException(400, "Email verification OTP is required")

    if db.query(CitizenUser).filter(CitizenUser.phone == phone).first():
        raise HTTPException(400, "Mobile number already registered. Please Sign In.")
    if db.query(CitizenUser).filter(CitizenUser.email == email).first():
        raise HTTPException(400, "Email already registered. Please Sign In.")

    otp_row = (
        db.query(EmailOTP)
        .filter(EmailOTP.email == email, EmailOTP.used == False)  # noqa: E712
        .order_by(EmailOTP.created_at.desc())
        .first()
    )
    if not otp_row or otp_row.expires_at < datetime.utcnow():
        raise HTTPException(400, "OTP expired or not requested. Please click Send OTP again.")
    if otp_row.otp_hash != hash_otp(email, otp_code):
        raise HTTPException(400, "Invalid email OTP code")

    otp_row.used = True
    uid = f"cit_{uuid.uuid4().hex[:12]}"
    user = CitizenUser(
        uid=uid,
        phone=phone,
        email=email,
        email_verified=True,
        password_hash=hash_password(password),
        display_name=name,
        city=city,
        dob=dob,
        age=body.age,
        address=(body.address or "").strip(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_citizen_token(user.uid, user.phone)
    return {"access_token": token, **_citizen_response_dict(user)}


@app.post("/api/citizen/login")
def citizen_login(body: CitizenLoginPayload, db: Session = Depends(get_db)):
    phone = normalize_phone(body.phone)
    if not phone or not body.password:
        raise HTTPException(400, "Mobile number and password are required")
    user = db.query(CitizenUser).filter(CitizenUser.phone == phone).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Invalid mobile number or password")
    token = create_citizen_token(user.uid, user.phone)
    return {"access_token": token, **_citizen_response_dict(user)}


@app.get("/api/citizen/me")
def citizen_me(claims: dict = Depends(require_citizen), db: Session = Depends(get_db)):
    user = db.query(CitizenUser).filter(CitizenUser.uid == claims["sub"]).first()
    if not user:
        raise HTTPException(401, "Citizen account not found")
    return _citizen_response_dict(user)


# ---------- Traffic snapshot ----------
def _get_active_context(db: Session):
    incidents = db.query(RoadIncident).filter(RoadIncident.active == True).all()  # noqa: E712
    inc_map = {
        r.segment_id: {
            "id": r.id,
            "segment_id": r.segment_id,
            "segment_name": r.segment_name,
            "kind": r.kind,
            "severity": r.severity,
            "description": r.description,
            "source": getattr(r, "source", "operator") or "operator",
            "reported_by": getattr(r, "reported_by", None),
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in incidents
    }
    active_amb = db.query(EmergencyLog).filter(
        EmergencyLog.kind == "ambulance",
        EmergencyLog.status == "active",
    ).order_by(EmergencyLog.created_at.desc()).all()

    gw_ids = set()
    for amb in active_amb:
        if amb.route_geojson:
            try:
                coords = json.loads(amb.route_geojson).get("coordinates", [])
                gw_ids |= match_corridors_near_route(coords, ROAD_SEGMENTS)
            except Exception:
                pass
    return inc_map, gw_ids


def get_traffic_snapshot(db: Optional[Session] = None, record_history: bool = False):
    global _last_snapshot_saved_at
    own_db = db is None
    session = db or SessionLocal()
    try:
        inc_map, gw_ids = _get_active_context(session)
        vehicles = generate_vehicles(
            incident_segment_ids=set(inc_map.keys()),
            signal_overrides=_signal_overrides,
        )
        segment_stats = compute_segment_stats(
            vehicles,
            active_incidents=inc_map,
            green_wave_segment_ids=gw_ids,
            signal_overrides=_signal_overrides,
        )
        top5 = top_congested(segment_stats, 5)
        avg_cong = round(
            sum(s["congestion_index"] for s in segment_stats) / max(1, len(segment_stats)) * 100,
            1,
        )
        avg_speed = round(
            sum(s["avg_speed_kmh"] for s in segment_stats) / max(1, len(segment_stats)),
            1,
        )

        if record_history:
            now = datetime.utcnow()
            if _last_snapshot_saved_at is None or (now - _last_snapshot_saved_at).total_seconds() >= 15:
                _last_snapshot_saved_at = now
                session.add(TrafficSnapshot(
                    active_vehicles=len(vehicles),
                    avg_congestion_pct=avg_cong,
                    avg_speed_kmh=avg_speed,
                    top_segment=top5[0]["name"] if top5 else None,
                    scenario=get_scenario(),
                    created_at=now,
                ))
                session.commit()

        return {
            "vehicles": vehicles,
            "segment_stats": segment_stats,
            "top_congested": top5,
            "active_incidents": list(inc_map.values()),
            "green_wave_segment_ids": sorted(gw_ids),
            "scenario": get_scenario(),
            "avg_congestion_pct": avg_cong,
            "avg_speed_kmh": avg_speed,
            "timestamp": datetime.utcnow().isoformat() + "Z",
        }
    finally:
        if own_db:
            session.close()


@app.get("/api/roads")
def roads():
    return get_road_segments()


@app.get("/api/traffic")
def traffic(db: Session = Depends(get_db)):
    return get_traffic_snapshot(db=db, record_history=True)


# ---------- Operator Signal Overrides & Scenario ----------
@app.post("/api/signals/{segment_id}/override")
async def override_signal(
    segment_id: int,
    body: SignalOverridePayload,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    if body.mode not in ("auto", "force_green", "force_red"):
        raise HTTPException(400, "Invalid override mode")
    if not any(s["id"] == segment_id for s in ROAD_SEGMENTS):
        raise HTTPException(404, "Road segment not found")
    if body.mode == "auto":
        _signal_overrides.pop(segment_id, None)
    else:
        _signal_overrides[segment_id] = body.mode
    snap = get_traffic_snapshot(db=db)
    await broadcast_event("traffic", snap)
    return {"segment_id": segment_id, "mode": body.mode, "snapshot": snap}


@app.get("/api/scenario")
def read_scenario():
    return {
        "scenario": get_scenario(),
        "options": [{"id": k, "label": v["label"]} for k, v in SCENARIOS.items()],
    }


@app.post("/api/scenario")
async def update_scenario(
    body: ScenarioPayload,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    try:
        active = set_scenario(body.scenario)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    snap = get_traffic_snapshot(db=db, record_history=True)
    await broadcast_event("traffic", snap)
    return {"scenario": active, "snapshot": snap}


# ---------- Road Incidents & Citizen Hazard Reports ----------
@app.get("/api/incidents/road")
def list_road_incidents(db: Session = Depends(get_db)):
    rows = db.query(RoadIncident).filter(RoadIncident.active == True).order_by(RoadIncident.created_at.desc()).all()  # noqa: E712
    return [
        {
            "id": r.id,
            "segment_id": r.segment_id,
            "segment_name": r.segment_name,
            "kind": r.kind,
            "severity": r.severity,
            "description": r.description,
            "source": r.source,
            "reported_by": r.reported_by,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.post("/api/hazards/report")
async def citizen_report_hazard(body: CitizenHazardPayload, db: Session = Depends(get_db)):
    """Citizen reports a road hazard; queued as pending for Operator verification."""
    seg = next((s for s in ROAD_SEGMENTS if s["id"] == body.segment_id), None)
    if not seg:
        raise HTTPException(404, "Road segment not found")
    inc = RoadIncident(
        segment_id=seg["id"],
        segment_name=seg["name"],
        kind=body.kind,
        severity="high",
        description=body.description or f"Citizen-reported {body.kind} on {seg['name']}",
        source="citizen",
        reported_by=body.reported_by,
        status="pending",
        active=False,
    )
    db.add(inc)
    db.commit()
    db.refresh(inc)
    payload = {
        "id": inc.id,
        "segment_id": inc.segment_id,
        "segment_name": inc.segment_name,
        "kind": inc.kind,
        "description": inc.description,
        "reported_by": inc.reported_by,
        "status": inc.status,
        "created_at": inc.created_at.isoformat() if inc.created_at else None,
    }
    await broadcast_event("hazard_reported", payload)
    return payload


@app.post("/api/incidents/road/{incident_id}/approve")
async def operator_approve_hazard(
    incident_id: int,
    approve: bool = True,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    inc = db.query(RoadIncident).filter(RoadIncident.id == incident_id).first()
    if not inc:
        raise HTTPException(404, "Hazard report not found")
    if approve:
        inc.status = "active"
        inc.active = True
    else:
        inc.status = "resolved"
        inc.active = False
        inc.resolved_at = datetime.utcnow()
    db.commit()
    snap = get_traffic_snapshot(db=db, record_history=True)
    await broadcast_event("traffic", snap)
    await broadcast_event("hazard_updated", {"id": inc.id, "status": inc.status, "active": inc.active})
    return {"id": inc.id, "status": inc.status, "active": inc.active}


@app.post("/api/incidents/road")
async def create_road_incident(
    body: RoadIncidentPayload,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    seg = next((s for s in ROAD_SEGMENTS if s["id"] == body.segment_id), None)
    if not seg:
        raise HTTPException(404, "Road segment not found")

    existing = db.query(RoadIncident).filter(
        RoadIncident.segment_id == body.segment_id,
        RoadIncident.active == True,  # noqa: E712
    ).first()
    if existing:
        existing.kind = body.kind
        existing.severity = body.severity
        existing.description = body.description or f"{body.kind.title()} reported on {seg['name']}"
        db.commit()
        db.refresh(existing)
        inc = existing
    else:
        inc = RoadIncident(
            segment_id=seg["id"],
            segment_name=seg["name"],
            kind=body.kind,
            severity=body.severity,
            description=body.description or f"{body.kind.title()} causing lane blockage on {seg['name']}",
            source="operator",
            status="active",
            active=True,
        )
        db.add(inc)
        db.commit()
        db.refresh(inc)

    snap = get_traffic_snapshot(db=db, record_history=True)
    await broadcast_event("traffic", snap)
    return {
        "id": inc.id,
        "segment_id": inc.segment_id,
        "segment_name": inc.segment_name,
        "kind": inc.kind,
        "severity": inc.severity,
        "description": inc.description,
    }


@app.delete("/api/incidents/road/{segment_id}")
async def clear_road_incident(
    segment_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    rows = db.query(RoadIncident).filter(
        RoadIncident.segment_id == segment_id,
        RoadIncident.active == True,  # noqa: E712
    ).all()
    if not rows:
        raise HTTPException(404, "No active incident on this segment")
    now = datetime.utcnow()
    for r in rows:
        r.active = False
        r.status = "resolved"
        r.resolved_at = now
    db.commit()
    snap = get_traffic_snapshot(db=db, record_history=True)
    await broadcast_event("traffic", snap)
    return {"ok": True, "segment_id": segment_id}


# ---------- WebSocket ----------
@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await manager.connect(ws)
    try:
        while True:
            try:
                data = get_traffic_snapshot(record_history=True)
                await ws.send_json({"type": "traffic", "payload": data})
            except Exception:
                break
            await asyncio.sleep(5)
    except WebSocketDisconnect:
        manager.disconnect(ws)


async def broadcast_event(event_type: str, payload: dict):
    await manager.broadcast({"type": event_type, "payload": payload})


# ---------- Ambulance dispatch & Green-Wave preemption ----------
@app.post("/api/ambulance/dispatch")
async def ambulance_dispatch(
    body: AmbulanceDispatch,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    rand_origin, rand_dest = pick_ambulance_origin_destination()
    origin = (
        {"lat": body.origin_lat, "lng": body.origin_lng, "name": "Selected Origin"}
        if body.origin_lat is not None and body.origin_lng is not None
        else rand_origin
    )
    dest = (
        {"lat": body.dest_lat, "lng": body.dest_lng, "name": "Selected Destination"}
        if body.dest_lat is not None and body.dest_lng is not None
        else rand_dest
    )

    route = await get_route_osrm(origin["lat"], origin["lng"], dest["lat"], dest["lng"])
    eta_min = route["duration_seconds"] / 60
    road_names = route.get("road_names", ["Route"])
    gw_ids = match_corridors_near_route(route.get("coordinates", []), ROAD_SEGMENTS)
    gw_roads = [s["name"] for s in ROAD_SEGMENTS if s["id"] in gw_ids]

    log = EmergencyLog(
        kind="ambulance",
        origin_lat=origin["lat"],
        origin_lng=origin["lng"],
        destination_lat=dest["lat"],
        destination_lng=dest["lng"],
        route_geojson=json.dumps({"coordinates": route["coordinates"]}),
        road_names=", ".join(road_names),
        eta_minutes=round(eta_min, 1),
        status="active",
        hospital_or_provider_name=body.hospital_or_provider_name or None,
        vehicle_number=body.vehicle_number or None,
        yes_votes=0,
        no_votes=0,
        verification_status="pending",
    )
    db.add(log)
    db.commit()
    db.refresh(log)

    payload = {
        "ambulance_id": f"amb_{log.id}",
        "origin": origin,
        "destination": dest,
        "route": route,
        "eta_minutes": round(eta_min, 1),
        "road_names": road_names,
        "green_wave_roads": gw_roads,
        "log_id": log.id,
        "status": log.status,
        "hospital_or_provider_name": log.hospital_or_provider_name,
        "vehicle_number": log.vehicle_number,
        "verification_status": log.verification_status,
    }
    await broadcast_event("ambulance_dispatch", payload)
    await broadcast_event("traffic", get_traffic_snapshot(db=db))
    return payload


@app.post("/api/ambulance/{log_id}/resolve")
async def ambulance_resolve(
    log_id: int,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    log = db.query(EmergencyLog).filter(EmergencyLog.id == log_id, EmergencyLog.kind == "ambulance").first()
    if not log:
        raise HTTPException(404, "Ambulance dispatch not found")
    log.status = "resolved"
    log.resolved_at = datetime.utcnow()
    db.commit()
    await broadcast_event("ambulance_resolved", {"log_id": log.id, "status": "resolved"})
    await broadcast_event("traffic", get_traffic_snapshot(db=db))
    return {"log_id": log.id, "status": "resolved"}


@app.post("/api/ambulance/{log_id}/cctv-verify")
@app.post("/api/ambulance/{log_id}/vision-verify")
async def ambulance_cctv_verify(
    log_id: int,
    authentic: bool = True,
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    """Control Room CCTV / Operator verification for disputed ambulance dispatches."""
    log = db.query(EmergencyLog).filter(EmergencyLog.id == log_id, EmergencyLog.kind == "ambulance").first()
    if not log:
        raise HTTPException(404, "Ambulance dispatch not found")
    log.vision_verified = authentic
    log.verification_status = "vision_verified" if authentic else "rejected"
    if not authentic:
        log.status = "resolved"
        log.resolved_at = datetime.utcnow()
    db.commit()
    db.refresh(log)
    payload = {
        "log_id": log.id,
        "yes_votes": log.yes_votes or 0,
        "no_votes": log.no_votes or 0,
        "verification_status": log.verification_status,
        "vision_verified": log.vision_verified,
        "status": log.status,
    }
    await broadcast_event("ambulance_verification_update", payload)
    if not authentic:
        await broadcast_event("ambulance_resolved", {"log_id": log.id, "status": "resolved"})
        await broadcast_event("traffic", get_traffic_snapshot(db=db))
    return payload


@app.post("/api/ambulance/verify-vote")
async def ambulance_verify_vote(body: AmbulanceVerifyVote, db: Session = Depends(get_db)):
    log = db.query(EmergencyLog).filter(EmergencyLog.id == body.ambulance_log_id).first()
    if not log or log.kind != "ambulance":
        raise HTTPException(404, "Ambulance dispatch not found")

    existing = db.query(AmbulanceVerificationVote).filter(
        AmbulanceVerificationVote.ambulance_log_id == body.ambulance_log_id,
        AmbulanceVerificationVote.user_id == body.user_id,
    ).first()
    if existing:
        raise HTTPException(400, "You have already voted for this ambulance")

    vote = AmbulanceVerificationVote(
        ambulance_log_id=body.ambulance_log_id,
        user_id=body.user_id,
        lat=body.lat,
        lng=body.lng,
        vote="yes" if body.vote.lower() == "yes" else "no",
    )
    db.add(vote)
    if body.vote.lower() == "yes":
        log.yes_votes = (log.yes_votes or 0) + 1
    else:
        log.no_votes = (log.no_votes or 0) + 1

    total = (log.yes_votes or 0) + (log.no_votes or 0)
    no_pct = (log.no_votes or 0) / total if total else 0
    if no_pct > 0.2:
        log.verification_status = "disputed"
        log.vision_verified = None
    else:
        log.verification_status = "crowdsource_verified"

    db.commit()
    db.refresh(log)
    payload = {
        "log_id": log.id,
        "yes_votes": log.yes_votes,
        "no_votes": log.no_votes,
        "total_votes": total,
        "no_percent": round(no_pct * 100, 1),
        "verification_status": log.verification_status,
    }
    await broadcast_event("ambulance_verification_update", payload)
    return payload


@app.get("/api/ambulance/active")
def ambulance_active(db: Session = Depends(get_db)):
    log = db.query(EmergencyLog).filter(
        EmergencyLog.kind == "ambulance",
        EmergencyLog.status == "active",
    ).order_by(EmergencyLog.created_at.desc()).first()
    if not log:
        return None
    route = json.loads(log.route_geojson) if log.route_geojson else {"coordinates": []}
    gw_ids = match_corridors_near_route(route.get("coordinates", []), ROAD_SEGMENTS)
    gw_roads = [s["name"] for s in ROAD_SEGMENTS if s["id"] in gw_ids]
    return {
        "log_id": log.id,
        "origin": {"lat": log.origin_lat, "lng": log.origin_lng, "name": "Dispatch Origin"},
        "destination": {"lat": log.destination_lat, "lng": log.destination_lng, "name": "Hospital"},
        "route": route,
        "eta_minutes": log.eta_minutes,
        "status": log.status,
        "road_names": (log.road_names or "").split(", ") if log.road_names else [],
        "green_wave_roads": gw_roads,
        "hospital_or_provider_name": log.hospital_or_provider_name,
        "vehicle_number": log.vehicle_number,
        "verification_status": log.verification_status,
    }


@app.get("/api/ambulance/{log_id}/verification-status")
def ambulance_verification_status(log_id: int, db: Session = Depends(get_db)):
    log = db.query(EmergencyLog).filter(EmergencyLog.id == log_id).first()
    if not log or log.kind != "ambulance":
        raise HTTPException(404, "Ambulance dispatch not found")
    total = (log.yes_votes or 0) + (log.no_votes or 0)
    no_pct = ((log.no_votes or 0) / total * 100) if total else 0
    return {
        "log_id": log_id,
        "hospital_or_provider_name": log.hospital_or_provider_name,
        "vehicle_number": log.vehicle_number,
        "yes_votes": log.yes_votes or 0,
        "no_votes": log.no_votes or 0,
        "total_votes": total,
        "no_percent": round(no_pct, 1),
        "verification_status": log.verification_status,
        "vision_verified": log.vision_verified,
        "status": log.status,
    }


def _mask_email(email: str) -> str:
    if "@" not in (email or ""):
        return ""
    local, domain = email.split("@", 1)
    prefix = local[:2] if len(local) > 2 else local[:1]
    return f"{prefix}***@{domain}"


def _lookup_contact_in_db(db: Session, phone: Optional[str]) -> Optional[CitizenUser]:
    norm = normalize_phone(phone or "")
    if len(re.sub(r"\D", "", norm)) < 10:
        return None
    return db.query(CitizenUser).filter(CitizenUser.phone == norm).first()


@app.get("/api/citizen/lookup")
def citizen_lookup_by_phone(phone: str, db: Session = Depends(get_db)):
    """Check if a trusted contact phone belongs to a registered Citizen (returns masked email only)."""
    user = _lookup_contact_in_db(db, phone)
    if not user:
        return {"found": False}
    return {
        "found": True,
        "display_name": user.display_name,
        "masked_email": _mask_email(user.email),
    }


# ---------- SOS (Citizen Trigger -> DB Contact Lookup & Email + Operator Queue) ----------
@app.post("/api/sos/trigger")
async def sos_trigger(body: SOSPayload, db: Session = Depends(get_db)):
    event = SOSEvent(
        user_uid=body.user_uid,
        lat=body.lat,
        lng=body.lng,
        user_name=body.user_name,
        blood_type=body.blood_type or "",
        emergency_type=body.emergency_type or "Personal Safety",
        address=body.address,
        status="active",
    )
    db.add(event)
    db.commit()
    db.refresh(event)

    alerts_sent = ["control_room"]
    if body.include_112:
        db.add(Alert(
            channel="112",
            title="112 Dispatch Logged",
            body=f"SOS ({event.emergency_type}) from {body.user_name} at ({body.lat}, {body.lng}).",
            delivered=True,
        ))
        alerts_sent.append("112")

    # Resolve trusted contact from CitizenUser DB by mobile number
    db_contact = _lookup_contact_in_db(db, body.contact_phone)
    recipient_email = (db_contact.email if db_contact else None) or ((body.contact_email or "").strip() or None)
    resolved_name = (db_contact.display_name if db_contact else None) or body.contact_name or "Trusted Contact"

    email_sent = False
    email_mode = "no_email_for_contact"
    if recipient_email:
        loc_line = body.address or f"{body.lat:.5f}, {body.lng:.5f}"
        subject = f"🚨 EMERGENCY SOS: {body.user_name} needs help ({event.emergency_type})"
        text_body = (
            f"URGENT SAFETY ALERT FROM URBANSHIELD\n\n"
            f"Hello {resolved_name},\n\n"
            f"{body.user_name} has triggered an emergency SOS.\n"
            f"Reason / Category: {event.emergency_type}\n"
            f"Location: {loc_line}\n"
            f"Live Map Link: https://maps.google.com/?q={body.lat},{body.lng}\n"
            f"Time (UTC): {datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S')}\n\n"
            f"Please check on them immediately or contact emergency services (112)."
        )
        email_sent, email_mode = send_email_message(recipient_email, subject, text_body)
        if email_sent:
            alerts_sent.append("email")
        db.add(Alert(
            channel="email",
            title="Email Trusted Contact",
            body=f"SOS alert email to {resolved_name} ({_mask_email(recipient_email)}): {email_mode}",
            delivered=email_sent,
        ))

    wa_sent = False
    wa_reason = "no_phone"
    if body.contact_phone:
        msg = format_sos_message(body.user_name, body.lat, body.lng, address=body.address or "", blood_type="")
        wa_sent = await send_whatsapp_to_trusted_contact(body.contact_phone, msg)
        wa_reason = "twilio_sent" if wa_sent else "twilio_unconfigured_or_failed"

    db.add(Alert(
        channel="whatsapp",
        title="WhatsApp Trusted Contact",
        body=json.dumps({"user": body.user_name, "lat": body.lat, "lng": body.lng, "sent": wa_sent}),
        delivered=wa_sent,
    ))
    db.commit()

    payload = {
        "sos_id": event.id,
        "user_uid": event.user_uid,
        "lat": body.lat,
        "lng": body.lng,
        "user_name": body.user_name,
        "emergency_type": event.emergency_type,
        "status": "active",
        "created_at": event.created_at.isoformat() if event.created_at else None,
    }
    await broadcast_event("sos_trigger", payload)
    return {
        "sos_id": event.id,
        "status": "active",
        "alerts": alerts_sent,
        "delivery": {
            "control_room": True,
            "emergency_112_logged": body.include_112,
            "contact_found_in_db": bool(db_contact),
            "contact_name_resolved": resolved_name if (db_contact or recipient_email) else None,
            "contact_masked_email": _mask_email(recipient_email) if recipient_email else None,
            "email_sent": email_sent,
            "email_mode": email_mode,
            "whatsapp_sent": wa_sent,
            "whatsapp_mode": wa_reason,
        },
    }


@app.post("/api/sos/{sos_id}/resolve")
async def sos_resolve(
    sos_id: int,
    status: str = "resolved",
    db: Session = Depends(get_db),
    _: dict = Depends(require_operator),
):
    if status not in ("active", "responding", "resolved"):
        raise HTTPException(400, "Invalid SOS status")
    ev = db.query(SOSEvent).filter(SOSEvent.id == sos_id).first()
    if not ev:
        raise HTTPException(404, "SOS event not found")
    ev.status = status
    if status == "resolved":
        ev.resolved_at = datetime.utcnow()
    db.commit()
    await broadcast_event("sos_update", {"sos_id": ev.id, "user_uid": ev.user_uid, "status": ev.status})
    return {"id": ev.id, "status": ev.status}


@app.get("/api/sos/history")
def sos_history(
    user_uid: Optional[str] = None,
    db: Session = Depends(get_db),
    operator: Optional[dict] = Depends(get_optional_operator),
):
    q = db.query(SOSEvent)
    if operator:
        pass  # Operators see full citywide SOS history
    elif user_uid:
        q = q.filter(SOSEvent.user_uid == user_uid)
    else:
        return []
    events = q.order_by(SOSEvent.created_at.desc()).limit(100).all()
    return [
        {
            "id": e.id,
            "user_uid": e.user_uid,
            "lat": e.lat,
            "lng": e.lng,
            "user_name": e.user_name,
            "emergency_type": getattr(e, "emergency_type", None) or "Personal Safety",
            "status": e.status,
            "created_at": e.created_at.isoformat() if e.created_at else None,
            "address": e.address,
        }
        for e in events
    ]


@app.get("/api/operator/command-feed")
def operator_command_feed(db: Session = Depends(get_db), _: dict = Depends(require_operator)):
    """Unified live queue for Operator Control Center: SOS + Deviations + Citizen Hazard Reports."""
    sos = db.query(SOSEvent).order_by(SOSEvent.created_at.desc()).limit(40).all()
    devs = db.query(DeviationAlert).order_by(DeviationAlert.created_at.desc()).limit(30).all()
    hazards = db.query(RoadIncident).filter(RoadIncident.source == "citizen", RoadIncident.status == "pending").order_by(RoadIncident.created_at.desc()).all()
    return {
        "sos_events": [
            {
                "id": e.id,
                "user_uid": e.user_uid,
                "user_name": e.user_name,
                "emergency_type": getattr(e, "emergency_type", None) or "Personal Safety",
                "lat": e.lat,
                "lng": e.lng,
                "status": e.status,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in sos
        ],
        "deviations": [
            {
                "id": d.id,
                "user_name": d.user_name,
                "lat": d.lat,
                "lng": d.lng,
                "expected_route": d.expected_route,
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in devs
        ],
        "pending_hazards": [
            {
                "id": h.id,
                "segment_id": h.segment_id,
                "segment_name": h.segment_name,
                "kind": h.kind,
                "description": h.description,
                "reported_by": h.reported_by,
                "created_at": h.created_at.isoformat() if h.created_at else None,
            }
            for h in hazards
        ],
    }


# ---------- Reverse geocode ----------
@app.get("/api/geocode/reverse")
async def reverse_geocode(lat: float, lng: float):
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={"lat": lat, "lon": lng, "format": "json"},
                headers={"User-Agent": "UrbanShield/2.0"},
            )
            data = r.json()
        return {"address": data.get("display_name", f"{lat:.4f}, {lng:.4f}")}
    except Exception:
        return {"address": f"{lat:.4f}, {lng:.4f}"}


# ---------- Safe travel ----------
@app.post("/api/safe-travel/route")
async def safe_travel_route(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    db: Session = Depends(get_db),
):
    snap = get_traffic_snapshot(db=db)
    return await get_route_osrm(
        origin_lat,
        origin_lng,
        dest_lat,
        dest_lng,
        alternatives=True,
        segment_stats=snap["segment_stats"],
    )


@app.post("/api/safe-travel/deviation")
async def report_deviation(body: DeviationPayload, db: Session = Depends(get_db)):
    a = DeviationAlert(
        user_uid=body.user_uid,
        user_name=body.user_name,
        lat=body.lat,
        lng=body.lng,
        expected_route=body.expected_route,
    )
    db.add(a)
    db.commit()
    db.refresh(a)

    db_contact = _lookup_contact_in_db(db, body.contact_phone)
    recipient_email = (db_contact.email if db_contact else None) or ((body.contact_email or "").strip() or None)
    resolved_name = (db_contact.display_name if db_contact else None) or body.contact_name or "Trusted Contact"
    email_sent = False
    if recipient_email:
        subject = f"⚠️ ROUTE DEVIATION ALERT: {body.user_name}"
        text_body = (
            f"SAFE TRAVEL ALERT FROM URBANSHIELD\n\n"
            f"Hello {resolved_name},\n\n"
            f"{body.user_name} has deviated off their planned route ({body.expected_route}).\n"
            f"Last Known Location: https://maps.google.com/?q={body.lat},{body.lng}\n"
            f"Please check on them immediately."
        )
        email_sent, _ = send_email_message(recipient_email, subject, text_body)

    if body.contact_phone:
        msg = format_deviation_message(body.user_name, body.lat, body.lng, body.expected_route)
        await send_whatsapp_to_trusted_contact(body.contact_phone, msg)
    payload = {
        "id": a.id,
        "user_name": body.user_name,
        "lat": body.lat,
        "lng": body.lng,
        "expected_route": body.expected_route,
        "email_sent": email_sent,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }
    await broadcast_event("deviation_alert", payload)
    return {"ok": True, "email_sent": email_sent}


# ---------- Alerts & Emergency log ----------
@app.get("/api/alerts")
def list_alerts(db: Session = Depends(get_db), limit: int = 50):
    rows = db.query(Alert).order_by(Alert.created_at.desc()).limit(limit).all()
    return [
        {"id": r.id, "channel": r.channel, "title": r.title, "body": r.body, "created_at": r.created_at.isoformat() if r.created_at else None}
        for r in rows
    ]


@app.get("/api/emergency-log")
def emergency_log(db: Session = Depends(get_db), limit: int = 50):
    rows = db.query(EmergencyLog).order_by(EmergencyLog.created_at.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "kind": r.kind,
            "origin_lat": r.origin_lat,
            "origin_lng": r.origin_lng,
            "destination_lat": r.destination_lat,
            "destination_lng": r.destination_lng,
            "road_names": r.road_names,
            "eta_minutes": r.eta_minutes,
            "status": r.status,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "hospital_or_provider_name": getattr(r, "hospital_or_provider_name", None),
            "vehicle_number": getattr(r, "vehicle_number", None),
            "yes_votes": getattr(r, "yes_votes", 0) or 0,
            "no_votes": getattr(r, "no_votes", 0) or 0,
            "verification_status": getattr(r, "verification_status", "pending") or "pending",
            "vision_verified": getattr(r, "vision_verified", None),
        }
        for r in rows
    ]


# ---------- Real Traffic Analytics & Spatial Gap Analysis ----------
def _compute_real_zones_and_recommendations(db: Session, snap: dict, days: int = 7):
    since = datetime.utcnow() - timedelta(days=days)
    sos_rows = db.query(SOSEvent).filter(SOSEvent.created_at >= since).all()
    dev_rows = db.query(DeviationAlert).filter(DeviationAlert.created_at >= since).all()
    inc_rows = db.query(RoadIncident).filter(RoadIncident.created_at >= since).all()
    inc_by_seg = {r.segment_id for r in inc_rows if r.active}

    zones = []
    for seg_stat in snap["segment_stats"]:
        seg_meta = next((s for s in ROAD_SEGMENTS if s["id"] == seg_stat["segment_id"]), None)
        mid_lat = ((seg_meta["lat_start"] + seg_meta["lat_end"]) / 2) if seg_meta else 12.97
        mid_lng = ((seg_meta["lng_start"] + seg_meta["lng_end"]) / 2) if seg_meta else 77.59

        nearby_sos = sum(1 for s in sos_rows if abs(s.lat - mid_lat) < 0.025 and abs(s.lng - mid_lng) < 0.025)
        nearby_dev = sum(1 for d in dev_rows if abs(d.lat - mid_lat) < 0.025 and abs(d.lng - mid_lng) < 0.025)
        has_road_inc = seg_stat["segment_id"] in inc_by_seg

        cong = seg_stat["congestion_index"]
        density = round(cong + nearby_sos * 0.15 + nearby_dev * 0.1 + (0.35 if has_road_inc else 0.0), 3)
        infra = round(min(3.0, max(1.0, seg_stat["capacity"] / 25.0)), 2)
        gap = round(density / infra, 3)

        if has_road_inc:
            rec = f"{seg_stat['name']}: Active traffic incident causing bottleneck. Dispatch clearance crew & adjust signal timing."
        elif cong >= 0.5:
            rec = f"{seg_stat['name']}: High congestion ({round(cong * 100)}%, avg {seg_stat['avg_speed_kmh']} km/h). Increase green phase to {seg_stat['recommended_green_seconds']}s."
        elif nearby_sos > 0 or nearby_dev > 0:
            rec = f"{seg_stat['name']}: {nearby_sos} SOS / {nearby_dev} route deviation(s) in last {days}d. Prioritize smart streetlights & patrol unit."
        else:
            rec = f"{seg_stat['name']}: Flowing smoothly ({round(cong * 100)}% congestion, {seg_stat['avg_speed_kmh']} km/h). Maintain adaptive cycle."

        zones.append({
            "zone_id": seg_stat["name"],
            "segment_id": seg_stat["segment_id"],
            "lat": round(mid_lat, 6),
            "lng": round(mid_lng, 6),
            "congestion_pct": round(cong * 100, 1),
            "avg_speed_kmh": seg_stat["avg_speed_kmh"],
            "nearby_sos": nearby_sos,
            "nearby_deviations": nearby_dev,
            "has_incident": has_road_inc,
            "incident_density": density,
            "infrastructure_score": infra,
            "gap_score": gap,
            "recommendation": rec,
        })

    zones.sort(key=lambda z: z["gap_score"], reverse=True)
    return zones


@app.get("/api/analytics/overview")
def analytics_overview(days: int = 7, db: Session = Depends(get_db)):
    snap = get_traffic_snapshot(db=db, record_history=True)
    since = datetime.utcnow() - timedelta(days=days)

    snapshots = db.query(TrafficSnapshot).order_by(TrafficSnapshot.created_at.desc()).limit(24).all()
    snapshots.reverse()
    time_series = [
        {
            "time": s.created_at.strftime("%H:%M") if s.created_at else "",
            "congestion_pct": s.avg_congestion_pct,
            "avg_speed_kmh": s.avg_speed_kmh,
            "vehicles": s.active_vehicles,
        }
        for s in snapshots
    ]

    zones = _compute_real_zones_and_recommendations(db, snap, days=days)
    amb_rows = db.query(EmergencyLog).filter(EmergencyLog.kind == "ambulance", EmergencyLog.created_at >= since).all()
    sos_rows = db.query(SOSEvent).filter(SOSEvent.created_at >= since).all()
    dev_rows = db.query(DeviationAlert).filter(DeviationAlert.created_at >= since).all()

    etas = [a.eta_minutes for a in amb_rows if a.eta_minutes is not None]
    avg_eta = round(sum(etas) / len(etas), 1) if etas else 0.0

    mix = {"bike": 0, "car": 0, "auto": 0, "truck": 0, "bus": 0, "ambulance": 0}
    for seg in snap["segment_stats"]:
        for k, v in seg.get("vehicle_mix", {}).items():
            mix[k] = mix.get(k, 0) + v

    return {
        "time_series": time_series,
        "corridors": zones,
        "top_gap_ids": [z["zone_id"] for z in zones[:3]],
        "vehicle_mix": mix,
        "summary": {
            "active_vehicles": len(snap["vehicles"]),
            "avg_congestion_pct": snap["avg_congestion_pct"],
            "avg_speed_kmh": snap["avg_speed_kmh"],
            "active_incidents": len(snap["active_incidents"]),
            "ambulance_dispatches": len(amb_rows),
            "avg_ambulance_eta_min": avg_eta,
            "sos_events": len(sos_rows),
            "deviation_alerts": len(dev_rows),
        },
    }


@app.get("/api/planner/incidents")
def planner_incidents(db: Session = Depends(get_db), days: int = 7):
    since = datetime.utcnow() - timedelta(days=days)
    points = db.query(IncidentPoint).filter(IncidentPoint.created_at >= since).all()
    sos = db.query(SOSEvent).filter(SOSEvent.created_at >= since).all()
    dev = db.query(DeviationAlert).filter(DeviationAlert.created_at >= since).all()
    road_incs = db.query(RoadIncident).filter(RoadIncident.active == True).all()  # noqa: E712

    result = []
    for p in points:
        result.append([p.lat, p.lng, 0.5])
    for s in sos:
        result.append([s.lat, s.lng, 0.85])
    for d in dev:
        result.append([d.lat, d.lng, 0.65])
    for ri in road_incs:
        seg = next((s for s in ROAD_SEGMENTS if s["id"] == ri.segment_id), None)
        if seg:
            result.append([(seg["lat_start"] + seg["lat_end"]) / 2, (seg["lng_start"] + seg["lng_end"]) / 2, 0.95])

    snap = get_traffic_snapshot(db=db)
    for seg in snap["segment_stats"]:
        if seg["congestion_index"] >= 0.25:
            result.append([
                (seg["lat_start"] + seg["lat_end"]) / 2,
                (seg["lng_start"] + seg["lng_end"]) / 2,
                min(1.0, seg["congestion_index"]),
            ])
    return result


@app.get("/api/planner/zones")
def planner_zones(days: int = 7, db: Session = Depends(get_db)):
    snap = get_traffic_snapshot(db=db)
    zones = _compute_real_zones_and_recommendations(db, snap, days=days)
    return {"zones": zones, "top_gap_ids": [z["zone_id"] for z in zones[:3]]}


@app.get("/api/planner/budget")
def planner_budget(available_lakhs: float = 20):
    interventions = [
        {"id": "adaptive_signal", "name": "Adaptive Smart Signal", "cost_lakhs": 3, "impact": "-18% queue delay"},
        {"id": "ambulance_point", "name": "Standby 108 Ambulance Bay", "cost_lakhs": 15, "impact": "-4 min response"},
        {"id": "streetlight", "name": "Smart LED Streetlight", "cost_lakhs": 2, "impact": "-0.8 SOS/week"},
        {"id": "traffic_officer", "name": "Peak-Hour Traffic Officer", "cost_lakhs": 0.5, "impact": "-12% bottleneck"},
    ]
    rem = max(0.0, available_lakhs)
    allocation = []
    if rem >= 15:
        n_amb = int(rem // 15)
        allocation.append({"intervention": "Standby 108 Ambulance Bay", "count": n_amb, "cost": n_amb * 15})
        rem -= n_amb * 15
    n_signals = int(rem // 3)
    if n_signals > 0:
        allocation.append({"intervention": "Adaptive Smart Signal", "count": n_signals, "cost": n_signals * 3})
        rem -= n_signals * 3
    n_lights = int(rem // 2)
    if n_lights > 0:
        allocation.append({"intervention": "Smart LED Streetlight", "count": n_lights, "cost": n_lights * 2})
        rem -= n_lights * 2
    n_officers = int(rem // 0.5)
    if n_officers > 0:
        allocation.append({"intervention": "Peak-Hour Traffic Officer", "count": n_officers, "cost": n_officers * 0.5})
    return {"available_lakhs": available_lakhs, "interventions": interventions, "allocation": allocation}


@app.get("/api/hospitals")
def hospitals():
    return get_hospitals()


@app.get("/api/stats")
def live_stats(db: Session = Depends(get_db)):
    today = datetime.utcnow().date()
    sos_today = db.query(SOSEvent).filter(func.date(SOSEvent.created_at) == today).count()
    sos_active = db.query(SOSEvent).filter(SOSEvent.status != "resolved").count()
    pending_hazards = db.query(RoadIncident).filter(RoadIncident.source == "citizen", RoadIncident.status == "pending").count()
    ambulance_active_count = db.query(EmergencyLog).filter(
        EmergencyLog.kind == "ambulance",
        EmergencyLog.status == "active",
    ).count()
    ambulance_total = db.query(EmergencyLog).filter(EmergencyLog.kind == "ambulance").count()
    snap = get_traffic_snapshot(db=db)
    return {
        "active_vehicles": len(snap["vehicles"]),
        "sos_alerts_today": sos_today,
        "sos_active_count": sos_active,
        "pending_hazards": pending_hazards,
        "avg_congestion_pct": snap["avg_congestion_pct"],
        "avg_speed_kmh": snap["avg_speed_kmh"],
        "ambulance_dispatches": ambulance_total,
        "active_ambulances": ambulance_active_count,
        "active_incidents": len(snap["active_incidents"]),
        "green_wave_active": len(snap["green_wave_segment_ids"]) > 0,
        "scenario": snap["scenario"],
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
