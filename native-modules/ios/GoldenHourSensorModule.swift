import Foundation
import CoreMotion
import CoreLocation
import MessageUI

/**
 * Native iOS CoreMotion (CMMotionManager) + CoreLocation (CLLocationManager) bridge for GoldenHour.
 * Supports foreground and background ride location updates when Always authorization is granted.
 */
@objc(GoldenHourSensorModule)
class GoldenHourSensorModule: RCTEventEmitter, CLLocationManagerDelegate {
    private let motionManager = CMMotionManager()
    private let locationManager = CLLocationManager()

    override init() {
        super.init()
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        locationManager.allowsBackgroundLocationUpdates = true
        locationManager.pausesLocationUpdatesAutomatically = false
    }

    override func supportedEvents() -> [String]! {
        return ["GoldenHourAccelerometer", "GoldenHourGyroscope", "GoldenHourGps"]
    }

    @objc
    func getSensorHardwareStatus(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
        resolve([
            "hasAccelerometer": motionManager.isAccelerometerAvailable,
            "hasGyroscope": motionManager.isGyroAvailable,
            "hasGps": CLLocationManager.locationServicesEnabled(),
            "platform": "native-ios"
        ])
    }

    @objc
    func requestLocationPermissions(_ requireBackground: Bool, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
        if requireBackground {
            locationManager.requestAlwaysAuthorization()
        } else {
            locationManager.requestWhenInUseAuthorization()
        }
        let status = locationManager.authorizationStatus
        let granted = status == .authorizedAlways || status == .authorizedWhenInUse
        resolve(granted ? "granted" : "denied")
    }

    @objc
    func startForegroundRideMonitoring(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
        let interval = 1.0 / 50.0
        if motionManager.isAccelerometerAvailable {
            motionManager.accelerometerUpdateInterval = interval
            motionManager.startAccelerometerUpdates(to: .main) { [weak self] data, _ in
                guard let d = data else { return }
                let g = 9.80665
                let ax = d.acceleration.x * g
                let ay = d.acceleration.y * g
                let az = d.acceleration.z * g
                let magMs2 = sqrt(ax * ax + ay * ay + az * az)
                self?.sendEvent(withName: "GoldenHourAccelerometer", body: [
                    "x": ax,
                    "y": ay,
                    "z": az,
                    "magnitudeMs2": magMs2,
                    "magnitudeG": magMs2 / g,
                    "timestamp": Date().timeIntervalSince1970 * 1000
                ])
            }
        }

        if motionManager.isGyroAvailable {
            motionManager.gyroUpdateInterval = interval
            motionManager.startGyroUpdates(to: .main) { [weak self] data, _ in
                guard let d = data else { return }
                let radToDeg = 57.2957795
                let gx = d.rotationRate.x * radToDeg
                let gy = d.rotationRate.y * radToDeg
                let gz = d.rotationRate.z * radToDeg
                self?.sendEvent(withName: "GoldenHourGyroscope", body: [
                    "x": gx,
                    "y": gy,
                    "z": gz,
                    "angularSpeedDegPerSec": sqrt(gx * gx + gy * gy + gz * gz),
                    "timestamp": Date().timeIntervalSince1970 * 1000
                ])
            }
        }

        locationManager.startUpdatingLocation()
        resolve(true)
    }

    @objc
    func stopForegroundRideMonitoring(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
        motionManager.stopAccelerometerUpdates()
        motionManager.stopGyroUpdates()
        locationManager.stopUpdatingLocation()
        resolve(true)
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        let speedMs = max(0, loc.speed)
        sendEvent(withName: "GoldenHourGps", body: [
            "lat": loc.coordinate.latitude,
            "lng": loc.coordinate.longitude,
            "speedMs": speedMs,
            "speedKmh": speedMs * 3.6,
            "accuracyM": loc.horizontalAccuracy,
            "heading": loc.course,
            "timestamp": Date().timeIntervalSince1970 * 1000
        ])
    }
}
