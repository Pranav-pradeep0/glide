package com.glide.app

import android.app.Application
import android.content.Context
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.glide.app.haptic.HapticPackage
import com.glide.app.pip.PipPackage
import com.glide.app.smb.SmbDataSource
import com.reactnativesimplethumbnail.SimpleThumbnailModule
import com.reactnativesimplethumbnail.SimpleThumbnailPackage

class MainApplication : Application(), ReactApplication {

  // ReactNativeHost throws under the New Architecture in 0.87; ReactHost replaces it.
  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
        context = applicationContext,
        packageList =
            PackageList(this).packages.apply {
              // Packages that cannot be autolinked yet can be added manually here.
              add(GlideNativeModule.Package())
              add(HapticPackage())
              add(com.glide.app.orientation.VideoOrientationPackage())
              add(PipPackage())
              add(SimpleThumbnailPackage())
              add(AudioControlPackage())
              add(SplashPackage())
              // The Media3/ExoPlayer playback core.
              add(com.glide.app.player.GlidePlayerPackage())
              add(com.glide.app.audio.AudioPackage())
              add(com.glide.app.qrdots.QrDotsPackage())
              add(com.glide.app.tips.TipsModule.Package())
            }.map(::lazyViews),
        // Stallion hands back the downloaded OTA bundle, or null to fall through to the
        // bundle packaged in the APK. This replaces the old getJSBundleFile() override.
        jsBundleFilePath = com.stallion.Stallion.getJSBundleFile(applicationContext),
        useDevSupport = BuildConfig.DEBUG,
    )
  }

  override fun attachBaseContext(base: Context) {
    super.attachBaseContext(base)
    CrashReports.init(this)
  }

  override fun onCreate() {
    super.onCreate()
    // ACRA's crash dialog and sender run in their own ":acra" process, which needs no React Native.
    if (org.acra.ACRA.isACRASenderServiceProcess()) return
    // fetch, images and the player all go through this client; see FallbackDns.
    com.facebook.react.modules.network.OkHttpClientProvider.setOkHttpClientFactory(
      object : com.facebook.react.modules.network.OkHttpClientFactory {
        override fun createNewNetworkModuleClient() =
          com.facebook.react.modules.network.OkHttpClientProvider.createClientBuilder(this@MainApplication)
            .dns(com.glide.app.net.FallbackDns).addInterceptor(com.glide.app.net.SlowRequests).build()
      },
    )
    LowMemory.init(this)
    Trace.init(this)
    Trace.mark("process")
    VideoCaps.warm(this)
    warmWebp()
    // Replaces SoLoader.init plus the New Architecture entry point load().
    loadReactNative(this)
    // Subtitle font. An XML family (res/font) so fontWeight and italic pick real faces.
    com.facebook.react.common.assets.ReactFontManager.getInstance()
        .addCustomFont(this, "AtkinsonHyperlegibleNext", R.font.atkinson_hyperlegible_next)
    com.glide.app.telegram.Td.init(this)
    // Saves the last run left going continue now, whichever screen opens.
    com.glide.app.telegram.TgSaves.revive()
    com.glide.app.tips.PlayTips.init(this)
    // Thumbnails of smb:// films: the library can't see app classes, so it is handed the reader.
    // A small read-ahead: a thumbnail opens and seeks a few times and reads little after each,
    // and playback's 8 MB per open took an MKV stop frame past its 20 s timeout at ~3 MB/s.
    // Low memory: one decode at a time (each is a player, a hardware decoder and a GL context).
    SimpleThumbnailModule.trace = { Trace.log("thumbs", it) }
    SimpleThumbnailModule.decodeThreads = if (LowMemory.on) 1 else 2
    SimpleThumbnailModule.dataSourceFactory =
      androidx.media3.datasource.DataSource.Factory { SmbDataSource(chunk = 256 shl 10, depth = 4) }
    Trace.mark("app")
  }

  /**
   * Android 9 and older: the system's WebP decoder sets up its parts (decoder, scaler) the first
   * time it is used, with no lock. Two image threads decoding their first WebPs at once crashed
   * the app at launch (SIGSEGV in WebPRescalerImport). One tiny scaled decode of each kind, here
   * before any image thread exists, sets them up once.
   */
  private fun warmWebp() {
    if (android.os.Build.VERSION.SDK_INT > 28) return
    val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = 2 }
    for (b64 in arrayOf(
        "UklGRi4AAABXRUJQVlA4ICIAAABwAQCdASoQABAAB0CWJZACdAFAAAD+5s668U3RCY9EwAAA", // lossy 16x16
        "UklGRiIAAABXRUJQVlA4TBYAAAAvD8ADAAdQqKIUr/8BgCD8nzuI6H9q")) { // lossless 16x16
      val bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
      android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)?.recycle()
    }
  }

  private fun trimName(level: Int) = when (level) {
    TRIM_MEMORY_COMPLETE -> "COMPLETE"
    TRIM_MEMORY_MODERATE -> "MODERATE"
    TRIM_MEMORY_BACKGROUND -> "BACKGROUND"
    TRIM_MEMORY_UI_HIDDEN -> "UI_HIDDEN"
    TRIM_MEMORY_RUNNING_CRITICAL -> "RUNNING_CRITICAL"
    TRIM_MEMORY_RUNNING_LOW -> "RUNNING_LOW"
    TRIM_MEMORY_RUNNING_MODERATE -> "RUNNING_MODERATE"
    else -> "$level"
  }

  // Image memory cache: RN clears it only when the last activity closes. Free it when Android asks.
  override fun onTrimMemory(level: Int) {
    super.onTrimMemory(level)
    Trace.mem(this, "trim ${trimName(level)}")
    // RUNNING_LOW (10) and up; UI_HIDDEN (20) is included.
    if (level >= TRIM_MEMORY_RUNNING_LOW &&
        com.facebook.react.modules.fresco.FrescoModule.hasBeenInitialized())
      com.facebook.drawee.backends.pipeline.Fresco.getImagePipeline().clearMemoryCaches()
  }
}
