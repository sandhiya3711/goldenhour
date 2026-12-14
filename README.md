# GoldenHour — Road Safety & Emergency Care Platform

GoldenHour is a full-stack road safety, rider sensor onboarding, multi-sensor crash detection, and emergency trauma dispatch platform connecting **Riders**, **Control Room Dispatchers**, and **Verified Hospitals** in real time.

## Key Features

### 1. Rider Registration, OTP Verification & Sensor Onboarding
- **Separate Rider Registration & Login** with mobile OTP verification, vehicle type, emergency contact, and medical profile (blood group, known allergies, medical notes).
- **"Let's prepare your phone" Onboarding**:
  - Explains built-in smartphone **Accelerometer**, **Gyroscope**, and **GPS** sensors without making third-party apps mandatory.
  - **Enable sensors and continue**: requests motion (`DeviceMotionEvent` / `DeviceOrientationEvent`) and geolocation permissions, discloses why background location is needed during active rides (and explicitly notes browser background limitations vs. native mobile services), runs a **Live Sensor Compatibility Screen** with **`Start sensor test`** (which never triggers emergency alerts), and activates ride monitoring.
  - **Skip for now**: allows continuing with a clear warning that automatic crash detection is **INACTIVE**, never falsely marking monitoring active, and keeps sensor setup accessible under **Profile & Sensors**.
  - **Optional Sensor Testing App**: links directly to *Physics Toolbox Sensor Suite* on Google Play (`com.chrystianvieyra.physicstoolboxsuite`) and Apple App Store (`id1527872013`), strictly optional and independent of GoldenHour's direct sensor access.

### 2. Multi-Sensor Crash Detection & 20-Second Confirmation
- Multi-factor crash classifier (`shared/crashDetection.ts`) analyzing impact G-force, jerk, gyroscope angular rate, orientation tilt delta, GPS speed drop, and active ride gating.
- Separates `POSSIBLE_CRASH` from `NORMAL_BRAKING`, `ROAD_POTHOLE`, `PHONE_DROP`, and `SUDDEN_TURN`.
- Displays a **20-second confirmation countdown** with **`I'm OK, cancel`** and **`Send help now`**, automatically dispatching the alert if unanswered.
- **Strict Environment Separation**: keeps **Production Mode** (real device hardware sensors) strictly isolated from **Demo Sandbox Mode** (simulated scenarios that never notify real hospitals).
- **Offline SMS Fallback**: queues emergency payloads locally when offline and prepares native/carrier SMS fallback without falsely claiming delivery before confirmation.

### 3. Patient Location Module, Control Room & Hospital Portals
- **Patient Location & Nearby Availability**: live GPS map, verified nearby hospital list ranked by distance, available ER beds, ready ambulance units, and an **"Ambulance On The Way!"** pop-up notification.
- **Control Room Portal**: authorized dispatcher sign-in, live incoming accident pop-up with exact crash coordinates/map, nearest verified hospital details, ambulance assignment (`PENDING_CONFIRMATION`), hospital verification directory, and separated Live Production vs. Demo Sandbox queues.
- **Hospital Portal**: verified-facility enforcement (`403` blocked for unverified facilities), incoming emergency pop-up with exact accident location and Google Maps ambulance route, **`Confirm Assignment & Accept Patient`** / **`Decline / Redirect`**, and treatment progression (`IN_TREATMENT` → `TREATED`).
- **Isolated Demo Sandbox Hospital**: dedicated training hospital login (`demo-hospital@goldenhour.local`) to accept and test `DEMO` dispatches without touching real hospitals.

### 4. Native Android & iOS Sensor Bridges
- `native-modules/GoldenHourSensorBridge.ts`: TypeScript native bridge contract.
- `native-modules/android/GoldenHourSensorModule.kt`: Android `SensorManager` (`TYPE_ACCELEROMETER`, `TYPE_GYROSCOPE`), `FusedLocationProviderClient`, `ForegroundService`, and `SmsManager` offline SMS fallback.
- `native-modules/ios/GoldenHourSensorModule.swift`: iOS `CoreMotion` (`CMMotionManager`), `CoreLocation` (`CLLocationManager` with background updates), and `MessageUI`.

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js 22, Express, built-in `node:sqlite`, HMAC-SHA256 RBAC tokens, Server-Sent Events (`/api/stream`)
- **Tests**: Node built-in test runner (`tsx --test`)

## Local Setup & Commands

```bash
# Install dependencies
npm install

# Run development mode (API on :4000 + Vite HMR on :5173)
npm run dev

# Build production bundle and start server on http://localhost:4000
npm run build
npm start

# Typecheck & run automated tests
npx tsc --noEmit
npm test
```

## Local Seeded Test Accounts

| Portal | Email / Mobile | Password / Auth | Notes |
| --- | --- | --- | --- |
| **Rider** | `+919876543210` | OTP (local preview shown) | Or register a new rider |
| **Control Room (Authorized)** | `dispatch@goldenhour.local` | `control123` | Full triage & dispatch access |
| **Control Room (Unauthorized)** | `trainee@goldenhour.local` | `trainee123` | Tests `403` authorization block |
| **Hospital (Verified)** | `er@apollotrauma.local` | `hospital123` | Receives production alerts only |
| **Hospital (Unverified)** | `pending@cityclinic.local` | `pending123` | Tests verification gate |
| **Hospital (Demo Sandbox)** | `demo-hospital@goldenhour.local` | `demo123` | Accepts Demo Sandbox alerts only |

## Project Structure

```text
goldenhour/
├── native-modules/
│   ├── GoldenHourSensorBridge.ts
│   ├── android/GoldenHourSensorModule.kt
│   └── ios/GoldenHourSensorModule.swift
├── server/
│   ├── app.ts
│   ├── auth.ts
│   ├── db.ts
│   └── index.ts
├── shared/
│   ├── crashDetection.ts
│   └── types.ts
├── src/
│   ├── components/
│   │   ├── control/ControlRoomPortal.tsx
│   │   ├── hospital/HospitalPortal.tsx
│   │   ├── rider/
│   │   │   ├── CrashCountdownModal.tsx
│   │   │   ├── RiderAuthView.tsx
│   │   │   ├── RiderDashboard.tsx
│   │   │   └── SensorOnboardingView.tsx
│   │   ├── HeartbeatBackground.tsx
│   │   ├── IncidentLocationMap.tsx
│   │   └── StatusBadge.tsx
│   ├── services/
│   │   ├── api.ts
│   │   └── sensorService.ts
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
└── tests/
    ├── api.test.ts
    └── crashDetection.test.ts
```
