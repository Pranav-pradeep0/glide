package com.glide.app

import android.app.ActivityManager
import android.content.Context
import android.util.Log

/** Low-memory mode (docs/tv-low-memory.md §5): on for low-RAM devices or ≤ 1.5 GiB total, decided once per process. */
object LowMemory {
    private const val LIMIT = 3L shl 29 // 1.5 GiB

    fun decide(isLowRam: Boolean, totalMem: Long) = isLowRam || totalMem <= LIMIT

    @Volatile var on = false
        private set

    fun init(context: Context) {
        val am = context.getSystemService(ActivityManager::class.java)
        val info = ActivityManager.MemoryInfo().also(am::getMemoryInfo)
        on = decide(am.isLowRamDevice, info.totalMem)
        Log.i("GlideMemory", "low=$on totalMem=${info.totalMem} memoryClass=${am.memoryClass}")
    }
}
