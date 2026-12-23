package com.glide.app.qrdots

import android.content.res.AssetManager
import android.graphics.SurfaceTexture
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Choreographer
import android.view.TextureView
import android.view.View
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import kotlin.math.max
import kotlin.math.min

/**
 * The dots of the QR code screens: a phone folds into the Glide plane, which becomes the thing being
 * set up (src/components/QrDots.tsx). See-through, so the screen's background shows. Its own GL
 * thread draws at most 30 frames a second, and none while nobody can see it.
 */
class QrDotsView(context: ThemedReactContext) : TextureView(context), TextureView.SurfaceTextureListener {
    /** What to draw: the props and where the view is. Replaced whole, read by the render thread. */
    data class Scene(
        val subject: String = "tv",
        val arrived: Boolean = false,
        val inset: Float = 0f, // dp
        val light: Boolean = false,
        val calm: Boolean = false,
        val width: Int = 0,
        val height: Int = 0,
        val x: Int = 0,
        val y: Int = 0,
        val visible: Boolean = false,
    )

    /** Where the story and the layout are. Outlives a surface, so coming back does not start over. */
    class Story {
        var t = 0f
        var clock = 1.2f
        var opened = 0f
        var layout: FloatArray? = null
        var x = 0
        var y = 0
        var width = 0
        var height = 0
    }

    @Volatile var scene = Scene()
        private set
    private val story = Story()
    private var renderer: Renderer? = null

    init {
        isOpaque = false
        surfaceTextureListener = this
    }

    fun update(next: Scene) {
        if (next == scene) return
        scene = next
        renderer?.refresh()
    }

    private fun measured(width: Int, height: Int) {
        // Where layout puts the view, not where it is drawn: a sheet still sliding in must not count.
        var x = 0
        var y = 0
        var v: View? = this
        while (v != null) {
            val parent = v.parent as? View
            x += v.left - (parent?.scrollX ?: 0)
            y += v.top - (parent?.scrollY ?: 0)
            v = parent
        }
        update(scene.copy(width = width, height = height, x = x, y = y))
    }

    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
        measured(width, height)
        renderer = Renderer(context.assets, texture, resources.displayMetrics.density, story) { scene }.also { it.refresh() }
    }

    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = measured(width, height)

    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
        val live = renderer ?: return true
        renderer = null
        live.release() // releases the texture once GL has let go of it
        return false
    }

    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) {}

    // False when detached, hidden by itself or an ancestor, or the app is in the background.
    override fun onVisibilityAggregated(isVisible: Boolean) {
        super.onVisibilityAggregated(isVisible)
        update(scene.copy(visible = isVisible))
    }

    private class Renderer(
        assets: AssetManager,
        private val texture: SurfaceTexture,
        private val density: Float,
        private val story: Story,
        private val scene: () -> Scene,
    ) : Choreographer.FrameCallback {
        private val thread = HandlerThread("QrDots").apply { start() }
        private val handler = Handler(thread.looper)
        private val gl = DotsGl(assets)
        private var opened = false
        private var dead = false // released, or GL failed: show nothing
        private var last = 0L
        private var drawn: Scene? = null

        fun refresh() {
            handler.post {
                Choreographer.getInstance().removeFrameCallback(this)
                if (!dead && scene().visible) Choreographer.getInstance().postFrameCallback(this)
            }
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
            if (dead || !s.visible || s.width == 0 || s.height == 0) return
            // 30 a second; a change is drawn at once. A still picture is drawn only on a change.
            if (s == drawn && now - last < FRAME_NS) {
                Choreographer.getInstance().postFrameCallback(this)
                return
            }
            // Capped, so a pause (or the loading of the points) does not jump the story.
            val d = if (last == 0L) 0f else min((now - last) / 1e9f, 0.05f)
            last = now
            // The first buffer after a resize can still be the old size: a still picture draws twice.
            val resized = drawn.let { it != null && (it.width != s.width || it.height != s.height) }
            drawn = s
            try {
                if (!opened) {
                    gl.open(texture)
                    opened = true
                }
                draw(s, d)
            } catch (e: Exception) {
                Log.w("GlideQrDots", "no dots", e)
                dead = true
                runCatching { gl.close() }
                return
            }
            if (!s.calm || resized) Choreographer.getInstance().postFrameCallback(this)
        }

        private fun draw(s: Scene, d: Float) {
            gl.load(s.subject, s.light)
            val w = s.width.toFloat()
            val h = s.height.toFloat()
            val target = DotsMath.layout(s.subject, w, h, if (s.arrived) 0f else s.inset * density, 16 * density)
            var layout = story.layout
            if (layout == null || s.calm) {
                layout = target
            } else {
                // A new size moves the view's corner: keep the dots where they are on screen, then ease.
                if (story.width != s.width || story.height != s.height) {
                    layout[0] += (story.x - s.x).toFloat()
                    layout[1] += (story.y - s.y).toFloat()
                    layout[2] = max(0f, layout[2] + (story.x - s.x))
                }
                for (i in layout.indices) layout[i] = DotsMath.ease(layout[i], target[i], d)
            }
            story.layout = layout
            story.x = s.x
            story.y = s.y
            story.width = s.width
            story.height = s.height

            if (s.calm) {
                story.t = DotsMath.STILL
                story.clock = 1.2f
                story.opened = 9f
            } else {
                story.t = DotsMath.storyTime(story.t, s.arrived, d)
                story.clock += d
                story.opened += d
            }

            val (cx, cy, left) = layout
            val solid = s.subject == "parcel" || s.subject == "server"
            val narrow = max(8 * density, 0.025f * min(w, h))
            gl.set("t", story.t)
            gl.set("clock", story.clock)
            gl.set("opened", story.opened)
            gl.set("size", w, h)
            gl.set("centre", cx, cy)
            gl.set("clear", left)
            gl.set("soft", narrow, max(narrow, 46 * density))
            gl.set("unit", layout[3], layout[4], layout[5])
            val m = DotsMath.middles(s.subject)
            gl.set("midX", m[0], m[2], m[4])
            gl.set("midY", m[1], m[3], m[5])
            // A dot's radius: 0.7 dp where the phone is 220 dp a unit, as on the TV's mock-up.
            gl.set("dotSize", 0.7f * density * (layout[3] / density / 220f).coerceIn(0.7f, 1.3f))
            if (solid) gl.set("pose", 0.62f, 0.16f, 0.5f) else gl.set("pose", -0.3f, 0.14f, 0.13f)
            if (s.light) gl.set("ink", 17 / 255f, 17 / 255f, 19 / 255f) else gl.set("ink", 1f, 1f, 1f)
            if (!gl.draw(s.width, s.height)) throw IllegalStateException("eglSwapBuffers")
        }

        private companion object {
            const val FRAME_NS = 31_000_000L // under two 60 Hz frames, over one
        }
    }

    class Manager : SimpleViewManager<QrDotsView>() {
        override fun getName() = "GlideQrDots"
        override fun createViewInstance(context: ThemedReactContext) = QrDotsView(context)

        @ReactProp(name = "subject")
        fun setSubject(view: QrDotsView, value: String?) = view.update(view.scene.copy(subject = value ?: "tv"))

        @ReactProp(name = "arrived")
        fun setArrived(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(arrived = value))

        @ReactProp(name = "waitingInset")
        fun setWaitingInset(view: QrDotsView, value: Float) = view.update(view.scene.copy(inset = value))

        @ReactProp(name = "light")
        fun setLight(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(light = value))

        @ReactProp(name = "calm")
        fun setCalm(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(calm = value))
    }
}
