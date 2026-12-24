package com.glide.app.qrdots

import android.content.res.AssetManager
import android.graphics.SurfaceTexture
import android.opengl.GLES20
import android.view.View
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * The dots of the QR code screens: a phone folds into the Glide plane, which becomes the thing being
 * set up (src/components/QrDots.tsx). See-through, so the screen's background shows. Its own GL
 * thread draws at most 30 frames a second, and none while nobody can see it.
 */
class QrDotsView(context: ThemedReactContext) : DotsView(context) {
    /** What to draw: the props and where the view is. Replaced whole, read by the render thread. */
    data class Scene(
        val subject: String = "tv",
        val arrived: Boolean = false,
        val subjectFirst: Boolean = false, // starts and rests on the subject; never arrives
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

    fun update(next: Scene) {
        if (next == scene) return
        scene = next
        refresh()
    }

    override fun measured(width: Int, height: Int) {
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

    override fun shown(visible: Boolean) = update(scene.copy(visible = visible))

    override fun renderer(texture: SurfaceTexture): DotsRenderer<Scene> =
        Renderer(context.assets, texture, resources.displayMetrics.density, story) { scene }

    private class Renderer(
        private val assets: AssetManager,
        texture: SurfaceTexture,
        private val density: Float,
        private val story: Story,
        private val current: () -> Scene,
    ) : DotsRenderer<Scene>(DotsGl(Shaders.VERTEX, Shaders.FRAGMENT, ATTRIBUTES), texture, "QrDots") {
        private var loaded: String? = null
        private var buffer = 0
        private var drawn: Scene? = null

        override fun scene() = current()

        override fun shows(s: Scene) = s.visible && s.width != 0 && s.height != 0

        // 30 a second; a change is drawn at once. A still picture is drawn only on a change.
        override fun early(s: Scene, since: Long) = s == drawn && since < FRAME_NS

        override fun frame(s: Scene, d: Float): Boolean {
            // The first buffer after a resize can still be the old size: a still picture draws twice.
            val resized = drawn.let { it != null && (it.width != s.width || it.height != s.height) }
            drawn = s
            draw(s, d)
            return !s.calm || resized
        }

        /** The points of the three shapes in story order, in the dark theme's tones or the light one's. */
        private fun load(subject: String, light: Boolean, subjectFirst: Boolean) {
            val key = "$subject$light$subjectFirst"
            if (key == loaded) return
            val file = assets.open(ASSET).use { it.readBytes() }
            val shape = DotsMath.COUNT * POINT
            check(file.size == 2 * DotsMath.SHAPES * shape) { "$ASSET is ${file.size} bytes" }
            val theme = (if (light) DotsMath.SHAPES else 0) * shape
            val starts = intArrayOf(theme, theme + shape, theme + (2 + DotsMath.SUBJECTS.indexOf(subject).coerceAtLeast(0)) * shape)
            if (subjectFirst) starts.reverse()

            val points = ByteBuffer.allocateDirect(DotsMath.COUNT * STRIDE).order(ByteOrder.nativeOrder())
            val source = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN)
            val random = Random(7)
            for (i in 0 until DotsMath.COUNT) {
                for (start in starts) for (v in 0 until 4) points.putShort(source.getShort(start + i * POINT + v * 2))
                repeat(4) { points.put(random.nextInt(256).toByte()) }
            }
            points.position(0)

            buffer = gl.buffer(points, DotsMath.COUNT * STRIDE, buffer)
            for (i in 0..2) gl.attribute(i, GLES20.GL_SHORT, false, STRIDE, i * POINT)
            gl.attribute(3, GLES20.GL_UNSIGNED_BYTE, true, STRIDE, 3 * POINT)
            loaded = key
        }

        private fun turn(name: String, yaw: Float, pitch: Float) = gl.set(name, cos(yaw), sin(yaw), cos(pitch), sin(pitch))

        private fun draw(s: Scene, d: Float) {
            load(s.subject, s.light, s.subjectFirst)
            val w = s.width.toFloat()
            val h = s.height.toFloat()
            val target = DotsMath.layout(s.subject, w, h, if (s.arrived) 0f else s.inset * density, 16 * density, s.subjectFirst)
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
                story.t = if (s.subjectFirst) 0f else DotsMath.STILL
                story.clock = 1.2f
                story.opened = 9f
            } else {
                story.t = DotsMath.storyTime(story.t, s.arrived, d, s.subjectFirst)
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
            val m = DotsMath.middles(s.subject, s.subjectFirst)
            gl.set("midX", m[0], m[2], m[4])
            gl.set("midY", m[1], m[3], m[5])
            // Dark ink on a pale page reads fainter than light on black: larger, darker dots there.
            gl.set("depth", if (s.light) 0.55f else 1f)
            // A dot's radius: 0.7 dp where the phone is 220 dp a unit, as on the TV's mock-up.
            gl.set("dotSize", (if (s.light) 0.95f else 0.7f) * density * (layout[if (s.subjectFirst) 5 else 3] / density / 220f).coerceIn(0.7f, 1.3f))
            val sway = sin(story.clock * 0.7f)
            val (subject, phone) = if (s.subjectFirst) "turnFirst" to "turnLast" else "turnLast" to "turnFirst"
            if (solid) turn(subject, 0.62f + sway * 0.16f, 0.5f) else turn(subject, -0.3f + sway * 0.14f, 0.13f)
            turn(phone, -0.42f + sway * 0.16f, 0.1f)
            val fly = ((story.t - 2.6f) / 6.4f).coerceIn(0f, 1f)
            turn("turnPlane", -0.28f + fly * 0.56f, 0.5f * sin(fly * 6.28f))
            val climb = 0.12f + 0.1f * sin(story.clock * 1.1f)
            gl.set("bank", cos(climb), sin(climb), -0.3f + 0.6f * fly, 0.06f * sin(story.clock * 1.6f))
            // The phone is under half as wide as the subjects, so a fold crosses it sooner.
            if (s.subjectFirst) gl.set("sweep", 0.38f, 1f) else gl.set("sweep", 1f, 0.38f)
            if (s.light) gl.set("ink", 17 / 255f, 17 / 255f, 19 / 255f) else gl.set("ink", 1f, 1f, 1f)
            gl.clear(s.width, s.height)
            gl.draw(GLES20.GL_POINTS, 0, DotsMath.COUNT)
            if (!gl.swap()) throw IllegalStateException("eglSwapBuffers")
        }

        private companion object {
            const val FRAME_NS = 31_000_000L // under two 60 Hz frames, over one
            const val ASSET = "qr_dots.bin"
            const val POINT = 8 // x, y, z, light as int16
            const val STRIDE = 3 * POINT + 4 // three shapes and four random bytes
            val ATTRIBUTES = arrayOf("phone", "plane", "subject", "rnd")
        }
    }

    class Manager : SimpleViewManager<QrDotsView>() {
        override fun getName() = "GlideQrDots"
        override fun createViewInstance(context: ThemedReactContext) = QrDotsView(context)

        @ReactProp(name = "subject")
        fun setSubject(view: QrDotsView, value: String?) = view.update(view.scene.copy(subject = value ?: "tv"))

        @ReactProp(name = "arrived")
        fun setArrived(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(arrived = value))

        @ReactProp(name = "subjectFirst")
        fun setSubjectFirst(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(subjectFirst = value))

        @ReactProp(name = "waitingInset")
        fun setWaitingInset(view: QrDotsView, value: Float) = view.update(view.scene.copy(inset = value))

        @ReactProp(name = "light")
        fun setLight(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(light = value))

        @ReactProp(name = "calm")
        fun setCalm(view: QrDotsView, value: Boolean) = view.update(view.scene.copy(calm = value))
    }
}
