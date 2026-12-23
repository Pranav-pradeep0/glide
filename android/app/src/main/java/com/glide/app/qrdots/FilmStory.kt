package com.glide.app.qrdots

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/** Where a shader's uniforms go. */
internal interface Uniforms {
    fun set(name: String, x: Float)
    fun set(name: String, x: Float, y: Float)
    fun set(name: String, x: Float, y: Float, z: Float)
    fun set(name: String, x: Float, y: Float, z: Float, w: Float)
}

/** A picture's middle and half its size. */
internal data class Box(val midX: Float, val midY: Float, val halfX: Float, val halfY: Float)

/** Where the film is at each stop, in dp. [clear] and [soft]: left, top, right, bottom. */
internal class FilmLayout(
    val open: Box, val film: Box, val device: Box, val show: Box, val lock: Box,
    val unit: Float, val item: Float, val arc: Float, val card: Float,
    val clear: FloatArray, val soft: FloatArray,
    /** How much lower [clear] ends on the first page. */
    val lower: Float = 0f,
)

/** Upright, the first page's words are two lines shorter than the longest page's: the film reaches down to them. */
private const val LOWER = 48f

/** The mock-up's layouts (mount.js) for a view [w] x [h] dp: beside the words ([side]) or above them. */
internal fun filmLayout(w: Float, h: Float, side: Boolean, light: Boolean, artHeight: Float, topInset: Float): FilmLayout {
    val open = Box(w / 2, h / 2, w / 2, h / 2)
    if (side) {
        val sx = w / 960
        val sy = h / 540
        val k = min(sx, sy)
        fun box(x: Float, y: Float, halfX: Float, halfY: Float) = Box(x * sx, y * sy, halfX * k, halfY * k)
        return FilmLayout(
            open = open,
            film = if (light) box(666f, 270f, 246f, 222f) else box(664f, 270f, 480f, 270f),
            device = box(664f, 338f, 170f, 96f),
            show = box(664f, 222f, 206f, 116f),
            lock = box(672f, 346f, 122f, 100f),
            unit = 206 * k, item = 38 * k, arc = 76 * k,
            card = if (light) 20 * k else 0f,
            clear = floatArrayOf(if (light) -60 * k else 396 * sx, -60 * k, w + 60 * k, h + 60 * k),
            soft = floatArrayOf(if (light) 40 * k else 150 * k, 40 * k, 40 * k, 40 * k),
        )
    }
    val top = artHeight
    // Not under .1: before the sizes arrive the shader still divides by the unit.
    val a = minOf(1.6f, (w - 90) / 300, (top - 40) / 330).coerceAtLeast(0.1f)
    // The light card's top edge is 8 under the status bar; its bottom edge 16 above the words.
    val cardTop = topInset + 8
    return FilmLayout(
        open = open,
        film = if (light) Box(w / 2, (cardTop + top + LOWER - 16) / 2, w / 2 - 16, max(0f, (top + LOWER - 16 - cardTop) / 2))
        else Box(w / 2, top / 2, w / 2, top / 2),
        device = Box(w / 2, top / 2 + 74 * a, 156 * a, 76 * a),
        show = Box(w / 2, top / 2 + 6 * a, 160 * a, 88 * a),
        lock = Box(w / 2 - 6, top / 2 + 60 * a, 100 * a, 82 * a),
        unit = 150 * a, item = 33 * a, arc = 78 * a,
        card = if (light) 24f else 0f,
        clear = floatArrayOf(-60f, -60f, w + 60, if (light) h + 60 else top),
        soft = floatArrayOf(40f, 40f, 40f, if (light) 40f else 110f),
        lower = LOWER,
    )
}

/** One moment of the story: what mount.js's state() hands to the shader. */
internal data class Look(
    val page: Float, val leave: Float, val clock: Float,
    val rise: Float, val enter: Float, val room: Float, val playing: Float,
    val act: Int, val wipe: Float, val beat: Float, val ring0: Float, val ring1: Float,
    val line: Float, val level: Float, val talk: Float,
)

/** The clocks of the story (mount.js's step and state). The page and leave are the screen's. */
internal class FilmStory {
    var t = 0f // the opening
        private set
    var clock = 12f // the film's own: nothing moves until play is pressed
        private set
    var play = 0f // how long page 2 has been showing its features
        private set

    fun step(d: Float, page: Float, skipped: Boolean, calm: Boolean) {
        if (skipped || calm) t = max(t, SKIPPED)
        if (calm) {
            play = 0f
            return
        }
        t += d
        clock += d * smooth((t - 2.85f) / .5f)
        play = if (page > 1.75f) play + d else 0f
    }

    val opened get() = t >= OPENED

    /** The logo's dots have come together. It stands still for half a second, then the film rises behind it. */
    val logoStands get() = t > .33f

    fun look(page: Float, leave: Float, calm: Boolean, tv: Boolean): Look {
        if (calm) {
            val still = page.roundToInt().toFloat()
            return act(ACT * (if (tv) 1.6f else 2.6f), still, tv)
                .copy(page = still, leave = leave, clock = 19f, rise = 1f, enter = 1f, room = 1f, playing = 0f)
        }
        return act(play, page, tv).copy(
            page = page,
            leave = leave,
            clock = clock,
            rise = if (t < .9f) min(.12f, (t + .1f) * .3f) else max(.12f, smooth((t - .8f) / 2)),
            enter = ((t - 1.15f) / 1.3f).coerceIn(0f, 1f),
            room = (t - 3.1f).coerceIn(0f, 1f),
            playing = smooth((t - 2.75f) / .4f),
        )
    }

    companion object {
        const val ACT = 3.2f
        const val OPENED = 3.65f
        const val SKIPPED = 4.1f

        fun smooth(v: Float): Float {
            val x = v.coerceIn(0f, 1f)
            return x * x * (3 - 2 * x)
        }

        fun ease(v: Float): Float {
            val x = v.coerceIn(0f, 1f)
            return x * x * x * (x * (x * 6 - 15) + 10)
        }

        /** What page 2 shows at time [a]: colour, haptics, subtitle on a phone; subtitle, sound on a TV. */
        private fun act(a: Float, page: Float, tv: Boolean): Look {
            val n = if (page < 1.5f) 0 else floor(a / ACT).toInt() % (if (tv) 2 else 3)
            val x = (a / ACT) % 1
            fun hit(f: Float): Float {
                val d = (x - f) / .16f
                return if (d > 0 && d < 1) smooth(d * 5) * (1 - smooth(d)) else 0f
            }
            fun far(f: Float) = ((x - f) / .42f).coerceIn(0f, 1f)
            val io = smooth(x * 8) * smooth((1 - x) * 8)
            val none = Look(0f, 0f, 0f, 0f, 0f, 0f, 0f, n, 9f, 0f, 0f, 0f, 0f, 0f, 0f)
            if (tv) return none.copy(
                talk = if (n == 0) io else 0f,
                line = if (n == 0) min(1f, x * 1.5f) else min(1f, (1 - x) * 10),
                level = if (n == 1) smooth(x * 1.5f) * smooth((1 - x) * 8) else 0f,
            )
            return none.copy(
                wipe = if (page > 2.02f) 9f else if (n == 0) -1.15f + 2.3f * smooth((x - .2f) / .6f) else 1.2f,
                beat = if (n == 1) hit(.08f) + hit(.5f) else 0f,
                ring0 = far(.08f),
                ring1 = far(.5f),
                talk = if (n == 2) io else 0f,
                line = if (n == 2) minOf(1f, x * 1.5f, (1 - x) * 10) else 0f,
                level = if (n == 1) smooth(x * 8) * smooth((1 - x) * 8) else 0f,
            )
        }
    }
}

/** What the shader needs for [look] on a view [width] x [height] pixels: engine.js's draw, and what is the same for every dot. */
internal class FilmShot(
    private val layout: FilmLayout, val look: Look,
    private val width: Int, private val height: Int, private val density: Float, val tv: Boolean, val light: Boolean,
) {
    private val page = look.page

    // room: 0 the opening, the whole screen is the film. 1: it has made room for the words.
    private val k = FilmStory.ease(look.room) * (1 - max(FilmStory.ease((page - 3) * 1.2f), FilmStory.ease(look.leave)))
    private fun mix(a: Float, b: Float) = (a + (b - a) * k) * density

    private val half0x = mix(layout.open.halfX, layout.film.halfX)
    private val half0y = mix(layout.open.halfY, layout.film.halfY)

    // How much of each picture is showing.
    val w0 = FilmStory.ease(1 - page) + FilmStory.ease(page - 3)
    private val w1 = FilmStory.ease(1 - abs(page - 1))
    private val w2 = FilmStory.ease(1 - abs(page - 2))
    private val w3 = FilmStory.ease(1 - abs(page - 3))
    private val w12 = w1 + w2
    private fun blend(first: Float, of: (Box) -> Float) =
        first * w0 + (of(layout.device) * w1 + of(layout.show) * w2 + of(layout.lock) * w3) * density

    private val halfX = blend(half0x) { it.halfX }
    private val halfY = blend(half0y) { it.halfY }
    val aspect = halfX / halfY
    private val deep = halfY * ((if (tv) .08f else .15f) * w12 + .75f * w3)

    /** How many steps thick the light mode's solid screen is: it is drawn that many times, and once more. */
    val layers = if (!light || page <= 0 || page >= 4) 0 else {
        // Neighbouring layers at most about 3 px apart, however the screen is turned on this page.
        ceil(deep * sin(.28f * w1 + .36f * w2 + .58f * w3) / 3).toInt().coerceIn(1, 24)
    }

    fun send(u: Uniforms) {
        fun half(i: Int, box: Box) = u.set("half$i", box.halfX * density, box.halfY * density)
        val unit = layout.unit * density
        val clock = look.clock
        u.set("size", width.toFloat(), height.toFloat())
        u.set("dpr", density)
        u.set("tv", if (tv) 1f else 0f)
        u.set("paper", if (light) 1f else 0f)
        u.set("clock", clock)
        u.set("page", page)
        u.set("rise", look.rise)
        u.set("enter", look.enter)
        u.set("dotSize", if (tv) .85f else .8f)
        u.set("half0", half0x, half0y)
        half(1, layout.device)
        half(2, layout.show)
        half(3, layout.lock)
        u.set("mid", blend(mix(layout.open.midX, layout.film.midX)) { it.midX }, blend(mix(layout.open.midY, layout.film.midY)) { it.midY })
        u.set("hf", halfX, halfY)
        u.set("w", w0, w1, w2, w3)
        val sway = sin(clock * .7f)
        val yaw = (-.2f + .08f * sway) * w1 + (-.26f + .1f * sway) * w2 + (-.42f + .16f * sway) * w3
        val pitch = .14f * w12 + .16f * w3
        u.set("pose", cos(yaw), sin(yaw), cos(pitch), sin(pitch))
        val corner = max(halfY * ((if (tv) .02f else .15f) * w12 + .2f * w3), layout.card * k * density * w0)
        val bez = halfY * ((if (tv) .025f else .075f) * (w0 + w12) + .1f * w3)
        u.set("corner", corner)
        u.set("bez", bez)
        u.set("deep", deep)
        u.set("aspect", aspect)
        u.set("sx", FilmLand.sunX(aspect))
        // The light mode's screen opens out of the logo.
        val iris = FilmStory.ease(look.enter * 1.15f)
        val edge = (bez + 2 * density) * (1 - w0)
        val reach = iris * hypot(halfX + edge, halfY + edge)
        val screenX = min(halfX + edge, reach)
        val screenY = min(halfY + edge, reach)
        val round = min(screenX, screenY)
        u.set("screen", screenX, screenY)
        u.set("screenR", max(min(corner + bez * (1 - w0), round), round * (1 - iris)))
        val cz = clock * .55f + 4
        u.set("cz", cz)
        u.set("eye", FilmLand.valley(cz + 1.2f), cz)
        val bank = .10f * cos(cz * .21f + .3f)
        u.set("bank", cos(bank), sin(bank))
        val push = look.beat * w2 * unit * .008f // about one dp, everything together
        u.set("shake", push * sin(clock * 44), push * .35f * sin(clock * 44 + 1))
        u.set("unit", unit)
        u.set("item", layout.item * density)
        u.set("arc", layout.arc * density)
        u.set("wipe", look.wipe)
        u.set("beat", look.beat)
        u.set("ring", look.ring0, look.ring1)
        u.set("line", look.line)
        u.set("level", look.level)
        u.set("talk", look.talk)
        u.set("playing", look.playing)
        val clear = layout.clear
        val soft = layout.soft
        u.set("clear", mix(-60f, clear[0]), mix(-60f, clear[1]), mix(width / density + 60, clear[2]), mix(height / density + 60, clear[3] + layout.lower * w0))
        u.set("soft", mix(40f, soft[0]), mix(40f, soft[1]), mix(40f, soft[2]), mix(40f, soft[3]))
        if (light) u.set("ink", 17 / 255f, 17 / 255f, 19 / 255f) else u.set("ink", 1f, 1f, 1f)
    }
}
