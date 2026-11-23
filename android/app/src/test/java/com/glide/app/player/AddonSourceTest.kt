package com.glide.app.player

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AddonSourceTest {
    private val resolve = "https://torrentio.strem.fun/resolve/realdebrid/KEY/abc/null/0/film.mkv"

    @Test
    fun placeholderClipsOnTheAskedHost() {
        for (clip in listOf("downloading_v3", "failed_access_v3", "limits_exceeded_v2", "failed_infringement_v3")) {
            assertTrue(clip, AddonSource.isPlaceholder(resolve, "https://torrentio.strem.fun/videos/$clip.mp4"))
        }
        assertTrue(AddonSource.isPlaceholder("http://192.168.1.5:7000/films/play/x", "http://192.168.1.5:7000/videos/downloading_v3.mp4"))
        assertTrue(AddonSource.isPlaceholder(resolve, "https://TORRENTIO.strem.fun/videos/downloading_v3.mp4"))
    }

    @Test
    fun realFilesAndOtherHostsPlay() {
        // The debrid service's file after the redirect.
        assertFalse(AddonSource.isPlaceholder(resolve, "https://abc.download.real-debrid.com/d/XYZ/film.mkv"))
        // Same name on another host: someone's real video.
        assertFalse(AddonSource.isPlaceholder(resolve, "https://cdn.example.com/videos/downloading_v3.mp4"))
        // Near misses on the asked host.
        assertFalse(AddonSource.isPlaceholder(resolve, "https://torrentio.strem.fun/videos/downloading.mp4"))
        assertFalse(AddonSource.isPlaceholder(resolve, "https://torrentio.strem.fun/videos/Big_Buck_v1.mp4"))
        assertFalse(AddonSource.isPlaceholder(resolve, "https://torrentio.strem.fun/videos/downloading_v3.mp4.mkv"))
        assertFalse(AddonSource.isPlaceholder(resolve, "https://torrentio.strem.fun/media/downloading_v3.mp4"))
        // No redirect at all.
        assertFalse(AddonSource.isPlaceholder(resolve, resolve))
        assertFalse(AddonSource.isPlaceholder("not a url", "::"))
    }
}
