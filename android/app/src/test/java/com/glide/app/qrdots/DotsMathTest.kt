package com.glide.app.qrdots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DotsMathTest {
    @Test
    fun `each stage is as large as its free room allows`() {
        val l = DotsMath.layout("tv", w = 480f, h = 500f, inset = 140f)
        assertEquals(310f, l[0], 0.01f) // centred right of the inset
        assertEquals(250f, l[1], 0.01f)
        assertEquals(0.95f * 250 / 1.05f, l[3], 0.01f) // the phone is bound by height
        assertEquals(0.95f * 170 / 1.40f, l[5], 0.01f) // the TV by width
        assertTrue(DotsMath.layout("tv", 480f, 500f, 0f)[5] > l[5]) // the room widens on arrival
    }

    @Test
    fun `the story loops, and arriving runs to the subject and holds`() {
        assertEquals(1f, DotsMath.storyTime(13f, arrived = false, d = 2f), 0.001f)
        var t = 0f
        repeat(200) {
            t = DotsMath.storyTime(t, arrived = true, d = 0.033f)
            assertTrue(t <= DotsMath.HOLD)
        }
        assertEquals(DotsMath.HOLD, t, 0.001f)
        t = 13f // on the way back to the phone: it turns round
        repeat(200) { t = DotsMath.storyTime(t, arrived = true, d = 0.033f) }
        assertEquals(DotsMath.HOLD, t, 0.001f)
    }
}
