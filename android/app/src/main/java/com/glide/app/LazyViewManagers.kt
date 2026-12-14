package com.glide.app

import com.facebook.react.BaseReactPackage
import com.facebook.react.ReactPackage
import com.facebook.react.ViewManagerOnDemandReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

/**
 * Makes a package's view managers on-demand. React Native builds the constants of every eager
 * package's view managers at start (reflection over every property), about 0.4 s on the TV. An
 * on-demand package is only listed by name; each manager's constants load when a view first uses it.
 */
fun lazyViews(p: ReactPackage): ReactPackage =
    when (p) {
      is ViewManagerOnDemandReactPackage -> p
      is BaseReactPackage -> LazyBase(p)
      else -> LazyPlain(p)
    }

/** Managers built once from the package, by name. */
private class Managers(private val p: ReactPackage) {
  private var map: Map<String, ViewManager<in Nothing, in Nothing>>? = null

  @Synchronized
  fun get(ctx: ReactApplicationContext) =
      map ?: p.createViewManagers(ctx).associateBy { it.name }.also { map = it }
}

private class LazyBase(private val p: BaseReactPackage) :
    BaseReactPackage(), ViewManagerOnDemandReactPackage {
  private val managers = Managers(p)

  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
      p.getModule(name, reactContext)

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider =
      p.getReactModuleInfoProvider()

  override fun createViewManagers(reactContext: ReactApplicationContext) =
      managers.get(reactContext).values.toList()

  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> =
      managers.get(reactContext).keys

  override fun createViewManager(reactContext: ReactApplicationContext, viewManagerName: String) =
      managers.get(reactContext)[viewManagerName]
}

@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
private class LazyPlain(private val p: ReactPackage) : ReactPackage, ViewManagerOnDemandReactPackage {
  private val managers = Managers(p)

  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
      p.createNativeModules(reactContext)

  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
      p.getModule(name, reactContext)

  override fun createViewManagers(reactContext: ReactApplicationContext) =
      managers.get(reactContext).values.toList()

  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> =
      managers.get(reactContext).keys

  override fun createViewManager(reactContext: ReactApplicationContext, viewManagerName: String) =
      managers.get(reactContext)[viewManagerName]
}
