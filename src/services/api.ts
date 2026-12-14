import type {
  AlertEnvironment,
  AuthUser,
  BloodGroup,
  CrashClassification,
  EmergencyAlert,
  HospitalProfile,
  SensorSetupStatus,
  VehicleType,
} from '../../shared/types.ts';

const TOKEN_STORAGE_KEY = 'goldenhour_session_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getMe: () => apiFetch<{ user: AuthUser }>('/api/auth/me'),

  requestRiderOtp: (payload: {
    purpose: 'REGISTER' | 'LOGIN';
    mobileNumber: string;
    fullName?: string;
    emergencyContactName?: string;
    emergencyContactNumber?: string;
    bloodGroup?: BloodGroup;
    allergies?: string;
    medicalInfo?: string;
    vehicleType?: VehicleType;
  }) =>
    apiFetch<{
      otpSessionId: string;
      expiresInSeconds: number;
      devOtpPreview: string;
      message: string;
    }>('/api/auth/rider/request-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyRiderOtp: (payload: { otpSessionId: string; code: string }) =>
    apiFetch<{
      token: string;
      user: AuthUser;
      redirectTo: 'SENSOR_SETUP' | 'DASHBOARD';
    }>('/api/auth/rider/verify-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  hospitalLogin: (email: string, password: string) =>
    apiFetch<{ token: string; user: HospitalProfile }>('/api/auth/hospital/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  hospitalRegister: (payload: {
    name: string;
    email: string;
    password: string;
    phone: string;
    traumaLevel: string;
    availableBeds: number;
    ambulanceUnits: number;
  }) =>
    apiFetch<{ token: string; user: HospitalProfile }>('/api/auth/hospital/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  controlRoomLogin: (email: string, password: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/control-room/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  updateSensorStatus: (sensorSetupStatus: SensorSetupStatus, monitoringActive: boolean) =>
    apiFetch<{ user: AuthUser }>('/api/rider/sensor-status', {
      method: 'PATCH',
      body: JSON.stringify({ sensorSetupStatus, monitoringActive }),
    }),

  updateRiderProfile: (payload: {
    emergencyContactName?: string;
    emergencyContactNumber?: string;
    bloodGroup?: BloodGroup;
    allergies?: string;
    medicalInfo?: string;
    vehicleType?: VehicleType;
  }) =>
    apiFetch<{ user: AuthUser }>('/api/rider/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createAlert: (payload: {
    coordinates: { lat: number; lng: number; accuracyM: number | null };
    impactForceG: number;
    vehicleSpeedKmh: number;
    confidenceScore: number;
    classification: CrashClassification;
    environment: AlertEnvironment;
    offlineFallbackUsed: boolean;
    triggerMethod: 'AUTO_TIMEOUT' | 'MANUAL_SOS';
  }) =>
    apiFetch<{ alert: EmergencyAlert }>('/api/alerts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAlerts: () => apiFetch<{ alerts: EmergencyAlert[] }>('/api/alerts'),

  cancelAlert: (alertId: string) =>
    apiFetch<{ alert: EmergencyAlert }>(`/api/alerts/${alertId}/cancel`, {
      method: 'POST',
    }),

  getNearbyHospitals: (lat?: number, lng?: number) => {
    const qs =
      lat !== undefined && lng !== undefined ? `?lat=${lat}&lng=${lng}` : '';
    return apiFetch<{
      hospitals: {
        id: string;
        name: string;
        lat: number;
        lng: number;
        traumaLevel: string;
        availableBeds: number;
        ambulanceUnits: number;
        phone: string;
        distanceKm: number | null;
      }[];
    }>(`/api/rider/nearby-hospitals${qs}`);
  },

  getHospitals: (lat?: number, lng?: number) => {
    const qs =
      lat !== undefined && lng !== undefined ? `?lat=${lat}&lng=${lng}` : '';
    return apiFetch<{
      hospitals: (HospitalProfile & { distanceKm: number | null })[];
    }>(`/api/hospitals${qs}`);
  },

  verifyHospital: (hospitalId: string, verified: boolean) =>
    apiFetch<{ hospital: HospitalProfile }>(`/api/hospitals/${hospitalId}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ verified }),
    }),

  dispatchAlert: (
    alertId: string,
    payload: { hospitalId?: string; ambulanceUnit: string; etaMinutes: number }
  ) =>
    apiFetch<{ alert: EmergencyAlert }>(`/api/alerts/${alertId}/dispatch`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  confirmHospitalAssignment: (
    alertId: string,
    decision: 'CONFIRMED' | 'DECLINED',
    note?: string
  ) =>
    apiFetch<{ alert: EmergencyAlert }>(`/api/alerts/${alertId}/hospital-confirm`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  updateHospitalAlertStatus: (
    alertId: string,
    status: 'HOSPITAL_NOTIFIED' | 'IN_TREATMENT' | 'TREATED',
    note?: string
  ) =>
    apiFetch<{ alert: EmergencyAlert }>(`/api/alerts/${alertId}/hospital-status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    }),
};
