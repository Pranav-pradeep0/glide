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

    val SUBJECTS = listOf("tv", "chat", "parcel", "server")

    /**
     * How far the shapes reach from the centre, in shape units: [ex, ey] for phone, plane and the
     * subject, measured on the approved mock-up. The plane's ex leaves out its trail, which may fade.
     */
    fun extents(subject: String): Array<FloatArray> {
        val own = when (subject) {
            "chat" -> floatArrayOf(1.13f, 1.20f)
            "parcel" -> floatArrayOf(1.17f, 1.26f)
            "server" -> floatArrayOf(1.10f, 1.30f)
            else -> floatArrayOf(1.40f, 1.00f)
        }
        return arrayOf(floatArrayOf(0.51f, 1.05f), floatArrayOf(0.97f, 1.19f), own)
    }

    /**
     * The layout in a [w] x [h] view whose left [inset] stays clear: centre x, centre y, the clear
     * edge, then the size of one shape unit for each stage. Same unit as [w] and [h].
     */
    fun layout(subject: String, w: Float, h: Float, inset: Float): FloatArray {
        val left = inset.coerceIn(0f, w)
        val e = extents(subject)
        val out = floatArrayOf((left + w) / 2, h / 2, left, 0f, 0f, 0f)
        for (i in 0..2) out[3 + i] = 0.95f * min((w - left) / 2 / e[i][0], h / 2 / e[i][1])
        return out
    }

    /** The place in the story [d] seconds after [t]. Arrived, it runs to [HOLD] and stays. */
    fun storyTime(t: Float, arrived: Boolean, d: Float): Float = when {
        !arrived -> (t + d) % LOOP
        t < HOLD -> min(HOLD, max(t, 2.2f) + d * 2.6f) // before 2.2 s it is all phone anyway
        else -> max(HOLD, t - d * 2.6f)
    }

    /** [from] on its way to [to], [d] seconds later. */
    fun ease(from: Float, to: Float, d: Float): Float = to + (from - to) * exp(-d * 5f)
}
