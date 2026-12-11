package com.glide.app.orientation

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.os.Build
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.*
import com.glide.app.GlideBaseActivity

/**
 * Orientation requests for the Activity hosting the calling player.
 *
 * On screens 600dp and wider, Android 16 ignores requestedOrientation for apps targeting
 * 36+, so on tablets and unfolded foldables these are no-ops and the window follows the
 * device. JS should hide rotation lock there rather than offer a control that does nothing.
 */
class VideoOrientationModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String {
        return "VideoOrientation"
    }

    /**
     * On the UI thread: these methods arrive on the native-modules thread, and Activity
     * window state belongs to the main one.
     */
    private fun request(activityName: String, orientation: (Activity) -> Int) {
        // The player's own Activity, not the current one: that may be the other React tree's.
        UiThreadUtil.runOnUiThread {
            val activity = GlideBaseActivity.byName(activityName) ?: return@runOnUiThread
            activity.requestedOrientation = orientation(activity)
        }
    }

    /**
     * Where the camera cutout sits, as rects in dp in window coordinates (empty: none, or
     * Android 8). Insets only say how deep the cutout band is; the player needs the rects to
     * move just the controls that would sit behind a punch hole, not the whole edge.
     */
    @ReactMethod
    fun getCutoutRects(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            promise.resolve(Arguments.createArray())
            return
        }
        activity.runOnUiThread {
            val density = activity.resources.displayMetrics.density
            val rects = Arguments.createArray()
            activity.window.decorView.rootWindowInsets?.displayCutout?.boundingRects?.forEach { r ->
                rects.pushMap(Arguments.createMap().apply {
                    putDouble("left", (r.left / density).toDouble())
                    putDouble("top", (r.top / density).toDouble())
                    putDouble("right", (r.right / density).toDouble())
                    putDouble("bottom", (r.bottom / density).toDouble())
                })
            }
            promise.resolve(rects)
        }
    }

    /**
     * How far in from the left and right window edges, in dp, a touch belongs to the system's
     * Back gesture (0 with 3-button navigation). The player's swipe-seek starts only inside
     * them, so an edge swipe goes Back instead of seeking.
     */
    @ReactMethod
    fun getSystemGestureInsets(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.resolve(null)
            return
        }
        activity.runOnUiThread {
            val density = activity.resources.displayMetrics.density
            val insets = ViewCompat.getRootWindowInsets(activity.window.decorView)
                ?.getInsets(WindowInsetsCompat.Type.systemGestures())
            promise.resolve(insets?.let {
                Arguments.createMap().apply {
                    putDouble("left", (it.left / density).toDouble())
                    putDouble("right", (it.right / density).toDouble())
                }
            })
        }
    }

    /**
     * FULL_SENSOR: all four orientations the device supports, following how it is held even
     * with system auto-rotate off, since this Activity enforces it.
     */
    @ReactMethod
    fun enableAuto(activityName: String) = request(activityName) { ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR }

    /**
     * "Lock" means stop rotating: keep the current orientation's axis. Landscape stays
     * SENSOR_LANDSCAPE so a 180 degree flip still works.
     */
    @ReactMethod
    fun disableAuto(activityName: String) = request(activityName) { activity ->
        if (activity.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
    }

    /** Landscape either way up, regardless of the sensor's portrait reading (the subtitle editor). */
    @ReactMethod
    fun lockLandscape(activityName: String) = request(activityName) { ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE }

    /** Back to UNSPECIFIED: the system decides, usually following its own setting. */
    @ReactMethod
    fun release(activityName: String) = request(activityName) { ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
}
