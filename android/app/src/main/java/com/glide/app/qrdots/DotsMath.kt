package com.glide.app.qrdots

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min

/** The numbers behind the QR screens' dots, kept apart from the view so they can be tested. */
object DotsMath {
    const val COUNT = 16020 // 60 columns of 267; scripts/qr-dots/gen.js
    const val SCALE = 16384f
    const val SHAPES = 6 // phone, plane, tv, chat, parcel, server
    const val LOOP = 14f // the waiting story: phone, plane, the subject, back
    const val HOLD = 10.4f // the subject, whole
    const val STILL = 5.6f // the whole plane, for calm motion

    private const val REST = 2.2f // the first shape is whole until here
    private const val REST_PACE = 0.38f // a story that starts on the subject rests there for about 6 s

    val SUBJECTS = listOf("tv", "chat", "parcel", "server")

    private val PHONE = floatArrayOf(0.48f, 1.105f, 0.03f, -0.065f)
    private val PLANE = floatArrayOf(1.14f, 1.05f, -0.26f, -0.05f)

    /**
     * The room a shape takes over its whole hold, in shape units: half its width, half its height, and
     * where its middle is (x, y up). Measured by running the shader's sums over qr_dots.bin. The
     * plane's leaves out its trail, which may fade.
     */
    private fun reach(subject: String): FloatArray = when (subject) {
        "chat" -> floatArrayOf(1.075f, 1.055f, 0f, -0.065f)
        "parcel" -> floatArrayOf(1.125f, 1.075f, 0.015f, -0.145f)
        "server" -> floatArrayOf(1.07f, 1.145f, 0.01f, -0.125f)
        else -> floatArrayOf(1.32f, 0.945f, 0.08f, -0.055f)
    }

    /** The shapes' reach in story order: phone, plane, [subject], or the other way round. */
    private fun reaches(subject: String, subjectFirst: Boolean) =
        listOf(PHONE, PLANE, reach(subject)).let { if (subjectFirst) it.reversed() else it }

    /** The middles of the shapes in story order: x, y, x, y, x, y. */
    fun middles(subject: String, subjectFirst: Boolean = false): FloatArray =
        reaches(subject, subjectFirst).flatMap { listOf(it[2], it[3]) }.toFloatArray()

    /**
     * The layout in a [w] x [h] view whose left [inset] stays clear: centre x, centre y, the clear
     * edge, then the size of one shape unit for each stage. Every shape fits the same square, [pad]
     * inside the free room, where the edge's fade does not reach it. Same unit throughout.
     */
    fun layout(subject: String, w: Float, h: Float, inset: Float, pad: Float, subjectFirst: Boolean = false): FloatArray {
        val left = inset.coerceIn(0f, w)
        val room = min(w - left, h)
        val side = room - 2 * min(pad, 0.08f * room)
        val out = floatArrayOf((left + w) / 2, h / 2, left, 0f, 0f, 0f)
        reaches(subject, subjectFirst).forEachIndexed { i, r -> out[3 + i] = side / 2 / max(r[0], r[1]) }
        return out
    }

    /** The place in the story [d] seconds after [t]. Arrived, it runs to [HOLD] and stays. */
    fun storyTime(t: Float, arrived: Boolean, d: Float, subjectFirst: Boolean = false): Float = when {
        subjectFirst -> (t + d * if (t < REST) REST_PACE else 1f) % LOOP
        !arrived -> (t + d) % LOOP
        t < HOLD -> min(HOLD, max(t, REST) + d * 2.6f) // before 2.2 s it is all phone anyway
        else -> max(HOLD, t - d * 2.6f)
    }

    /** [from] on its way to [to], [d] seconds later. */
    fun ease(from: Float, to: Float, d: Float): Float = to + (from - to) * exp(-d * 5f)
}
