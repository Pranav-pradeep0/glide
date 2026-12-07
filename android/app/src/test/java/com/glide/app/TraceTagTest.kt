package com.glide.app

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same tags as src/utils/trace.ts, so a link reads the same in the app's and the player's lines. */
class TraceTagTest {
    @Test
    fun matchesTheAppSide() {
        assertEquals("xqdb", Trace.tag("https://free.flixnest.app/a/video.mkv?t=1"))
        assertEquals("28xm", Trace.tag("https://free.flixnest.app/b/video.mkv?t=1"))
        assertEquals("8t3z", Trace.tag("héllo"))
    }
}
