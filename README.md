# UrbanShield — Smart Traffic & Citizen Safety Platform

Full-stack smart city traffic management and citizen public safety platform featuring separated **Citizen** and **Operator Control Center** portals, real-time WebSocket synchronization, persistent flowing traffic simulation, Green-Wave emergency preemption, congestion-scored routing, and database-backed emergency alerting.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS 3, React Router 6, Lucide Icons, Three.js (`@react-three/fiber` / `drei`) |
| **Maps & Routing** | Leaflet, React-Leaflet, `leaflet.heat`, OpenStreetMap tiles (dark/light themed), OSRM Driving API |
| **Backend** | Python 3.12, FastAPI, Uvicorn, Pydantic v2, `httpx` |
| **Database** | PostgreSQL (`psycopg2-binary`, recommended via Neon) / SQLite fallback via SQLAlchemy 2.0 |
| **Auth & Security** | HMAC-SHA256 JWT sessions, PBKDF2-HMAC-SHA256 password hashing, Role-Based Access Control (`require_operator` / `require_citizen`), Email OTP verification |
| **Realtime** | Native FastAPI WebSockets (`/ws`) with automatic REST polling fallback |
| **Notifications** | HTTPS Email API (Brevo / Resend for Render Free Tier) + SMTP fallback, optional Twilio WhatsApp |
| **Deployment** | Vercel (Frontend), Render (Backend), Neon (Serverless PostgreSQL) |

---

## Architecture & Key Features

### 1. Separated Portals & Authentication
- **Citizen Portal (`/`, `/safe-travel`, `/sos`):**
  - **First-Time Sign Up with Email OTP:** Validates full name, city, DOB (auto-calculates age), mobile number, optional address, password, and a 6-digit single-use OTP sent via Brevo/Resend/SMTP (`POST /api/citizen/send-otp`, `POST /api/citizen/signup`).
  - **Returning Sign In:** Fast login using normalized **Mobile Number + Password** (`POST /api/citizen/login`) with 7-day persistent JWT sessions (`GET /api/citizen/me`).
- **Operator Control Center (`/operator/login`, `/operator/*`):**
  - Separate operator login (`POST /api/operator/login`) with demo reviewer credentials (`operator` / `UrbanShield@2026` by default, configurable via environment variables).
  - All operator control endpoints enforce `Depends(require_operator)` and reject unauthenticated requests (`401`).

### 2. Citizen Features
- **Live Traffic Map (`/`):**
  - Smoothly flowing persistent vehicles across 10 Bengaluru arterial corridors with vehicle-type filters (`Bike`, `Car`, `Auto`, `Heavy`, `EMS`), live signal phases, and active roadblock markers.
  - **Report Road Hazard:** Citizens can submit road incidents (`Accident`, `Roadblock`, `Waterlogging`) directly to the Control Room queue (`POST /api/hazards/report`).
  - **Active Ambulance Check:** When an ambulance is active, nearby citizens can vote `Yes` / `No` to confirm authenticity.
- **Safe Travel (`/safe-travel`):**
  - Tap-to-pin destination with reverse geocoding (Nominatim), comparing OSRM **Primary vs. Alternate routes** scored against live corridor congestion and active incidents (`POST /api/safe-travel/route`).
  - Route deviation detection (~200m), 10-minute stationary safety check-in, risk heatmap overlay, and 500m incoming ambulance proximity alerts.
- **Silent SOS (`/sos`):**
  - Hold-to-activate (3s hold + 5s cancel window) with emergency category selection (`Personal Safety / Harassment`, `Being Followed`, `Medical / Accident`, `Vehicle Breakdown`, `Other`).
  - **Database Trusted Contact Lookup (`GET /api/citizen/lookup`):** Entering a trusted contact's mobile number looks up registered Citizen accounts in the database and sends a real emergency email (with live Google Maps coordinates) via Brevo/Resend, alongside live Control Room status tracking (`Active` → `Unit Dispatched` → `Resolved`).
  - Scoped SOS history (`user_uid`) so citizens see only their own alerts.

### 3. Operator Control Center Features
- **Traffic Command (`/operator`):**
  - Top 5 congested corridors and PCU-weighted adaptive green-signal recommendations.
  - **Manual Signal Overrides:** Force any junction signal to `Auto`, `Green`, or `Red` (`POST /api/signals/{segment_id}/override`), reflected live on citizen maps.
  - **Incident & Bottleneck Control:** Activate or clear road incidents (`POST/DELETE /api/incidents/road`) and switch traffic scenarios (`Normal`, `Peak Hour`, `Monsoon`).
- **Emergency Corridor (`/operator/emergency`):**
  - Dispatches ambulances with real OSRM street names, animated live route tracking, ETA countdown, and automatic **Green-Wave signal preemption** along intersecting corridors.
  - **Control Room CCTV Spot-Check:** Resolves disputed ambulance dispatches (`>20%` citizen "No" votes) via `POST /api/ambulance/{log_id}/cctv-verify` and marks corridors resolved (`POST /api/ambulance/{log_id}/resolve`).
- **SOS & Safety Queue (`/operator/sos-queue`):**
  - Unified WebSocket command feed of incoming Citizen SOS alerts, Safe Travel deviations, and pending Citizen Hazard reports (`Verify & Activate on Map` / `Dismiss`), with `Dispatch Unit` and `Resolve` actions synced live back to citizens.
- **Traffic Analytics & Planning (`/operator/analytics`):**
  - Live congestion time-series chart (`TrafficSnapshot`), fleet mix bar, spatial incident heatmap, dynamic corridor gap scoring, and infrastructure budget allocator.

---

## Project Structure

```text
urbanshield/
├── backend/
│   ├── main.py             # FastAPI app, REST endpoints, WebSocket manager
│   ├── auth.py             # Operator & Citizen JWT, PBKDF2 hashing, Brevo/Resend/SMTP email
│   ├── models.py           # SQLAlchemy ORM models (PostgreSQL / SQLite) + auto-migrations
│   ├── simulation.py       # Persistent flowing vehicle simulation & scenarios
│   ├── congestion.py       # PCU signal timing, Green-Wave preemption, signal overrides
│   ├── corridor.py         # OSRM routing, street extraction, congestion route scoring
│   ├── whatsapp.py         # Optional Twilio WhatsApp emergency formatting & delivery
│   ├── requirements.txt
│   ├── .env.example
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── App.jsx                         # Citizen & Operator portal shells + mobile bottom nav
│   │   ├── config.js                       # API_BASE & WebSocket URL resolution
│   │   ├── index.css                       # Tailwind styles, dark-mode map filters, autofill rules
│   │   ├── auth/AuthProvider.jsx           # Dual Citizen & Operator JWT session context
│   │   ├── hooks/useApi.js                 # WebSocket + polling fallback & typed API client
│   │   ├── hooks/useTheme.js               # Dark / Light theme state
│   │   ├── pages/Login.jsx                 # Citizen Sign In (phone+password) & Sign Up (Email OTP)
│   │   ├── pages/OperatorLogin.jsx         # Operator Control Center login
│   │   └── components/
│   │       ├── MapTileLayer.jsx            # Shared OpenStreetMap TileLayer
│   │       ├── TrafficMap.jsx              # Live map, signals, overrides, hazard reporting
│   │       ├── SafeTravel.jsx              # Congestion-scored routing & deviation monitor
│   │       ├── SilentSOS.jsx               # Hold-to-trigger SOS + DB contact lookup
│   │       ├── EmergencyCorridor.jsx       # Ambulance Green-Wave dispatch & CCTV audit
│   │       ├── OperatorSOSQueue.jsx        # Operator SOS, deviation & citizen hazard queue
│   │       └── CityPlanner.jsx             # Traffic analytics, trend chart & budget planner
│   ├── .env.example
│   ├── .env.production
│   ├── package.json
│   └── Dockerfile
├── docker-compose.yml
└── README.md
```

---

## Quick Start (Local Development)

### Option A: Local (Python + Node)

**1. Backend**
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
API runs at `http://localhost:8000` (interactive docs at `http://localhost:8000/docs`).

**2. Frontend**
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` (Vite proxies `/api` and `/ws` to `localhost:8000`).

### Option B: Docker Compose
```bash
docker-compose up --build
```

---

## Deployment (Vercel + Render + Neon)

### 1. Database (Neon Serverless PostgreSQL)
1. Create a free PostgreSQL project on [Neon](https://neon.tech) and copy the **unpooled** connection string (`postgresql://...?sslmode=require`).
2. Add it as `DATABASE_URL` in Render so Citizen accounts, OTPs, and SOS logs persist across redeploys.

### 2. Backend (Render)
- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
- **Environment Variables:**
  - `DATABASE_URL` — Neon PostgreSQL connection string
  - `JWT_SECRET` — Secret key for signing Citizen & Operator JWTs
  - `OPERATOR_USERNAME` / `OPERATOR_PASSWORD` — Control Center credentials (defaults: `operator` / `UrbanShield@2026`)
  - `BREVO_API_KEY` & `EMAIL_FROM` — For Email OTP and SOS emergency emails over HTTPS port 443 *(Render Free Tier blocks outbound SMTP ports 25/465/587)*
  - `CORS_ORIGINS` — Comma-separated allowed frontend origins (e.g. your Vercel URL)
  - Optional: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`

### 3. Frontend (Vercel)
- **Root Directory:** `frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables** (defaults configured in `frontend/.env.production`):
  - `VITE_API_URL` = `https://<your-render-service>.onrender.com/api`
  - `VITE_WS_URL` = `wss://<your-render-service>.onrender.com/ws`

---

## License

MIT
