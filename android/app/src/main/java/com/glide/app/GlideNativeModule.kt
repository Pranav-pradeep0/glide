package com.glide.app

import android.content.Intent
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

/**
 * Build info for JS: [API_LEVEL] (shown in Settings > Version), version and the .env strings.
 * Also text shared to Glide (an addon link from the share sheet): [takeSharedText] for the
 * text that started the app, [EVENT_SHARED_TEXT] for text shared while it runs.
 */
class GlideNativeModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    init {
        reactContext.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onNewIntent(intent: Intent) {
                take(intent)?.let {
                    reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                        .emit(EVENT_SHARED_TEXT, it)
                }
            }
        })
    }

    override fun getName(): String = NAME

    override fun getConstants(): Map<String, Any> = mapOf(
        "apiLevel" to API_LEVEL,
        "versionName" to BuildConfig.VERSION_NAME,
        "versionCode" to BuildConfig.VERSION_CODE,
        "env" to BuildConfig.JS_ENV,
    )

    @ReactMethod
    fun setCrashReportsEnabled(enabled: Boolean) = CrashReports.setEnabled(reactApplicationContext, enabled)

    /** The text shared to start the app, once: null after the first call. */
    @ReactMethod
    fun takeSharedText(promise: Promise) {
        promise.resolve(reactApplicationContext.currentActivity?.intent?.let(::take))
    }

    // Required by NativeEventEmitter.
    @ReactMethod fun addListener(eventName: String) = Unit
    @ReactMethod fun removeListeners(count: Double) = Unit

    /** ACTION_SEND text, removed from the intent so a recreated Activity doesn't deliver it again. */
    private fun take(intent: Intent): String? {
        if (intent.action != Intent.ACTION_SEND || intent.type != "text/plain") return null
        return intent.getStringExtra(Intent.EXTRA_TEXT).also { intent.removeExtra(Intent.EXTRA_TEXT) }
    }

    companion object {
        const val NAME = "GlideNative"
        const val API_LEVEL = 27
        const val EVENT_SHARED_TEXT = "GlideSharedText"
    }

    class Package : ReactPackage {
        override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
            listOf(GlideNativeModule(reactContext), Secrets.Module(reactContext))

        override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
            listOf(KeyboardInsetView.Manager())
    }
}
