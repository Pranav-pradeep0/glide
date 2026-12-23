package com.glide.app.qrdots

import android.opengl.GLES20
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.min

/** Draws one moment of the film with [gl]: each part of it with a small program of its own (FilmShaders). */
internal class FilmPainter(private val gl: DotsGl, private val tv: Boolean, data: FloatArray) {
    private val starts = FilmPoints.starts(data)
    private val land = FilmLand(data, starts[FilmPoints.SUN], if (tv) 4 else 8) // an eighth of a second, for 30 frames or 60
    private val hills: FloatBuffer = floats(land.size(land.turns - 1) * 8 + 8)
    private var points = 0
    private val hillBuffers = IntArray(land.turns)
    private var frame = -1

    /** The programs, for [warm] to make before their turn comes: each takes a TV 80 ms. */
    private val waiting = ArrayDeque<String>()
    private var clock = 0f
    private var rise = 0f
    private var aspect = 0f

    init {
        for (part in listOf(FilmPoints.FRONT, FilmPoints.SIDES, FilmPoints.GROUND)) waiting += program(part)
        for (leg in 1..2) for (act in listOf(0, 1, if (tv) 3 else 2)) waiting += program(FilmPoints.TEXT, leg, act)
        waiting += program(FilmPoints.TEXT, 3)
        points = gl.buffer(floats(data.size).apply { put(data).position(0) }, data.size * 4)
    }

    /** Draws [shot]. [still]: on its own, not one of a moving row. */
    fun draw(shot: FilmShot, still: Boolean) {
        moveLand(shot, still)
        if (shot.light) {
            use(shot, FilmPoints.SCREEN)
            points(0)
            for (i in shot.layers downTo 0) {
                gl.set("back", if (shot.layers == 0) 0f else i.toFloat() / shot.layers)
                part(FilmPoints.SCREEN, GLES20.GL_TRIANGLE_FAN)
            }
        }
        use(shot, FilmPoints.LAND)
        for (turn in 0 until land.turns) {
            if (hillBuffers[turn] == 0) continue // its first turn is still to come
            points(land.start(turn))
            gl.bind(hillBuffers[turn])
            for (i in 0..1) gl.attribute(HILLS + i, GLES20.GL_FLOAT, false, 32, i * 16)
            gl.set("blend", if (still) 0f else Math.floorMod(frame - turn, land.turns) / land.turns.toFloat())
            gl.draw(GLES20.GL_POINTS, 0, land.size(turn))
        }
        for (i in 0..1) gl.noAttribute(HILLS + i)
        points(0)
        use(shot, FilmPoints.SUN)
        part(FilmPoints.SUN)
        val leg = min(shot.look.page, 3.999f).toInt()
        val middle = leg == 1 || leg == 2
        use(shot, FilmPoints.TEXT, leg)
        part(FilmPoints.TEXT)
        if (middle) use(shot, FilmPoints.TEXT, leg, if (shot.look.talk > .001f) 1 else if (tv) 3 else 2)
        part(FilmPoints.EXTRA)
        if (shot.w0 < .95f) for (kind in FilmPoints.FRONT..FilmPoints.GROUND) { // the frame, gone on the first page
            use(shot, kind)
            part(kind)
        }
    }

    private fun moveLand(shot: FilmShot, still: Boolean) {
        // All of it at once, unless this is the opening: the land is still dark there, and the logo should not wait.
        val first = still || frame < 0 && shot.look.rise > .12f
        if (frame < 0) {
            clock = shot.look.clock
            rise = shot.look.rise
            aspect = shot.aspect
        }
        frame = (frame + 1) % land.turns
        for (turn in if (first) 0 until land.turns else frame..frame) {
            // A turn is for the frame its next one comes, as far ahead as the last frame came, times the turns.
            fun next(now: Float, before: Float) = if (first) now else now + (now - before) * land.turns
            land.move(turn, next(shot.look.clock, clock), next(shot.look.rise, rise), next(shot.aspect, aspect), first)
            hills.clear()
            hills.put(land.hills[turn]).position(0)
            hillBuffers[turn] = gl.buffer(hills, land.hills[turn].size * 4, hillBuffers[turn])
        }
        clock = shot.look.clock
        rise = shot.look.rise
        aspect = shot.aspect
    }

    /** Makes one more program: call it after a frame, once the logo stands still, or its dots stutter in. */
    fun warm() {
        waiting.removeFirstOrNull()?.let(gl::use)
    }

    private fun program(part: Int, leg: Int = 0, act: Int = 0) = "#define PART $part\n#define LEG $leg\n#define ACT $act\n"

    private fun use(shot: FilmShot, part: Int, leg: Int = 0, act: Int = 0) {
        gl.use(program(part, leg, act))
        shot.send(gl)
    }

    /** The dots' own attributes, from dot [first]. */
    private fun points(first: Int) {
        gl.bind(points)
        for (i in 0 until HILLS) gl.attribute(i, GLES20.GL_FLOAT, false, FilmPoints.FLOATS * 4, first * FilmPoints.FLOATS * 4 + i * 16)
    }

    private fun part(part: Int, mode: Int = GLES20.GL_POINTS) = gl.draw(mode, starts[part], starts[part + 1] - starts[part])

    companion object {
        private const val HILLS = 7

        /** Measured on a 1 GB Mi TV (Mali-450): it draws all of the land at 18 frames a second. */
        private const val TV_LAND = .5

        /** The dots for this kind of device. Slow (a second on that TV): not on a thread that draws. */
        fun points(tv: Boolean) = FilmPoints.build(land = if (tv) TV_LAND else 1.0)

        val ATTRIBUTES = arrayOf("place", "shape", "lock", "logo", "chrome", "text", "rnd", "hillA", "hillB")

        private fun floats(count: Int) = ByteBuffer.allocateDirect(count * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
    }
}
