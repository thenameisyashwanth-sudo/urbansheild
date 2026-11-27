"""
Lightweight HMAC-SHA256 JWT auth for Traffic Control Operators.
No external crypto dependencies required.
"""
import base64
import hashlib
import hmac
import json
import os
import time
from typing import Optional

from fastapi import Header, HTTPException

OPERATOR_USERNAME = os.getenv("OPERATOR_USERNAME", "operator")
OPERATOR_PASSWORD = os.getenv("OPERATOR_PASSWORD", "UrbanShield@2026")
JWT_SECRET = os.getenv("JWT_SECRET", "urbanshield-dev-secret-change-in-prod")
TOKEN_TTL_SECONDS = 60 * 60 * 12  # 12 hours


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + pad)


def verify_operator_credentials(username: str, password: str) -> bool:
    return hmac.compare_digest(username.strip(), OPERATOR_USERNAME) and hmac.compare_digest(password, OPERATOR_PASSWORD)


def create_operator_token(username: str) -> str:
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = _b64url_encode(
        json.dumps({"sub": username, "role": "operator", "exp": int(time.time()) + TOKEN_TTL_SECONDS}).encode()
    )
    signing_input = f"{header}.{payload}".encode()
    sig = hmac.new(JWT_SECRET.encode(), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url_encode(sig)}"


def decode_operator_token(token: str) -> Optional[dict]:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode()
        expected_sig = hmac.new(JWT_SECRET.encode(), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode())
        if payload.get("exp", 0) < time.time() or payload.get("role") != "operator":
            return None
        return payload
    except Exception:
        return None


def get_optional_operator(authorization: Optional[str] = Header(default=None)) -> Optional[dict]:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    return decode_operator_token(authorization.split(" ", 1)[1].strip())


def require_operator(authorization: Optional[str] = Header(default=None)) -> dict:
    claims = get_optional_operator(authorization)
    if not claims:
        raise HTTPException(status_code=401, detail="Operator authentication required")
    return claims
