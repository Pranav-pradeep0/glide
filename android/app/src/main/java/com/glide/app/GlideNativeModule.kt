package com.glide.app

import android.content.ClipboardManager
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import com.glide.app.player.BackgroundWork
import com.glide.app.player.GlidePlayerView
import com.glide.app.player.LinkChecker
import com.glide.app.smb.PhoneSignIn

/**
 * Build info for JS: [API_LEVEL] (shown in Settings > Version), version and the .env strings.
 * Also text shared to Glide (an addon link from the share sheet): [takeSharedText] for the
 * text that started the app, [EVENT_SHARED_TEXT] for text shared while it runs. And the
 * clipboard's text, for the Add addon sheet's Paste button and copied-link offer. And, on a TV,
 * the page a phone sends an addon link from ([servePhoneLink]).
 */
class GlideNativeModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    init {
        // Wi-Fi ↔ mobile data while a page is open: the sources re-rank ([EVENT_NETWORK]).
        reactContext.getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = emitNetwork()
            override fun onLost(network: Network) = emitNetwork()
            // Android blocks a backgrounded app's network (activeNetwork reads null: "none"), and
            // says only this when it lets it back: without it the app stayed on "none" after a switch.
            override fun onBlockedStatusChanged(network: Network, blocked: Boolean) = emitNetwork()
        })
        LinkChecker.attach(reactContext) { results ->
            if (reactApplicationContext.hasActiveReactInstance()) {
                reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit(LinkChecker.EVENT, Arguments.makeNativeMap(results))
            }
        }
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
        "lowMemory" to LowMemory.on,
        "tracing" to Trace.on,
        "clock24" to android.text.format.DateFormat.is24HourFormat(reactApplicationContext),
    )

    /** JS's lines for the test build's diagnostics file ([Trace]). */
    @ReactMethod
    fun trace(area: String, msg: String) = Trace.log(area, msg)

    /** Test build: `[mem]` line (JVM, native, free memory) for [label]; see [Trace.mem]. */
    @ReactMethod
    fun traceMem(label: String) = Trace.mem(reactApplicationContext, label)

    /** What this device plays well ([VideoCaps]); synchronous: cached by a start-up thread. */
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun videoCaps(): com.facebook.react.bridge.WritableMap = Arguments.makeNativeMap(VideoCaps.get(reactApplicationContext))

    /** Play or pause the player view [tag] now. A view command would wait for the screen's redraw. */
    @ReactMethod
    fun setPlayerPaused(tag: Int, paused: Boolean) {
        UiThreadUtil.runOnUiThread {
            reactApplicationContext.currentActivity?.findViewById<View>(tag)?.let { (it as? GlidePlayerView)?.setPaused(paused) }
        }
    }

    // Link checks ([LinkChecker]) own their queue; these only pass JS's calls on.
    /** `links`: `{ url, headers?, kind? }` in the order to check them. */
    @ReactMethod
    fun checkLinks(net: String, links: ReadableArray) {
        LinkChecker.checkLinks(net, (0 until links.size()).mapNotNull { links.getMap(it) }.map { m ->
            LinkChecker.Link(m.getString("url")!!, m.getMap("headers")?.toHashMap()?.mapValues { it.value.toString() } ?: emptyMap(), m.getString("kind"))
        })
    }

    @ReactMethod
    fun cancelWaiting() { LinkChecker.cancelWaiting() }

    @ReactMethod
    fun forgetLinks(urls: ReadableArray) { LinkChecker.forgetLinks((0 until urls.size()).mapNotNull { urls.getString(it) }.toSet()) }

    @ReactMethod
    fun markFailed(url: String, net: String, host: String?) { LinkChecker.markFailed(url, net, host) }

    @ReactMethod
    fun holdChecks() { LinkChecker.hold() }

    @ReactMethod
    fun releaseChecks() { LinkChecker.release() }

    /** Every link result so far, `{ net: { url: fields } }`: JS reads it once on start, then hears [LinkChecker.EVENT]. */
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun linkResults(): com.facebook.react.bridge.WritableMap = Arguments.makeNativeMap(LinkChecker.results())

    @ReactMethod
    fun setCrashReportsEnabled(enabled: Boolean) = CrashReports.setEnabled(reactApplicationContext, enabled)

    /**
     * The connection right now, for picking a source (docs/ux-overhaul.md §4): `wifi`, `mobile`,
     * `wired`, `other` or `none`, and whether Android counts it as paid-for data (metered: mobile
     * data, a phone's hotspot). Synchronous: one cheap system call, read as the sources rank.
     */
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun network(): com.facebook.react.bridge.WritableMap {
        val cm = reactApplicationContext.getSystemService(ConnectivityManager::class.java)
        val caps = cm?.activeNetwork?.let { cm.getNetworkCapabilities(it) }
        val kind = when {
            caps == null -> "none"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "wired"
            else -> "other"
        }
        return Arguments.createMap().apply {
            putString("kind", kind)
            putBoolean("metered", cm?.isActiveNetworkMetered ?: false)
        }
    }

    private var lastNet: String? = null
    private fun emitNetwork() {
        val now = network().toHashMap().toString()
        if (now != lastNet) Trace.log("net", "connection $now")
        lastNet = now
        if (!reactApplicationContext.hasActiveReactInstance()) return
        reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            ?.emit(EVENT_NETWORK, network())
    }

    /** The text shared to start the app, once: null after the first call. */
    @ReactMethod
    fun takeSharedText(promise: Promise) {
        promise.resolve(reactApplicationContext.currentActivity?.intent?.let(::take))
    }

    /** The clipboard's text, or null. Android 10+ lets only the app on screen read it. */
    @ReactMethod
    fun readClipboard(promise: Promise) {
        val clip = reactApplicationContext.getSystemService(ClipboardManager::class.java)?.primaryClip
        promise.resolve(clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(reactApplicationContext)?.toString())
    }

    /**
     * TV: serves [PhoneSignIn.addonForm] on the LAN and resolves `{ url, qr }`, `qr` a PNG data
     * URI (docs/addons.md S10). Each link the phone sends arrives as an [EVENT_PHONE_LINK] event.
     */
    @ReactMethod
    fun servePhoneLink(promise: Promise) = BackgroundWork.submit(promise) {
        val url = PhoneSignIn.start(PhoneSignIn.addonForm) { sent ->
            reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                ?.emit(EVENT_PHONE_LINK, sent["link"])
        }
        promise.resolve(Arguments.createMap().apply {
            putString("url", url)
            putString("qr", PhoneSignIn.qrPng(url))
        })
    }

    @ReactMethod
    fun stopPhoneLink() = PhoneSignIn.stop()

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
        const val API_LEVEL = 48
        const val EVENT_SHARED_TEXT = "GlideSharedText"
        const val EVENT_PHONE_LINK = "GlidePhoneLink"
        const val EVENT_NETWORK = "GlideNetwork"
    }

    class Package : ReactPackage {
        override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
            listOf(GlideNativeModule(reactContext), Secrets.Module(reactContext))

        override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
            listOf(KeyboardInsetView.Manager())
    }
}
