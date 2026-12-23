package com.glide.app.qrdots

import android.content.Context
import android.graphics.SurfaceTexture
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.util.Log
import android.view.Choreographer
import android.view.TextureView
import kotlin.math.min

/**
 * What the two views of dots share: a see-through surface with its own GL thread, which draws only
 * while somebody can see it. The view keeps what to draw and where its story is, so both outlive a
 * surface; the renderer lives and dies with one.
 */
abstract class DotsView(context: Context) : TextureView(context), TextureView.SurfaceTextureListener {
    private var renderer: DotsRenderer<*>? = null

    init {
        isOpaque = false
        surfaceTextureListener = this
    }

    internal abstract fun renderer(texture: SurfaceTexture): DotsRenderer<*>

    /** Keeps the view's new size. */
    protected abstract fun measured(width: Int, height: Int)

    /** False when detached, hidden by itself or an ancestor, or the app is in the background. */
    protected abstract fun shown(visible: Boolean)

    /** Something to draw has changed. */
    protected fun refresh() {
        renderer?.refresh()
    }

    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
        measured(width, height)
        renderer = renderer(texture).also { it.refresh() }
    }

    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = measured(width, height)

    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
        val live = renderer ?: return true
        renderer = null
        live.release() // releases the texture once GL has let go of it
        return false
    }

    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) {}

    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        shown(isVisible)
    }
}

/** The frame loop of one surface. [S] is what to draw, replaced whole by the UI thread. */
internal abstract class DotsRenderer<S : Any>(
    protected val gl: DotsGl,
    private val texture: SurfaceTexture,
    private val name: String,
) : Choreographer.FrameCallback {
    private val thread = HandlerThread(name, Process.THREAD_PRIORITY_DISPLAY).apply { start() }
    private val handler = Handler(thread.looper)
    private var dead = false // released, or GL failed: show nothing
    private var last = 0L
    private var opened = false

    /** One of it, so that a command every frame cannot pile up work. */
    private val kick = Runnable {
        Choreographer.getInstance().removeFrameCallback(this)
        if (!dead && shows(scene())) Choreographer.getInstance().postFrameCallback(this)
    }

    protected abstract fun scene(): S

    /** Visible and with a size. */
    protected abstract fun shows(s: S): Boolean

    /** Too soon after the last frame, [since] ns ago: it waits for a later one. */
    protected abstract fun early(s: S, since: Long): Boolean

    /** The surface's GL, before the first frame. */
    protected open fun open(texture: SurfaceTexture, s: S) {
        gl.open(texture)
        gl.use()
    }

    /** Draws [s], [d] seconds after the last frame. True to be called for another frame. */
    protected abstract fun frame(s: S, d: Float): Boolean

    protected open fun failed() {}

    fun refresh() {
        handler.removeCallbacks(kick)
        handler.post(kick)
    }

    fun release() {
        handler.post {
            dead = true
            Choreographer.getInstance().removeFrameCallback(this)
            runCatching { gl.close() }
            texture.release()
            thread.quitSafely()
        }
    }

    override fun doFrame(now: Long) {
        val s = scene()
        if (dead || !shows(s)) return
        if (early(s, now - last)) {
            Choreographer.getInstance().postFrameCallback(this)
            return
        }
        // Capped, so a pause (or the loading of the points) does not jump the story.
        val d = if (last == 0L) 0f else min((now - last) / 1e9f, 0.05f)
        last = now
        val again = try {
            if (!opened) {
                open(texture, s)
                opened = true
            }
            frame(s, d)
        } catch (e: Exception) {
            Log.w("Glide$name", "no dots", e)
            dead = true
            runCatching { gl.close() }
            failed()
            return
        }
        if (again) Choreographer.getInstance().postFrameCallback(this)
    }
}
