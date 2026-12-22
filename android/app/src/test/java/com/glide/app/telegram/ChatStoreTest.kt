package com.glide.app.telegram

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatStoreTest {
    private fun chat(id: Long, order: Long, listed: Boolean = true) =
        ChatEntry(id, "c$id", group = false, listed = listed, photo = 0, orders = mapOf(0 to order))

    private fun ChatStore.ids(list: Int = 0, limit: Int = 100) = snapshot(list, limit).map { it.id }

    @Test
    fun ordersByPlaceThenIdBothDescending() {
        val s = ChatStore()
        listOf(chat(1, 10), chat(2, 30), chat(3, 10)).forEach(s::add)
        assertEquals(listOf(2L, 3L, 1L), s.ids())
    }

    @Test
    fun thePageIsCutBeforeUnlistedChatsAreDropped() {
        val s = ChatStore()
        listOf(chat(1, 30), chat(2, 20, listed = false), chat(3, 10)).forEach(s::add)
        assertEquals(listOf(1L), s.ids(limit = 2))
        assertEquals(listOf(1L, 3L), s.ids(limit = 3))
    }

    @Test
    fun positionsMoveAddAndRemove() {
        val s = ChatStore()
        s.add(chat(1, 10))
        s.add(chat(2, 20))
        assertTrue(s.position(1, 0, 30))
        assertEquals(listOf(1L, 2L), s.ids())
        assertTrue(s.position(2, 5, 1))
        assertEquals(listOf(2L), s.ids(list = 5))
        assertTrue(s.position(2, 0, 0))
        assertEquals(listOf(1L), s.ids())
        // Nothing moved, an unknown chat, a channel: nothing to tell.
        assertFalse(s.position(1, 0, 30))
        assertFalse(s.position(9, 0, 30))
        s.add(chat(3, 1, listed = false))
        assertFalse(s.position(3, 0, 40))
    }

    @Test
    fun clearForgetsEverything() {
        val s = ChatStore()
        s.add(chat(1, 10))
        s.setLoaded(0, 100)
        s.saved = 1
        assertTrue(s.isLoaded(0, 100))
        assertFalse(s.isLoaded(0, 200))
        s.clear()
        assertFalse(s.isLoaded(0, 100))
        assertEquals(emptyList<Long>(), s.ids())
        assertEquals(0L, s.saved)
    }

    @Test
    fun changesAreSentAtMostOncePerGap() {
        val g = ChangeGate(2000)
        assertNull(g.schedule(10_000, false))
        g.changed()
        assertEquals(0L, g.schedule(10_000, false))
        assertNull(g.schedule(10_000, false))
        assertTrue(g.fire(10_000, false))
        g.changed()
        assertEquals(1500L, g.schedule(10_500, false))
        assertTrue(g.fire(12_000, false))
        assertFalse(g.fire(12_000, false))
    }

    @Test
    fun changesWhileHeldAreSentAfter() {
        val g = ChangeGate(2000)
        g.changed()
        assertNull(g.schedule(10_000, true))
        // A film starting while a send waits: that one is dropped, the change kept.
        assertEquals(0L, g.schedule(10_000, false))
        assertFalse(g.fire(10_000, true))
        assertEquals(0L, g.schedule(90_000, false))
        assertTrue(g.fire(90_000, false))
    }
}
