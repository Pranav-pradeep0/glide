package com.glide.app.qrdots

import android.graphics.SurfaceTexture
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread

/**
 * The onboarding film in dots, behind the screen's words: the logo becomes a play button, the film
 * shows what the app does, locks, and opens into the app. The screen says which page it is on and how
 * far it has left; the view runs the clocks. See-through. 60 to 90 frames a second (30 on a TV),
 * none while nobody can see it, and a still picture per command for calm motion.
 */
class FilmDotsView(private val react: ThemedReactContext) : DotsView(react) {
    /** What to draw: the props, the commands and where the view is. Replaced whole. */
    data class Scene(
        val light: Boolean = false,
        val calm: Boolean = false,
        val tv: Boolean = false,
        val side: Boolean = false,
        val artHeight: Float = 0f, // dp
        val topInset: Float = 0f, // dp
        val page: Float = 0f,
        val leave: Float = 0f,
        val skipped: Boolean = false,
        val width: Int = 0,
        val height: Int = 0,
        val visible: Boolean = false,
    )

    @Volatile var scene = Scene()
        private set

    /** Where the story is, and what the screen has heard. Outlives a surface. Render thread. */
    private class Memory {
        val story = FilmStory()
        var act = 0
    }

    private val memory = Memory()

    /** Made while the surface is still on its way, and kept for the next one. */
    private var points: FutureTask<FloatArray>? = null

    // UI thread only.
    private val main = Handler(Looper.getMainLooper())
    private var dropped = false
    private var toldReady = false
    private var toldOpened = false

    fun update(next: Scene) {
        if (next == scene) return
        scene = next
        refresh()
    }

    /** A move sends these every frame: a running loop just reads the newest, only a still one is told. */
    fun story(page: Float, leave: Float) {
        scene = scene.copy(page = page, leave = leave)
        if (scene.calm) refresh()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (points != null) return
        val tv = scene.tv // the props are in by now
        points = FutureTask { FilmPainter.points(tv) }.also { thread(name = "FilmPoints", block = it::run) }
    }

    fun drop() {
        dropped = true
    }

    override fun measured(width: Int, height: Int) = update(scene.copy(width = width, height = height))

    override fun shown(visible: Boolean) = update(scene.copy(visible = visible))

    override fun renderer(texture: SurfaceTexture): DotsRenderer<Scene> =
        Renderer(this, texture, resources.displayMetrics.density, memory, checkNotNull(points))

    private fun ready(drawn: Boolean) {
        main.post {
            if (!toldReady) {
                toldReady = true
                emit(EVENT_READY, Arguments.createMap().apply { putBoolean("drawn", drawn) })
            }
        }
    }

    private fun opened() {
        main.post {
            if (!toldOpened) {
                toldOpened = true
                emit(EVENT_OPENED, Arguments.createMap())
            }
        }
    }

    private fun acted(act: Int) {
        main.post { emit(EVENT_ACT, Arguments.createMap().apply { putInt("act", act) }) }
    }

    private fun emit(name: String, map: WritableMap) {
        if (dropped) return
        val dispatcher = UIManagerHelper.getEventDispatcher(react) ?: return
        dispatcher.dispatchEvent(FilmEvent(UIManagerHelper.getSurfaceId(this), id, name, map))
    }

    private class FilmEvent(surfaceId: Int, viewTag: Int, private val name: String, private val payload: WritableMap) :
        Event<FilmEvent>(surfaceId, viewTag) {
        override fun getEventName() = name
        override fun getEventData() = payload
    }

    private class Renderer(
        private val view: FilmDotsView,
        private val surface: SurfaceTexture,
        private val density: Float,
        private val memory: Memory,
        private val points: FutureTask<FloatArray>,
    ) : DotsRenderer<Scene>(DotsGl(FilmShaders.VERTEX, FilmShaders.FRAGMENT, FilmPainter.ATTRIBUTES), surface, "FilmDots") {
        private var smooth = false // anti-aliased edges: the light mode's solid screen
        private var painter: FilmPainter? = null
        private var told = false
        private var toldOpened = false
        private var drawn: Scene? = null

        override fun scene() = view.scene

        override fun shows(s: Scene) = s.visible && s.width != 0 && s.height != 0

        override fun early(s: Scene, since: Long) = since < if (s.tv) TV_NS else PHONE_NS

        override fun open(texture: SurfaceTexture, s: Scene) {
            gl.open(texture, if (s.light) 4 else 0)
            smooth = s.light
            painter = null
        }

        override fun frame(s: Scene, d: Float): Boolean {
            if (s.light != smooth) { // the theme changed under us
                gl.close()
                open(surface, s)
            }
            val painter = painter ?: FilmPainter(gl, s.tv, points.get()).also { painter = it }
            // The first buffer after a resize can still be the old size: a still picture draws twice.
            val resized = drawn.let { it != null && (it.width != s.width || it.height != s.height) }
            drawn = s

            val story = memory.story
            story.step(d, s.page, s.skipped, s.calm)
            val look = story.look(s.page, s.leave, s.calm, s.tv)
            val layout = filmLayout(s.width / density, s.height / density, s.side, s.light, s.artHeight, s.topInset)
            gl.clear(s.width, s.height)
            painter.draw(FilmShot(layout, look, s.width, s.height, density, s.tv, s.light), s.calm)
            if (!gl.swap()) throw IllegalStateException("eglSwapBuffers")
            if (story.logoStands) painter.warm()

            if (!told) {
                told = true
                view.ready(true)
            }
            if (story.opened && !toldOpened) {
                toldOpened = true
                view.opened() // once for this surface; the view passes on only the first
            }
            if (look.act != memory.act) {
                memory.act = look.act
                view.acted(look.act)
            }
            return !s.calm || resized
        }

        override fun failed() = view.ready(false)

        private companion object {
            const val TV_NS = 31_000_000L // under two 60 Hz frames, over one
            const val PHONE_NS = 10_500_000L // every frame at 60 or 90 Hz, every other at 120
        }
    }

    class Manager : SimpleViewManager<FilmDotsView>() {
        override fun getName() = "GlideFilmDots"
        override fun createViewInstance(context: ThemedReactContext) = FilmDotsView(context)

        override fun onDropViewInstance(view: FilmDotsView) {
            view.drop()
            super.onDropViewInstance(view)
        }

        override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
            listOf(EVENT_READY, EVENT_OPENED, EVENT_ACT).associateWith { mapOf("registrationName" to it) }

        @ReactProp(name = "light")
        fun setLight(view: FilmDotsView, value: Boolean) = view.update(view.scene.copy(light = value))

        @ReactProp(name = "calm")
        fun setCalm(view: FilmDotsView, value: Boolean) = view.update(view.scene.copy(calm = value))

        @ReactProp(name = "tv")
        fun setTv(view: FilmDotsView, value: Boolean) = view.update(view.scene.copy(tv = value))

        @ReactProp(name = "side")
        fun setSide(view: FilmDotsView, value: Boolean) = view.update(view.scene.copy(side = value))

        @ReactProp(name = "artHeight")
        fun setArtHeight(view: FilmDotsView, value: Float) = view.update(view.scene.copy(artHeight = value))

        @ReactProp(name = "topInset")
        fun setTopInset(view: FilmDotsView, value: Float) = view.update(view.scene.copy(topInset = value))

        override fun receiveCommand(view: FilmDotsView, commandId: String, args: ReadableArray?) {
            when (commandId) {
                "story" -> args?.let { view.story(it.getDouble(0).toFloat(), it.getDouble(1).toFloat()) }
                "skipOpening" -> view.update(view.scene.copy(skipped = true))
                else -> Unit
            }
        }
    }

    private companion object {
        const val EVENT_READY = "onReady"
        const val EVENT_OPENED = "onOpened"
        const val EVENT_ACT = "onAct"
    }
}
