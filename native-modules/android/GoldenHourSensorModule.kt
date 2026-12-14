package com.goldenhour.sensors

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.android.gms.location.*
import kotlin.math.sqrt

/**
 * Native Android SensorManager + FusedLocationProviderClient + ForegroundService + SmsManager module.
 * Provides hardware accelerometer, gyroscope, and continuous ride GPS telemetry for GoldenHour.
 */
class GoldenHourSensorModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), SensorEventListener {

    private val sensorManager =
        reactContext.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val fusedLocationClient =
        LocationServices.getFusedLocationProviderClient(reactContext)

    private var accelSensor: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private var gyroSensor: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private var locationCallback: LocationCallback? = null

    override fun getName(): String = "GoldenHourSensorModule"

    @ReactMethod
    fun getSensorHardwareStatus(promise: Promise) {
        val result = Arguments.createMap().apply {
            putBoolean("hasAccelerometer", accelSensor != null)
            putBoolean("hasGyroscope", gyroSensor != null)
            putBoolean("hasGps", reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_LOCATION_GPS))
            putString("platform", "native-android")
        }
        promise.resolve(result)
    }

    @ReactMethod
    fun startForegroundRideMonitoring(promise: Promise) {
        val fineGranted = ContextCompat.checkSelfPermission(
            reactContext, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        if (!fineGranted) {
            promise.reject("PERMISSION_DENIED", "Fine location permission is required for active ride monitoring.")
            return
        }

        accelSensor?.let {
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
        }
        gyroSensor?.let {
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
        }

        val locationRequest = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
            .setMinUpdateIntervalMillis(500L)
            .build()

        locationCallback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.lastLocation?.let { emitGps(it) }
            }
        }

        try {
            fusedLocationClient.requestLocationUpdates(
                locationRequest,
                locationCallback!!,
                Looper.getMainLooper()
            )
            val serviceIntent = Intent(reactContext, RideMonitorForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                reactContext.startForegroundService(serviceIntent)
            } else {
                reactContext.startService(serviceIntent)
            }
            promise.resolve(true)
        } catch (ex: SecurityException) {
            promise.reject("LOCATION_SECURITY_ERROR", ex.message)
        }
    }

    @ReactMethod
    fun stopForegroundRideMonitoring(promise: Promise) {
        sensorManager.unregisterListener(this)
        locationCallback?.let { fusedLocationClient.removeLocationUpdates(it) }
        reactContext.stopService(Intent(reactContext, RideMonitorForegroundService::class.java))
        promise.resolve(true)
    }

    @ReactMethod
    fun sendOfflineSms(phoneNumber: String, body: String, promise: Promise) {
        val smsGranted = ContextCompat.checkSelfPermission(
            reactContext, Manifest.permission.SEND_SMS
        ) == PackageManager.PERMISSION_GRANTED

        if (!smsGranted) {
            promise.reject("SMS_PERMISSION_DENIED", "SEND_SMS permission is required for offline emergency fallback.")
            return
        }

        try {
            val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                reactContext.getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            val parts = smsManager.divideMessage(body)
            smsManager.sendMultipartTextMessage(phoneNumber, null, parts, null, null)
            val map = Arguments.createMap().apply {
                putBoolean("queued", true)
                putBoolean("carrierAck", false) // Honest status: carrier PendingIntent needed for delivery confirmation
            }
            promise.resolve(map)
        } catch (ex: Exception) {
            promise.reject("SMS_FAILED", ex.message)
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        val payload = Arguments.createMap()
        val x = event.values[0].toDouble()
        val y = event.values[1].toDouble()
        val z = event.values[2].toDouble()
        payload.putDouble("x", x)
        payload.putDouble("y", y)
        payload.putDouble("z", z)
        payload.putDouble("timestamp", System.currentTimeMillis().toDouble())

        when (event.sensor.type) {
            Sensor.TYPE_ACCELEROMETER -> {
                val mag = sqrt(x * x + y * y + z * z)
                payload.putDouble("magnitudeMs2", mag)
                payload.putDouble("magnitudeG", mag / 9.80665)
                emitEvent("GoldenHourAccelerometer", payload)
            }
            Sensor.TYPE_GYROSCOPE -> {
                val radToDeg = 57.2957795
                val gx = x * radToDeg
                val gy = y * radToDeg
                val gz = z * radToDeg
                payload.putDouble("x", gx)
                payload.putDouble("y", gy)
                payload.putDouble("z", gz)
                payload.putDouble("angularSpeedDegPerSec", sqrt(gx * gx + gy * gy + gz * gz))
                emitEvent("GoldenHourGyroscope", payload)
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun emitGps(location: Location) {
        val payload = Arguments.createMap().apply {
            putDouble("lat", location.latitude)
            putDouble("lng", location.longitude)
            putDouble("speedMs", location.speed.toDouble())
            putDouble("speedKmh", location.speed * 3.6)
            putDouble("accuracyM", location.accuracy.toDouble())
            putDouble("heading", location.bearing.toDouble())
            putDouble("timestamp", System.currentTimeMillis().toDouble())
        }
        emitEvent("GoldenHourGps", payload)
    }

    private fun emitEvent(name: String, params: WritableMap) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(name, params)
    }
}

class RideMonitorForegroundService : Service() {
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val channelId = "goldenhour_ride_monitor"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                "GoldenHour Active Ride Monitoring",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
        val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
                .setContentTitle("GoldenHour Crash Protection Active")
                .setContentText("Monitoring accelerometer, gyroscope, and GPS during your ride.")
                .setSmallIcon(android.R.drawable.ic_menu_compass)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
                .setContentTitle("GoldenHour Crash Protection Active")
                .build()
        }
        startForeground(1042, notification)
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
