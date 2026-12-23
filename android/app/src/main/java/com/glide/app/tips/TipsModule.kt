package com.glide.app.tips

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager

/** Tips for the screen: what to show, and the four things a person can do. [Tips] decides the rest. */
@ReactModule(name = TipsModule.NAME)
class TipsModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx), LifecycleEventListener {

    private val changed: (TipState) -> Unit = { state ->
        if (ctx.hasActiveReactInstance()) {
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit(EVENT, map(state))
        }
    }

    override fun getName() = NAME

    override fun initialize() {
        ctx.addLifecycleEventListener(this)
        UiThreadUtil.runOnUiThread { PlayTips.onChange = changed }
    }

    override fun invalidate() {
        ctx.removeLifecycleEventListener(this)
        UiThreadUtil.runOnUiThread { if (PlayTips.onChange === changed) PlayTips.onChange = null }
    }

    // Braces, not "=": runOnUiThread returns a Boolean, and React Native refuses a module whose
    // methods return anything (TipsModuleTest).
    @ReactMethod
    fun state(promise: Promise) {
        UiThreadUtil.runOnUiThread { promise.resolve(map(PlayTips.state())) }
    }

    @ReactMethod
    fun open() {
        UiThreadUtil.runOnUiThread { PlayTips.open() }
    }

    @ReactMethod
    fun buy(id: String) {
        UiThreadUtil.runOnUiThread { PlayTips.buy(id, ctx.currentActivity) }
    }

    @ReactMethod
    fun thanked() {
        UiThreadUtil.runOnUiThread { PlayTips.thanked() }
    }

    /** Required by RN's NativeEventEmitter. */
    @ReactMethod
    fun addListener(eventName: String) = Unit

    /** Required by RN's NativeEventEmitter. */
    @ReactMethod
    fun removeListeners(count: Int) = Unit

    override fun onHostResume() = PlayTips.returned()
    override fun onHostPause() = Unit
    override fun onHostDestroy() = Unit

    private fun map(state: TipState): WritableMap = Arguments.createMap().apply {
        putBoolean("offered", state.offered)
        putArray("products", Arguments.createArray().apply {
            state.products.forEach { (id, price) ->
                pushMap(Arguments.createMap().apply {
                    putString("id", id)
                    putString("price", price)
                })
            }
        })
        putBoolean("loading", state.loading)
        putBoolean("loadFailed", state.loadFailed)
        putString("buying", state.buying)
        putString("outcome", state.outcome?.name?.lowercase(java.util.Locale.ROOT))
        putArray("pending", Arguments.fromList(state.pending.toList()))
        putBoolean("thanks", state.thanks)
        putBoolean("supported", state.supported)
    }

    class Package : ReactPackage {
        @Suppress("OVERRIDE_DEPRECATION")
        override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = listOf(TipsModule(reactContext))
        override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
    }

    companion object {
        const val NAME = "TipsModule"
        const val EVENT = "GlideTips"
    }
}
