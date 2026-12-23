package com.glide.app.qrdots

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FilmStoryTest {
    private class Sent : Uniforms {
        val names = mutableSetOf<String>()
        override fun set(name: String, x: Float) { names += name }
        override fun set(name: String, x: Float, y: Float) { names += name }
        override fun set(name: String, x: Float, y: Float, z: Float) { names += name }
        override fun set(name: String, x: Float, y: Float, z: Float, w: Float) { names += name }
    }

    @Test
    fun `the opening reaches its end, and skipping jumps there`() {
        val story = FilmStory()
        repeat(60) { story.step(0.05f, 0f, skipped = false, calm = false) }
        assertTrue(!story.opened) // 3 s
        repeat(60) { story.step(0.05f, 0f, skipped = false, calm = false) }
        val end = story.look(0f, 0f, calm = false, tv = false)
        assertTrue(story.opened)
        assertEquals(listOf(1f, 1f, 1f, 1f), listOf(end.rise, end.enter, end.room, end.playing))
        assertTrue(end.clock > 14f && story.play == 0f)

        val skipped = FilmStory()
        skipped.step(0f, 0f, skipped = true, calm = false)
        assertTrue(skipped.opened)
        assertEquals(12f, skipped.clock, 0f)
    }

    private fun acts(tv: Boolean): List<Int> {
        val story = FilmStory()
        val seen = mutableListOf<Int>()
        repeat(230) { // 11.5 s on page 2
            story.step(0.05f, 2f, skipped = true, calm = false)
            val act = story.look(2f, 0f, calm = false, tv = tv).act
            if (seen.lastOrNull() != act) seen += act
        }
        return seen
    }

    @Test
    fun `page 2 shows three features on a phone and two on a TV`() {
        assertEquals(listOf(0, 1, 2, 0), acts(tv = false))
        assertEquals(listOf(0, 1, 0, 1), acts(tv = true))
        val story = FilmStory()
        assertEquals(2, story.look(2.2f, 0f, calm = true, tv = false).act)
        assertEquals(1, story.look(1.8f, 0f, calm = true, tv = true).act)
        assertEquals(0, story.look(1.2f, 0f, calm = true, tv = false).act)
    }

    @Test
    fun `the layouts stay inside the view, and above the words`() {
        val sizes = listOf(390f to 844f, 320f to 568f, 412f to 915f, 960f to 540f, 844f to 390f, 800f to 1280f)
        for ((w, h) in sizes) for (light in listOf(false, true)) {
            val side = w > h
            val l = filmLayout(w, h, side, light, artHeight = h - 272, topInset = 40f)
            // Beside the words the dark film runs off the right edge by design.
            val boxes = listOf(l.device, l.show, l.lock) + if (light || !side) listOf(l.film) else emptyList()
            for (b in boxes) {
                assertTrue("$w x $h $b", b.midX - b.halfX >= 0 && b.midX + b.halfX <= w + 0.01f)
                assertTrue("$w x $h $b", b.midY - b.halfY >= 0 && b.midY + b.halfY <= (if (side) h else h - 272 + if (b == l.film) l.lower else 0f) + 0.01f)
            }
            // The first page's words are two lines (about 60 dp) shorter than the longest page's.
            assertTrue(l.lower <= 60)
            if (light && !side) assertEquals(48f, l.film.midY - l.film.halfY, 0.01f)
        }
    }

    @Test
    fun `every uniform of the shader is sent, and the solid screen has layers only between the ends`() {
        val story = FilmStory()
        val layout = filmLayout(390f, 844f, side = false, light = true, artHeight = 572f, topInset = 40f)
        fun shot(page: Float) = FilmShot(layout, story.look(page, 0f, calm = true, tv = false), 1170, 2532, 3f, tv = false, light = true)
        assertEquals(0, shot(0f).layers)
        for (page in 1..3) assertTrue(shot(page.toFloat()).layers in 1..24)

        val sent = Sent()
        shot(1f).send(sent)
        val declared = Regex("uniform \\w+ ([^;]+);").findAll(FilmShaders.VERTEX + FilmShaders.FRAGMENT)
            .flatMap { it.groupValues[1].split(",") }.map { it.trim() }.toSet()
        assertEquals(declared - setOf("back", "blend"), sent.names) // the painter's own
    }
}
