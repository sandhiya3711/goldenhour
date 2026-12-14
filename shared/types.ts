export type UserRole = 'RIDER' | 'HOSPITAL' | 'CONTROL_ROOM';

export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'Unknown';

export type VehicleType =
  | 'Motorcycle / Scooter'
  | 'Car / Sedan / SUV'
  | 'Bicycle / E-Bike'
  | 'Auto-Rickshaw'
  | 'Commercial / Delivery EV';

export type SensorSetupStatus = 'NOT_STARTED' | 'SKIPPED' | 'COMPATIBILITY_PASSED' | 'ACTIVE';

export type HardwareSensorState =
  | 'AVAILABLE'
  | 'UNAVAILABLE'
  | 'PERMISSION_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'CHECKING';

export type PermissionStateValue = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown';

export type AlertEnvironment = 'production' | 'demo';

export type AlertStatus =
  | 'CREATED'
  | 'DELIVERY_PENDING'
  | 'QUEUED_OFFLINE'
  | 'DELIVERED_TO_CONTROL_ROOM'
  | 'HOSPITAL_NOTIFIED'
  | 'AMBULANCE_DISPATCHED'
  | 'IN_TREATMENT'
  | 'TREATED'
  | 'CANCELLED';

export type HospitalConfirmationStatus =
  | 'UNASSIGNED'
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'DECLINED';

export type CrashClassification =
  | 'POSSIBLE_CRASH'
  | 'NORMAL_BRAKING'
  | 'ROAD_POTHOLE'
  | 'PHONE_DROP'
  | 'SUDDEN_TURN'
  | 'NORMAL_HANDLING'
  | 'IDLE';

export interface MedicalProfile {
  bloodGroup: BloodGroup;
  allergies: string;
  medicalInfo: string;
}

export interface EmergencyContact {
  name: string;
  number: string;
}

export interface RiderProfile {
  id: string;
  role: 'RIDER';
  fullName: string;
  mobileNumber: string;
  emergencyContact: EmergencyContact;
  medicalProfile: MedicalProfile;
  vehicleType: VehicleType;
  sensorSetupStatus: SensorSetupStatus;
  monitoringActive: boolean;
  createdAt: string;
}

export interface HospitalProfile {
  id: string;
  role: 'HOSPITAL';
  name: string;
  email: string;
  verified: boolean;
  lat: number;
  lng: number;
  traumaLevel: string;
  availableBeds: number;
  ambulanceUnits: number;
  phone: string;
}

export interface ControlRoomUser {
  id: string;
  role: 'CONTROL_ROOM';
  name: string;
  badgeId: string;
  email: string;
  authorized: boolean;
}

export type AuthUser = RiderProfile | HospitalProfile | ControlRoomUser;

export interface AccelerometerReading {
  x: number; // m/s^2
  y: number;
  z: number;
  magnitudeMs2: number;
  magnitudeG: number;
  timestamp: number;
}

export interface GyroscopeReading {
  x: number; // deg/s
  y: number;
  z: number;
  angularSpeedDegPerSec: number;
  timestamp: number;
}

export interface OrientationReading {
  alpha: number;
  beta: number;
  gamma: number;
  timestamp: number;
}

export interface GpsReading {
  lat: number;
  lng: number;
  speedMs: number | null;
  speedKmh: number | null;
  accuracyM: number | null;
  heading: number | null;
  timestamp: number;
}

export interface SensorTelemetrySnapshot {
  accelerometer: AccelerometerReading | null;
  gyroscope: GyroscopeReading | null;
  orientation: OrientationReading | null;
  gps: GpsReading | null;
  source: 'HARDWARE' | 'DEMO_SIMULATION' | 'UNAVAILABLE';
}

export interface SensorAvailabilityReport {
  accelerometer: HardwareSensorState;
  gyroscope: HardwareSensorState;
  gps: HardwareSensorState;
  motionPermission: PermissionStateValue;
  locationPermission: PermissionStateValue;
  backgroundExecutionNote: string;
  platform: 'web-mobile' | 'web-desktop' | 'native-android' | 'native-ios';
}

export interface CrashThresholds {
  /** Experimental peak G-force threshold contributing to score (not standalone trigger) */
  impactForceG: number;
  /** Sudden acceleration delta (jerk) in G/s */
  jerkGPerSec: number;
  /** Gyroscope rotation rate threshold in deg/s */
  rotationDegPerSec: number;
  /** Orientation pitch/roll shift threshold in degrees */
  orientationDeltaDeg: number;
  /** Minimum riding speed before event to distinguish drops/stationary handling (km/h) */
  minRidingSpeedKmh: number;
  /** Rapid speed drop ratio or km/h reduction */
  speedDropKmh: number;
  /** Multi-factor confidence percentage required to trigger 20s confirmation */
  confidenceThreshold: number;
}

export interface CrashFactorScores {
  impactScore: number;
  jerkScore: number;
  gyroScore: number;
  speedDropScore: number;
  orientationScore: number;
  activeRideGate: boolean;
}

export interface CrashAnalysisResult {
  classification: CrashClassification;
  confidenceScore: number;
  shouldTriggerConfirmation: boolean;
  factors: CrashFactorScores;
  metrics: {
    impactForceG: number;
    jerkGPerSec: number;
    peakRotationDegPerSec: number;
    orientationDeltaDeg: number;
    speedBeforeKmh: number;
    speedAfterKmh: number;
    speedDropKmh: number;
    freeFallDetected: boolean;
  };
  reasons: string[];
  timestamp: number;
}

export interface DeliveryReceipt {
  id: string;
  channel:
    | 'CONTROL_ROOM_API'
    | 'HOSPITAL_DISPATCH'
    | 'AMBULANCE_DISPATCH'
    | 'EMERGENCY_CONTACT_SMS'
    | 'OFFLINE_SMS_FALLBACK';
  recipientName: string;
  confirmed: boolean;
  statusDetail: string;
  timestamp: string;
}

export interface AlertTimelineEvent {
  timestamp: string;
  actor: string;
  status: AlertStatus;
  note: string;
}

export interface EmergencyAlert {
  id: string;
  riderId: string;
  riderName: string;
  riderMobile: string;
  vehicleType: VehicleType;
  crashTimestamp: string;
  coordinates: {
    lat: number;
    lng: number;
    accuracyM: number | null;
  };
  impactForceG: number;
  vehicleSpeedKmh: number;
  confidenceScore: number;
  classification: CrashClassification;
  medicalProfile: MedicalProfile;
  emergencyContact: EmergencyContact;
  status: AlertStatus;
  environment: AlertEnvironment;
  deliveryConfirmed: boolean;
  offlineFallbackUsed: boolean;
  smsPayloadPreview: string;
  deliveryReceipts: DeliveryReceipt[];
  assignedHospitalId: string | null;
  assignedHospitalName: string | null;
  assignedAmbulance: string | null;
  ambulanceEtaMinutes: number | null;
  hospitalConfirmationStatus: HospitalConfirmationStatus;
  hospitalConfirmedAt: string | null;
  hospitalConfirmationNote: string | null;
  timeline: AlertTimelineEvent[];
}
