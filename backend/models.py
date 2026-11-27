"""
SQLAlchemy models for UrbanShield 2.0.
SQLite for prototype; swap DATABASE_URL for PostgreSQL+PostGIS in production.
"""
import os
from datetime import datetime
from sqlalchemy import create_engine, Column, Integer, Float, String, DateTime, Boolean, Text
from sqlalchemy.orm import declarative_base, sessionmaker

Base = declarative_base()
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./urbanshield.db").strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)
_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=_connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    Base.metadata.create_all(bind=engine)
    _run_migrations()


def _run_migrations():
    """Add new columns safely to existing SQLite/Postgres tables."""
    from sqlalchemy import text
    migrations = [
        ("emergency_log", "hospital_or_provider_name", "VARCHAR(256)"),
        ("emergency_log", "vehicle_number", "VARCHAR(64)"),
        ("emergency_log", "yes_votes", "INTEGER DEFAULT 0"),
        ("emergency_log", "no_votes", "INTEGER DEFAULT 0"),
        ("emergency_log", "verification_status", "VARCHAR(32) DEFAULT 'pending'"),
        ("emergency_log", "vision_verified", "INTEGER"),
        ("sos_events", "user_uid", "VARCHAR(128)"),
        ("sos_events", "emergency_type", "VARCHAR(64) DEFAULT 'Personal Safety'"),
        ("deviation_alerts", "user_uid", "VARCHAR(128)"),
        ("road_incidents", "source", "VARCHAR(32) DEFAULT 'operator'"),
        ("road_incidents", "reported_by", "VARCHAR(128)"),
        ("road_incidents", "status", "VARCHAR(32) DEFAULT 'active'"),
    ]
    conn = engine.connect()
    try:
        for table, col, col_type in migrations:
            try:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type}"))
                conn.commit()
            except Exception:
                conn.rollback()
    finally:
        conn.close()


# ---------- Citizens & Email OTP ----------
class CitizenUser(Base):
    __tablename__ = "citizen_users"
    id = Column(Integer, primary_key=True, index=True)
    uid = Column(String(64), unique=True, nullable=False, index=True)
    phone = Column(String(32), unique=True, nullable=False, index=True)
    email = Column(String(256), unique=True, nullable=False, index=True)
    email_verified = Column(Boolean, default=True)
    password_hash = Column(String(256), nullable=False)
    display_name = Column(String(128), nullable=False)
    city = Column(String(128), nullable=False)
    dob = Column(String(32), nullable=False)
    age = Column(Integer, nullable=True)
    address = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class EmailOTP(Base):
    __tablename__ = "email_otps"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(256), nullable=False, index=True)
    otp_hash = Column(String(128), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- Traffic ----------
class RoadSegment(Base):
    __tablename__ = "road_segments"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(128), nullable=False)
    capacity = Column(Integer, default=50)
    max_speed_kmh = Column(Float, default=40.0)
    lat_start = Column(Float)
    lng_start = Column(Float)
    lat_end = Column(Float)
    lng_end = Column(Float)
    created_at = Column(DateTime, default=datetime.utcnow)


class VehicleEvent(Base):
    __tablename__ = "vehicle_events"
    id = Column(Integer, primary_key=True, index=True)
    vehicle_type = Column(String(32))
    segment_id = Column(Integer)
    lat = Column(Float)
    lng = Column(Float)
    speed_kmh = Column(Float)
    timestamp = Column(DateTime, default=datetime.utcnow)


class RoadIncident(Base):
    """Operator-activated or Citizen-reported roadblock/accident on a road segment."""
    __tablename__ = "road_incidents"
    id = Column(Integer, primary_key=True, index=True)
    segment_id = Column(Integer, nullable=False, index=True)
    segment_name = Column(String(128), nullable=False)
    kind = Column(String(32), default="accident")  # accident | roadwork | waterlogging
    severity = Column(String(16), default="high")  # medium | high
    description = Column(String(256), default="Traffic incident reported")
    source = Column(String(32), default="operator")  # operator | citizen
    reported_by = Column(String(128), nullable=True)
    status = Column(String(32), default="active")  # pending | active | resolved
    active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)


class TrafficSnapshot(Base):
    """Periodic aggregated traffic telemetry for historical analytics."""
    __tablename__ = "traffic_snapshots"
    id = Column(Integer, primary_key=True, index=True)
    active_vehicles = Column(Integer, default=0)
    avg_congestion_pct = Column(Float, default=0.0)
    avg_speed_kmh = Column(Float, default=0.0)
    top_segment = Column(String(128), nullable=True)
    scenario = Column(String(32), default="normal")
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- Emergency corridor ----------
class EmergencyLog(Base):
    __tablename__ = "emergency_log"
    id = Column(Integer, primary_key=True, index=True)
    kind = Column(String(32))
    origin_lat = Column(Float)
    origin_lng = Column(Float)
    destination_lat = Column(Float)
    destination_lng = Column(Float)
    route_geojson = Column(Text, nullable=True)
    road_names = Column(Text, nullable=True)
    eta_minutes = Column(Float, nullable=True)
    status = Column(String(32), default="active")
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)
    hospital_or_provider_name = Column(String(256), nullable=True)
    vehicle_number = Column(String(64), nullable=True)
    yes_votes = Column(Integer, default=0)
    no_votes = Column(Integer, default=0)
    verification_status = Column(String(32), default="pending")
    vision_verified = Column(Boolean, nullable=True)


class AmbulanceVerificationVote(Base):
    """User votes (yes/no) on whether nearby ambulance is real. One vote per user per ambulance."""
    __tablename__ = "ambulance_verification_votes"
    id = Column(Integer, primary_key=True, index=True)
    ambulance_log_id = Column(Integer, nullable=False, index=True)
    user_id = Column(String(128), default="anonymous")
    lat = Column(Float)
    lng = Column(Float)
    vote = Column(String(8), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- SOS ----------
class SOSEvent(Base):
    __tablename__ = "sos_events"
    id = Column(Integer, primary_key=True, index=True)
    user_uid = Column(String(128), nullable=True, index=True)
    lat = Column(Float)
    lng = Column(Float)
    user_name = Column(String(128), default="Citizen User")
    blood_type = Column(String(8), default="O+")
    emergency_type = Column(String(64), default="Personal Safety")
    status = Column(String(32), default="active")  # active, responding, resolved
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)
    address = Column(String(256), nullable=True)


# ---------- Alerts ----------
class Alert(Base):
    __tablename__ = "alerts"
    id = Column(Integer, primary_key=True, index=True)
    channel = Column(String(32))
    title = Column(String(128))
    body = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)
    delivered = Column(Boolean, default=True)


# ---------- Safe travel / deviation ----------
class DeviationAlert(Base):
    __tablename__ = "deviation_alerts"
    id = Column(Integer, primary_key=True, index=True)
    user_uid = Column(String(128), nullable=True, index=True)
    user_name = Column(String(128))
    lat = Column(Float)
    lng = Column(Float)
    expected_route = Column(String(256))
    created_at = Column(DateTime, default=datetime.utcnow)


# ---------- City planner ----------
class IncidentPoint(Base):
    __tablename__ = "incident_points"
    id = Column(Integer, primary_key=True, index=True)
    lat = Column(Float)
    lng = Column(Float)
    kind = Column(String(32))
    zone_id = Column(String(16))
    created_at = Column(DateTime, default=datetime.utcnow)


class ZoneMetric(Base):
    __tablename__ = "zone_metrics"
    id = Column(Integer, primary_key=True, index=True)
    zone_id = Column(String(16))
    incident_density = Column(Float)
    infrastructure_score = Column(Float)
    gap_score = Column(Float)
    recommendation = Column(Text, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow)
