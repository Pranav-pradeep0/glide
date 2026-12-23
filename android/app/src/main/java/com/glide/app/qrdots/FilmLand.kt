package com.glide.app.qrdots

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.sin

/**
 * The hills under the film's land dots: too many steps for a small chip's vertex shader, so they are
 * worked out here, one of [turns] parts of the dots a frame. Each part is worked out for the frame its next
 * turn comes, and the shader blends from the last answer to that one, so nothing jumps.
 */
internal class FilmLand(points: FloatArray, private val count: Int, val turns: Int) {
    private val place = FloatArray(count * 3) { points[it / 3 * FilmPoints.FLOATS + 1 + it % 3] }

    /** For each part, eight numbers a dot: height, slope across, slope away and how far hidden, then the next. */
    val hills = Array(turns) { FloatArray(size(it) * 8) }

    fun start(turn: Int) = turn * count / turns
    fun size(turn: Int) = start(turn + 1) - start(turn)

    /** Moves part [turn] on to what it will be at [clock], [rise] and [aspect]; [still]: at once. */
    fun move(turn: Int, clock: Float, rise: Float, aspect: Float, still: Boolean) {
        val out = hills[turn]
        val cz = clock * .55f + 4
        val eye = valley(cz + 1.2f)
        val sunX = sunX(aspect)
        val from = start(turn)
        for (i in 0 until size(turn)) {
            val at = i * 8
            for (k in 0 until 4) out[at + k] = out[at + 4 + k]
            val u = place[(from + i) * 3]
            val v = place[(from + i) * 3 + 1]
            val far = place[(from + i) * 3 + 2]
            val wide = 2 * far * max(aspect, .9f) / F * 1.05f
            val dz = mod(v * far - cz, far)
            val x = mod((u * .5f + .5f) * wide - eye, wide) - wide * .5f
            val wx = x + eye
            val wz = dz + cz
            val across = (x / max(dz, .05f) * F - sunX) / .3f
            val gap = 1 - .82f * (if (across * across > 20) 0f else exp(-across * across)) * step(1.5f, 5f, dz)
            val h = land(wx, wz) * rise
            var hidden = 0f
            for (s in SIGHT) hidden = max(hidden, land(eye + x * s, cz + dz * s) * rise * gap - (EYE + (h * gap - EYE) * s))
            out[at + 4] = h
            out[at + 5] = land(wx + .09f, wz) * rise - h
            out[at + 6] = land(wx, wz + .09f) * rise - h
            out[at + 7] = hidden
            if (still) for (k in 0 until 4) out[at + k] = out[at + 4 + k]
        }
    }

    companion object {
        private const val EYE = .95f // H and F of the shader
        private const val F = 1.12f

        /** Where on the way from the eye to a dot a hill could hide it. */
        private val SIGHT = FloatArray(6) { 1 - Math.pow((it + 1) / 7.0, 1.6).toFloat() }
        private const val STEPS = 1024
        private const val SCALE = STEPS / 6.2831855f
        private val SINES = FloatArray(STEPS + 1) { sin(it * 2 * Math.PI / STEPS).toFloat() }

        /** A table: sin() itself would take most of a TV's frame. */
        private fun sine(x: Float): Float {
            val at = x * SCALE + STEPS * 64 // above zero for every place on the film
            val i = at.toInt()
            val a = SINES[i and (STEPS - 1)]
            return a + (SINES[(i and (STEPS - 1)) + 1] - a) * (at - i)
        }

        private fun mod(a: Float, b: Float) = a - b * floor(a / b)

        private fun step(from: Float, to: Float, v: Float): Float {
            val x = ((v - from) / (to - from)).coerceIn(0f, 1f)
            return x * x * (3 - 2 * x)
        }

        fun valley(z: Float) = 1.1f * sine(z * .21f) + .5f * sine(z * .47f + 1)

        /** The sun, always inside the picture. */
        fun sunX(aspect: Float) = minOf(.4f, aspect * .6f)

        private fun land(x: Float, z: Float): Float {
            val bank = step(.8f, 3.4f, abs(x - valley(z)))
            if (bank == 0f) return 0f
            val a = 1 - abs(sine(x * .62f + 1.1f * sine(z * .43f)))
            val b = 1 - abs(sine(z * .71f + 1.3f * sine(x * .52f + 2)))
            val c = 1 - abs(sine(x * 1.9f + z * 1.3f + sine(z * .9f)))
            return bank * (.45f + 3.1f * a * b + 1.3f * a * a + .5f * c * (a + b))
        }
    }
}
