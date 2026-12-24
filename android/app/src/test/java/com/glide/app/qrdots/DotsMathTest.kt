package com.glide.app.qrdots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DotsMathTest {
    @Test
    fun `every shape fits the same square in the free room`() {
        // The TV's Sync page: the square is the QR code's size, 270.
        val l = DotsMath.layout("tv", w = 408f, h = 408f, inset = 106f, pad = 16f)
        assertEquals(257f, l[0], 0.01f) // centred right of the inset
        assertEquals(204f, l[1], 0.01f)
        assertEquals(270f, l[3] * 2 * 1.105f, 0.01f) // the phone is bound by height
        assertEquals(270f, l[5] * 2 * 1.32f, 0.01f) // the TV by width
        assertTrue(DotsMath.layout("tv", 408f, 408f, 0f, 16f)[5] > l[5]) // the room widens on arrival
        assertTrue(DotsMath.layout("chat", 300f, 56f, 0f, 16f)[5] > 0f) // a small phone's low room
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

    @Test
    fun `a story that starts on the subject rests there, then runs the other way round`() {
        val there = DotsMath.layout("parcel", 361f, 320f, 0f, 16f)
        val back = DotsMath.layout("parcel", 361f, 320f, 0f, 16f, subjectFirst = true)
        assertEquals(there[5], back[3], 0.001f)
        assertEquals(there[3], back[5], 0.001f)
        assertEquals(DotsMath.middles("parcel").toList().chunked(2).reversed(), DotsMath.middles("parcel", true).toList().chunked(2))
        var t = 0f
        repeat(50) { t = DotsMath.storyTime(t, arrived = false, d = 0.1f, subjectFirst = true) }
        assertTrue("still whole after 5 s", t < 2.2f)
        repeat(130) { t = DotsMath.storyTime(t, arrived = false, d = 0.1f, subjectFirst = true) }
        assertTrue("back at the start in one loop, was $t", t < 2.2f)
    }

    @Test
    fun `the vertex shader leaves the shared turns to the CPU, or an old TV's GPU shows no dots`() {
        val trig = Regex("\\b(sin|cos)\\(").findAll(Shaders.VERTEX).count()
        assertTrue("$trig sines and cosines a dot: 20 took it past the Mali-400's 512 instructions", trig <= 8)
    }
}
