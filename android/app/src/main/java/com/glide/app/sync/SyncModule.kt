package com.glide.app.sync

import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.glide.app.smb.Discovery
import com.glide.app.smb.PhoneSignIn
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * "Sync from device" for JS (docs/after-addons.md section 9): the TV's code and server, and the
 * phone's link and client. What is copied is JS's business (src/services/sync); this only carries
 * text, sealed. Links hold the key: never log one.
 */
class SyncModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    /** The code on screen, and the one whose copy is being saved. */
    private var server: SyncServer? = null
    private var received: SyncServer? = null

    init {
        context.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onNewIntent(intent: Intent) { take(intent)?.let { emit(EVENT_LINK, it) } }
        })
    }

    override fun getName() = "GlideSync"

    override fun getConstants(): Map<String, Any> = mapOf("deviceName" to
        (Settings.Global.getString(reactApplicationContext.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() } ?: Build.MODEL))

    /** TV: a new code in place of the last. Resolves `{ id, qr }`, `qr` a PNG data URI; the copy arrives as [EVENT_RECEIVED]. */
    @ReactMethod
    fun start(hello: String, promise: Promise) = work(promise) {
        val address = Discovery.ownAddress() ?: throw IOException("Not connected to a network")
        synchronized(this) {
            server?.stop()
            lateinit var next: SyncServer
            next = SyncServer(address, hello, SystemClock::elapsedRealtime) { text ->
                synchronized(this) { received = next }
                emit(EVENT_RECEIVED, text)
            }
            server = next
            next
        }.let {
            Arguments.createMap().apply {
                putString("id", it.code.id)
                putString("qr", PhoneSignIn.qrPng(it.code.link))
            }
        }
    }

    /** Ends code [id], unless a newer one has already replaced it. */
    @ReactMethod
    fun stop(id: String) = stopIf { it.code.id == id }

    private fun stopIf(which: (SyncServer) -> Boolean) {
        synchronized(this) { server?.takeIf(which)?.also { server = null } }?.stop()
    }

    /** TV: tells the phone how saving its copy went. */
    @ReactMethod
    fun answer(text: String) {
        synchronized(this) { received.also { received = null } }?.answer(text)
    }

    /** Phone: the link the camera opened Glide with, once: null after the first call. */
    @ReactMethod
    fun takeLink(promise: Promise) = promise.resolve(reactApplicationContext.currentActivity?.intent?.let(::take))

    /** Phone: asks the TV who it is. */
    @ReactMethod
    fun hello(link: String, promise: Promise) = work(promise) { client(link).hello() }

    /** Phone: sends [text]; resolves the TV's answer. */
    @ReactMethod
    fun send(link: String, text: String, promise: Promise) = work(promise) { client(link).send(text) }

    // Required by NativeEventEmitter.
    @ReactMethod fun addListener(eventName: String) = Unit
    @ReactMethod fun removeListeners(count: Double) = Unit

    override fun invalidate() {
        stopIf { true }
        super.invalidate()
    }

    private fun client(link: String): SyncClient {
        val manager = reactApplicationContext.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION") // The one call that lists networks at once; a callback would only delay the send.
        val home = manager.allNetworks.filter {
            val c = manager.getNetworkCapabilities(it) ?: return@filter false
            c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
        }
        val routes = home.map { n -> { url: URL -> n.openConnection(url) as HttpURLConnection } } +
            { url: URL -> url.openConnection() as HttpURLConnection }
        return SyncClient(SyncCode.parse(link), routes)
    }

    /** Off the shared background lanes: a send waits on the other device for up to a minute. */
    private fun work(promise: Promise, block: () -> Any) {
        thread(name = "sync-work", isDaemon = true) {
            try {
                promise.resolve(block())
            } catch (e: SyncCode.Newer) {
                promise.reject("newer", e.message, e)
            } catch (t: Throwable) {
                Log.w("GlideSync", "failed: ${t.javaClass.simpleName}")
                // Its own words: an exception's could quote the link.
                promise.reject("failed", t.javaClass.simpleName)
            }
        }
    }

    private fun emit(event: String, text: String) {
        if (!reactApplicationContext.hasActiveReactInstance()) return
        reactApplicationContext.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)?.emit(event, text)
    }

    /** The link, removed from the intent. Not one that Recents replays: that code is long gone. */
    private fun take(intent: Intent): String? {
        val link = intent.dataString?.takeIf { intent.action == Intent.ACTION_VIEW && SyncCode.isLink(it) } ?: return null
        intent.data = null
        return link.takeIf { intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 }
    }

    private companion object {
        const val EVENT_RECEIVED = "GlideSyncReceived"
        const val EVENT_LINK = "GlideSyncLink"
    }
}
