import type {
  AccelerometerReading,
  GpsReading,
  GyroscopeReading,
  OrientationReading,
  PermissionStateValue,
  SensorAvailabilityReport,
} from '../shared/types.ts';

export interface NativeSensorBridgeInterface {
  isNativeAvailable(): boolean;
  requestMotionPermission(): Promise<PermissionStateValue>;
  requestLocationPermission(backgroundForRide: boolean): Promise<PermissionStateValue>;
  checkAvailability(): Promise<SensorAvailabilityReport>;
  startListening(handlers: {
    onAccelerometer: (reading: AccelerometerReading) => void;
    onGyroscope: (reading: GyroscopeReading) => void;
    onOrientation: (reading: OrientationReading) => void;
    onGps: (reading: GpsReading) => void;
    onPermissionRevoked: (detail: string) => void;
  }): () => void;
  sendOfflineEmergencySms(recipientNumber: string, messageBody: string): Promise<{
    initiated: boolean;
    confirmed: boolean;
    channel: string;
  }>;
}

// React Native NativeModules contract expected when compiled into the mobile shell
export interface ReactNativeGoldenHourModule {
  requestMotionPermissions(): Promise<'granted' | 'denied'>;
  requestLocationPermissions(requireBackground: boolean): Promise<'granted' | 'denied'>;
  getSensorHardwareStatus(): Promise<{
    hasAccelerometer: boolean;
    hasGyroscope: boolean;
    hasGps: boolean;
    platform: 'native-android' | 'native-ios';
  }>;
  startForegroundRideMonitoring(): Promise<boolean>;
  stopForegroundRideMonitoring(): Promise<boolean>;
  sendOfflineSms(phoneNumber: string, body: string): Promise<{ queued: boolean; carrierAck: boolean }>;
}

export function getNativeModuleIfPresent(): ReactNativeGoldenHourModule | null {
  const globalAny = globalThis as Record<string, unknown>;
  const rnModules = globalAny?.__GOLDENHOUR_NATIVE_BRIDGE__ as
    | ReactNativeGoldenHourModule
    | undefined;
  return rnModules ?? null;
}
