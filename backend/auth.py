"""
HMAC-SHA256 JWT auth (Operators & Citizens), PBKDF2 password hashing,
phone normalization, and Email OTP delivery via SMTP (with demo fallback when unconfigured).
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import time
from email.message import EmailMessage
from typing import Optional

import httpx
from fastapi import Header, HTTPException

OPERATOR_USERNAME = os.getenv("OPERATOR_USERNAME", "operator")
OPERATOR_PASSWORD = os.getenv("OPERATOR_PASSWORD", "UrbanShield@2026")
JWT_SECRET = os.getenv("JWT_SECRET", "urbanshield-dev-secret-change-in-prod")
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days for sessions
OP_TOKEN_TTL_SECONDS = 60 * 60 * 12

BREVO_API_KEY = os.getenv("BREVO_API_KEY", "")
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
EMAIL_FROM = os.getenv("EMAIL_FROM", "") or os.getenv("SMTP_FROM", "") or os.getenv("SMTP_USER", "") or "noreply@urbanshield.local"

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = EMAIL_FROM


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + pad)


def normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+{digits}"
    if digits:
        return f"+{digits}"
    return ""


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, expected_hex = stored.split("$", 1)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def hash_otp(email: str, code: str) -> str:
    return hmac.new(JWT_SECRET.encode(), f"{email.strip().lower()}:{code.strip()}".encode(), hashlib.sha256).hexdigest()


def send_email_message(to_email: str, subject: str, text_body: str) -> tuple[bool, str]:
    """
    Send an email via HTTPS Email API (Brevo/Resend — works on Render Free Tier)
    or SMTP (local/paid Render). Falls back cleanly if no provider is configured.
    """
    if BREVO_API_KEY:
        try:
            r = httpx.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={"api-key": BREVO_API_KEY, "Content-Type": "application/json"},
                json={
                    "sender": {"name": "UrbanShield", "email": EMAIL_FROM},
                    "to": [{"email": to_email}],
                    "subject": subject,
                    "textContent": text_body,
                },
                timeout=10.0,
            )
            if r.status_code in (200, 201, 202):
                return True, "brevo_sent"
            print(f"[Email] Brevo error {r.status_code}: {r.text}")
        except Exception as exc:
            print(f"[Email] Brevo request failed: {exc}")

    if RESEND_API_KEY:
        try:
            r = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {RESEND_API_KEY}", "Content-Type": "application/json"},
                json={"from": EMAIL_FROM, "to": [to_email], "subject": subject, "text": text_body},
                timeout=10.0,
            )
            if r.status_code in (200, 201, 202):
                return True, "resend_sent"
            print(f"[Email] Resend error {r.status_code}: {r.text}")
        except Exception as exc:
            print(f"[Email] Resend request failed: {exc}")

    if SMTP_HOST and SMTP_USER and SMTP_PASSWORD:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = SMTP_FROM
        msg["To"] = to_email
        msg.set_content(text_body)
        try:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
                server.starttls()
                server.login(SMTP_USER, SMTP_PASSWORD)
                server.send_message(msg)
            return True, "smtp_sent"
        except Exception as exc:
            print(f"[Email] SMTP send failed for {to_email}: {exc}")
            return False, "smtp_failed"

    print(f"[Email] Provider not configured. Subject='{subject}' To={to_email}")
    return False, "demo_fallback"


def send_email_otp(to_email: str, code: str) -> tuple[bool, str]:
    subject = "UrbanShield — Email Verification Code"
    text_body = (
        f"Your UrbanShield verification code is: {code}\n\n"
        "This code expires in 10 minutes. Do not share it with anyone."
    )
    return send_email_message(to_email, subject, text_body)


def _create_token(claims: dict) -> str:
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = _b64url_encode(json.dumps(claims).encode())
    signing_input = f"{header}.{payload}".encode()
    sig = hmac.new(JWT_SECRET.encode(), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url_encode(sig)}"


def _decode_token(token: str) -> Optional[dict]:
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
        if payload.get("exp", 0) < time.time():
            return None
        return payload
    except Exception:
        return None


# ---------- Operator ----------
def verify_operator_credentials(username: str, password: str) -> bool:
    return hmac.compare_digest(username.strip(), OPERATOR_USERNAME) and hmac.compare_digest(password, OPERATOR_PASSWORD)


def create_operator_token(username: str) -> str:
    return _create_token({"sub": username, "role": "operator", "exp": int(time.time()) + OP_TOKEN_TTL_SECONDS})


def decode_operator_token(token: str) -> Optional[dict]:
    payload = _decode_token(token)
    if not payload or payload.get("role") != "operator":
        return None
    return payload


def get_optional_operator(authorization: Optional[str] = Header(default=None)) -> Optional[dict]:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    return decode_operator_token(authorization.split(" ", 1)[1].strip())


def require_operator(authorization: Optional[str] = Header(default=None)) -> dict:
    claims = get_optional_operator(authorization)
    if not claims:
        raise HTTPException(status_code=401, detail="Operator authentication required")
    return claims


# ---------- Citizen ----------
def create_citizen_token(uid: str, phone: str) -> str:
    return _create_token({"sub": uid, "phone": phone, "role": "citizen", "exp": int(time.time()) + TOKEN_TTL_SECONDS})


def decode_citizen_token(token: str) -> Optional[dict]:
    payload = _decode_token(token)
    if not payload or payload.get("role") != "citizen":
        return None
    return payload


def require_citizen(authorization: Optional[str] = Header(default=None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Citizen authentication required")
    claims = decode_citizen_token(authorization.split(" ", 1)[1].strip())
    if not claims:
        raise HTTPException(status_code=401, detail="Invalid or expired citizen session")
    return claims
