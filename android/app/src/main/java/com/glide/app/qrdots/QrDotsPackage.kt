package com.glide.app.qrdots

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext

/** Only view managers; MainApplication's lazyViews builds them when a screen with dots first asks. */
class QrDotsPackage : ReactPackage {
    @Suppress("OVERRIDE_DEPRECATION")
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = emptyList()

    override fun createViewManagers(reactContext: ReactApplicationContext) = listOf(QrDotsView.Manager(), FilmDotsView.Manager())
}
