package com.glide.app.player

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class SubtitleReferenceAlignTest {
    @Test
    fun findsAKnownShiftAgainstAReferenceSubtitle() {
        val rnd = Random(7)
        var t = 5.0
        val rs = ArrayList<Double>()
        val re = ArrayList<Double>()
        while (t < 900) {
            val len = 1.0 + rnd.nextDouble() * 3
            rs += t; re += t + len
            t += len + 0.5 + rnd.nextDouble() * 6
        }
        // The external subtitle shows every line 3 s early: it needs a delay of +3 s.
        val s = DoubleArray(rs.size) { rs[it] - 3 }
        val e = DoubleArray(re.size) { re[it] - 3 }
        val clips = SubtitleAligner.referenceClips(rs.toDoubleArray(), re.toDoubleArray())
        val result = SubtitleAligner.align(clips, s, e, 0.0, doubleArrayOf(1.0))
        assertNotNull(result)
        assertEquals(3.0, result!!.delayS, 0.05)
    }
}
