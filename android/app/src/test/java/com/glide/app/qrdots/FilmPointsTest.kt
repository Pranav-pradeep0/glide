package com.glide.app.qrdots

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FilmPointsTest {
    @Test
    fun `every kind of dot has its share, the same every time, with no broken numbers`() {
        val data = FilmPoints.build()
        val all = FilmPoints.COUNT + FilmPoints.EDGE + 2
        assertEquals(all * FilmPoints.FLOATS, data.size)
        assertTrue(data.all { it.isFinite() })
        val kinds = IntArray(8)
        for (i in 0 until all) kinds[data[i * FilmPoints.FLOATS].toInt()]++
        // land and water, sun, glow, the free dots, the frame's three parts, the solid screen
        assertArrayEquals(intArrayOf(16640, 910, 520, 5460, 1300, 780, 390, 322), kinds)
        assertArrayEquals(data, FilmPoints.build(), 0f)
        // Each part is one row of dots, which is how it is drawn: land, sun and glow, free ones, frame, screen.
        val starts = FilmPoints.starts(data)
        val sizes = (0..7).map { starts[it + 1] - starts[it] }
        assertEquals(listOf(16640, 1430, 5460, 1300, 780, 390, 322), listOf(sizes[0], sizes[1], sizes[2] + sizes[3]) + sizes.drop(4))
        assertTrue((starts[FilmPoints.TEXT] until starts[FilmPoints.FRONT]).all { data[it * FilmPoints.FLOATS + 23] == 1f })
    }

    @Test
    fun `half the land leaves every other part as it was`() {
        val full = FilmPoints.starts(FilmPoints.build())
        val half = FilmPoints.starts(FilmPoints.build(land = 0.5))
        assertEquals(8320.0, half[1].toDouble(), 10.0)
        for (part in 1..7) assertEquals((full[part + 1] - full[part]).toDouble(), (half[part + 1] - half[part]).toDouble(), 10.0)
    }

    @Test
    fun `the land blends towards its next answer without a jump`() {
        val data = FilmPoints.build()
        val land = FilmLand(data, FilmPoints.starts(data)[1], turns = 4)
        land.move(0, 12f, 1f, 1.5f, still = true)
        land.move(0, 12.1f, 1f, 1.5f, still = false)
        val first = land.hills[0].copyOf()
        assertTrue(first.all { it.isFinite() })
        land.move(0, 12.2f, 1f, 1.5f, still = false)
        for (i in 0 until land.size(0)) for (k in 0..3) assertEquals(first[i * 8 + 4 + k], land.hills[0][i * 8 + k], 0f)
    }
}
