package com.glide.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LowMemoryTest {
    private val gib = 1L shl 30

    @Test fun decide() {
        assertTrue(LowMemory.decide(true, 4 * gib))
        assertTrue(LowMemory.decide(false, 900L shl 20)) // "1 GB" device
        assertTrue(LowMemory.decide(false, 3 * gib / 2))
        assertFalse(LowMemory.decide(false, 1800L shl 20)) // "2 GB" device
    }
}
