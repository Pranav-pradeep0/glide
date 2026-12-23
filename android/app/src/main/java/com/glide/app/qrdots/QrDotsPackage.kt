package com.glide.app.qrdots

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext

/** Only a view manager; MainApplication's lazyViews builds it when a QR screen first asks. */
class QrDotsPackage : ReactPackage {
    @Suppress("OVERRIDE_DEPRECATION")
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = emptyList()

    override fun createViewManagers(reactContext: ReactApplicationContext) = listOf(QrDotsView.Manager())
}
