package com.glide.app.qrdots

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The points of the onboarding film: the generators of the approved mock-up (engine.js), with the same
 * sums in the same order, so keep the order of every even() and rand(). The mock-up's two pictures
 * drawn on a browser canvas (the subtitle's bars, Telegram's plane) are worked out here instead.
 * [build] makes [COUNT] dots, or fewer with less land, and then the corners of the solid screen, [FLOATS] numbers each.
 */
internal object FilmPoints {
    const val COUNT = 26000
    const val EDGE = 320 // corners of the solid screen that light mode draws behind the film
    const val FLOATS = 28 // place, shape, lock, logo, chrome, text, rnd

    // The parts, in the order they lie in the data (and PART in the shader, where TEXT and EXTRA are both 3).
    const val LAND = 0
    const val SUN = 1
    const val EXTRA = 2 // the free dots that are not in the subtitle
    const val TEXT = 3 // the free dots that are
    const val FRONT = 4
    const val SIDES = 5
    const val GROUND = 6
    const val SCREEN = 7

    private val NONE = doubleArrayOf(0.0, 0.0, 0.0, 0.0)
    private val FOLDER = arrayOf(p(-.95, .72), p(-.3, .72), p(-.1, .48), p(.95, .48), p(.95, -.72), p(-.95, -.72))
    private val RING = Array(48) { p(.95 * cos(it / 48.0 * 6.2832), .95 * sin(it / 48.0 * 6.2832)) }
    private val HEX = arrayOf(p(0.0, .95), p(.84, .5), p(.84, -.48), p(0.0, -.95), p(-.84, -.48), p(-.84, .5))
    private const val PLANE =
        "M16.906 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"

    private fun p(x: Double, y: Double) = doubleArrayOf(x, y)

    /** [land]: how much of the land and water to make. Slow chips get by with less; the rest is as designed. */
    fun build(land: Double = 1.0): FloatArray = Maker(COUNT, land).build()

    /** Where each part of [data] starts, and the end. */
    fun starts(data: FloatArray): IntArray {
        val all = data.size / FLOATS
        val starts = IntArray(SCREEN + 2) { all }
        for (i in all - 1 downTo 0) {
            val kind = data[i * FLOATS].toInt()
            starts[if (kind == 3 && data[i * FLOATS + 23] > 1.5f) EXTRA else if (kind == 2) SUN else kind] = i
        }
        return starts
    }

    /** The pixels of the 900 x 150 sheet inside the subtitle's bars, row by row: x, y. */
    fun letters(): List<IntArray> {
        // Two centred rows of bars with round ends, 19 thick: the shape of a subtitle, no words.
        val bars = mutableListOf<DoubleArray>() // from x, to x, y
        for ((y, row) in listOf(52.0 to intArrayOf(84, 150, 58, 118), 96.0 to intArrayOf(122, 70, 96))) {
            var x = 450 - (row.sum() + (row.size - 1) * 17) / 2.0
            for (w in row) {
                bars += doubleArrayOf(x + 9.5, x + w - 9.5, y)
                x += w + 17
            }
        }
        val out = mutableListOf<IntArray>()
        for (y in 0 until 150) for (x in 0 until 900) {
            // The browser keeps a pixel more than 140/255 covered: its middle .05 inside the rim.
            if (bars.any { (from, to, at) -> hypot(x + .5 - (x + .5).coerceIn(from, to), y + .5 - at) < 9.45 }) out += intArrayOf(x, y)
        }
        return out
    }

    /** Telegram's plane (a 24 x 24 SVG path of one outline) as a polygon: x, y. */
    fun plane(): List<DoubleArray> {
        val words = Regex("[a-zA-Z]|-?(\\d+(\\.\\d*)?|\\.\\d+)").findAll(PLANE).map { it.value }.toList()
        val out = mutableListOf<DoubleArray>()
        var i = 0
        var command = ' '
        var x = 0.0
        var y = 0.0
        var bendX = 0.0 // the last curve's second handle, which "s" mirrors
        var bendY = 0.0
        fun next() = words[i++].toDouble()
        while (i < words.size) {
            if (words[i][0].isLetter()) command = words[i++][0]
            when (command) {
                'M' -> {
                    x = next()
                    y = next()
                    out += p(x, y)
                }
                'c', 's' -> {
                    val x1 = if (command == 'c') x + next() else 2 * x - bendX
                    val y1 = if (command == 'c') y + next() else 2 * y - bendY
                    val x2 = x + next()
                    val y2 = y + next()
                    val x3 = x + next()
                    val y3 = y + next()
                    for (k in 1..24) {
                        val t = k / 24.0
                        val u = 1 - t
                        out += p(
                            u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
                            u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
                        )
                    }
                    bendX = x2
                    bendY = y2
                    x = x3
                    y = y3
                }
                'a' -> {
                    // The one arc: a circle's, the short way round, turning clockwise on screen.
                    val r = next()
                    repeat(4) { next() } // its other radius, turn and the two flags
                    val dx = next()
                    val dy = next()
                    val chord = hypot(dx, dy)
                    val h = sqrt(max(0.0, r * r - chord * chord / 4)) / chord
                    val cx = x + dx / 2 - dy * h
                    val cy = y + dy / 2 + dx * h
                    val from = atan2(y - cy, x - cx)
                    var sweep = atan2(y + dy - cy, x + dx - cx) - from
                    if (sweep < 0) sweep += 2 * PI
                    for (k in 1..12) out += p(cx + r * cos(from + sweep * k / 12), cy + r * sin(from + sweep * k / 12))
                    x += dx
                    y += dy
                }
                'z' -> command = ' '
                else -> error("path command $command")
            }
        }
        return out
    }

    /** Whether ([x], [y]) is inside the closed [polygon], by the nonzero rule. */
    fun inside(polygon: List<DoubleArray>, x: Double, y: Double): Boolean {
        var winding = 0
        for (i in polygon.indices) {
            val a = polygon[i]
            val b = polygon[(i + 1) % polygon.size]
            val side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])
            if (a[1] <= y && b[1] > y && side > 0) winding++
            if (a[1] > y && b[1] <= y && side < 0) winding--
        }
        return winding != 0
    }

    /** The plane's insides as a fine grid of places in a dot picture's own units (-0.7 to 0.7, y up). */
    fun grid(): List<DoubleArray> {
        val shape = plane()
        val out = mutableListOf<DoubleArray>()
        var y = -.7
        while (y < .7) {
            var x = -.7
            while (x < .7) {
                if (inside(shape, 12 + 12 * x, 12 - 12 * y)) out += p(x, y)
                x += .012
            }
            y += .012
        }
        return out
    }

    private class Maker(private val all: Int, private val land: Double) {
        private val count = all - (all * .64 * (1 - land)).toInt()
        private var step = 0
        private var seed = 7L
        private val data = FloatArray((count + EDGE + 2) * FLOATS)
        private var n = 0
        private val letters = letters()
        private val grid = grid()
        private var li = 0.0

        private fun even(): DoubleArray {
            step += 1
            return p((step * .7548776662) % 1, (step * .5698402910) % 1)
        }

        private fun rand(): Double {
            seed = (seed * 16807) % 2147483647
            return seed / 2147483647.0
        }

        private fun v(vararg values: Double) = values

        private fun tri(a: DoubleArray, b: DoubleArray, c: DoubleArray): DoubleArray {
            var (u, v) = even()
            if (u + v > 1) {
                u = 1 - u
                v = 1 - v
            }
            return DoubleArray(3) { a[it] + u * (b[it] - a[it]) + v * (c[it] - a[it]) }
        }

        private fun flat(x: Double, y: Double) = v((x - 95) / 65, (100 - y) / 65, 0.0)

        private fun put(
            kind: Int,
            place: DoubleArray,
            shape: DoubleArray = NONE,
            lock: DoubleArray = NONE,
            logo: DoubleArray = NONE,
            chrome: DoubleArray = NONE,
            text: DoubleArray = NONE,
        ) {
            if (n >= count) return
            var at = n++ * FLOATS
            data[at++] = kind.toFloat()
            for (part in arrayOf(place, shape, lock, logo, chrome, text)) for (value in part) data[at++] = value.toFloat()
            repeat(4) { data[at++] = rand().toFloat() }
        }

        private inline fun many(share: Double, make: (Double) -> Unit) {
            val k = (all * share).roundToInt()
            for (i in 0 until k) make(i.toDouble() / k)
        }

        /** A round bar bent into a U: s along it, q around it. */
        private fun shackle(): DoubleArray {
            val (s, q) = even()
            val a = q * PI * 2
            val leg = .42
            val r = .43
            val bar = .105
            val total = 2 * leg + PI * r
            val d = s * total
            val x: Double
            val y: Double
            val nx: Double
            val ny: Double
            if (d < leg) {
                x = -r
                y = d
                nx = -1.0
                ny = 0.0
            } else if (d < leg + PI * r) {
                val t = PI - (d - leg) / r
                nx = cos(t)
                ny = sin(t)
                x = r * nx
                y = leg + r * ny
            } else {
                x = r
                y = total - d
                nx = 1.0
                ny = 0.0
            }
            val c = cos(a)
            val z = sin(a)
            val fx = nx * c
            val fy = ny * c
            val l = if (z < -.25) 0.0 else
                min(1.0, .16 + .75 * max(0.0, z * .55 - fx * .5 + fy * .55).pow(1.4) + .35 * max(0.0, fx).pow(3.0))
            return v(x + bar * fx, y + bar * fy, bar * z, l)
        }

        private fun edge(points: Array<DoubleArray>, z: Double): DoubleArray {
            var sum = 0.0
            val lengths = DoubleArray(points.size) { i ->
                val q = points[(i + 1) % points.size]
                val d = hypot(q[0] - points[i][0], q[1] - points[i][1])
                sum += d
                d
            }
            var t = even()[0] * sum
            var i = 0
            while (t > lengths[i] && i < points.size - 1) t -= lengths[i++]
            val a = points[i]
            val b = points[(i + 1) % points.size]
            val f = t / lengths[i]
            return v(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, z)
        }

        private fun box(x: Double, y: Double, w: Double, h: Double, c: Double): Array<DoubleArray> {
            val corners = arrayOf(v(1.0, 1.0, 0.0), v(-1.0, 1.0, 1.0), v(-1.0, -1.0, 2.0), v(1.0, -1.0, 3.0))
            return Array(24) {
                val (sx, sy, a0) = corners[it / 6]
                val a = (a0 + (it % 6) / 5.0) * 1.5708
                p(x + sx * (w - c) + c * cos(a), y + sy * (h - c) + c * sin(a))
            }
        }

        private fun round(x: Double, y: Double, d: Double): DoubleArray {
            val (u, w) = even()
            val a = w * 6.2832
            return v(x + d * sqrt(u) * cos(a), y + d * sqrt(u) * sin(a), .12)
        }

        private fun area(x0: Double, y0: Double, x1: Double, y1: Double, z: Double): DoubleArray {
            val x = x0 + (x1 - x0) * rand()
            val y = y0 + (y1 - y0) * rand()
            return v(x, y, z)
        }

        /** The four places films come from: a folder, a server, Telegram, an addon. */
        private fun thing(id: Int, j: Int): DoubleArray {
            val k = rand()
            if (id == 0) {
                return if (k < .62) edge(FOLDER, 0.0) + 1.0
                else if (k < .8) tri(v(-.2, .2, .1), v(.34, -.12, .1), v(-.2, -.44, .1)) + 1.0
                else area(-.9, -.67, .9, .43, 0.0) + .22
            }
            if (id == 1) {
                val y = if (rand() < .5) .46 else -.46
                return if (k < .66) edge(box(0.0, y, .95, .37, .12), 0.0) + 1.0
                else if (k < .78) round(-.6, y, .11) + 1.0
                else if (k < .86) edge(box(.32, y, .36, .045, .04), .1) + 1.0
                else area(-.9, y - .32, .9, y + .32, 0.0) + .22
            }
            if (id == 2) {
                if (k < .5) return edge(RING, 0.0) + 1.0
                if (k < .8) {
                    val at = grid[floor(((j * .6180339887) % 1) * grid.size).toInt()]
                    return v(at[0], at[1], .1, 1.0)
                }
                val at = round(0.0, 0.0, .9)
                return v(at[0], at[1], 0.0, .22)
            }
            if (k < .5) return edge(HEX, 0.0) + 1.0
            if (k < .78) {
                val e = arrayOf(HEX[1], HEX[3], HEX[5])[(rand() * 3).toInt()]
                val u = even()[0]
                return v(e[0] * u, .02 + (e[1] - .02) * u, 0.0, 1.0)
            }
            return (if (k < .9) tri(v(0.0, .9, 0.0), v(.8, .5, 0.0), v(-.8, .5, 0.0))
            else tri(v(0.0, 0.0, 0.0), v(.8, .45, 0.0), v(.8, -.45, 0.0))) + .25
        }

        /** The Glide logo. */
        private fun mark(k: Double): DoubleArray =
            if (k < .56) tri(flat(30.0, 40.0), flat(160.0, 100.0), flat(50.0, 100.0)) + 1.0
            else tri(flat(60.0, 108.0), flat(160.0, 104.0), flat(50.0, 160.0)) + .55

        /** A ring with a triangle in it, and the line that shows how far in you are. */
        private fun player(k: Double): DoubleArray {
            if (k < .34) {
                val (s, t) = even()
                val a = s * 6.2832
                val d = .97 + .05 * t
                return v(d * cos(a), d * sin(a), 0.0, 1.0)
            }
            if (k < .62) {
                val at = tri(v(-.3, .46, 0.0), v(.52, 0.0, 0.0), v(-.3, -.46, 0.0))
                return v(at[0], at[1], 0.0, 2.0)
            }
            val (u, w) = even()
            if (k < .68) {
                val d = sqrt(u)
                val a = w * 6.2832
                return v(d * cos(a), d * sin(a), 2.0, 1.0)
            }
            return v(u * 2 - 1, w * 2 - 1, 1.0, 1.0)
        }

        private fun letter(): DoubleArray {
            li = (li + letters.size * .6180339887) % letters.size
            val (x, y) = letters[floor(li).toInt()]
            val across = (x + rand() - 450) / 450
            val up = (75 - y - rand()) / 450
            return v(across, up, 0.0, 1.0)
        }

        /** Puts the free dots that are not in the subtitle first: each kind is drawn on its own. */
        private fun sortFree(first: Int) {
            val dots = (first until n).map { data.copyOfRange(it * FLOATS, (it + 1) * FLOATS) }
            dots.sortedByDescending { it[23] }.forEachIndexed { i, dot -> dot.copyInto(data, (first + i) * FLOATS) }
        }

        fun build(): FloatArray {
            // The land and the water, in five sheets, each twice as deep as the last: near and far are
            // equally full. Laid in rows across the view, so ridges and waves read as lines.
            val sheets = arrayOf(v(3.0, .085, 20.0), v(6.0, .12, 24.0), v(12.0, .155, 30.0), v(24.0, .165, 34.0), v(40.0, .115, 26.0))
            for ((far, share, most) in sheets) {
                val k = (all * share * land).roundToInt()
                val rows = (most * sqrt(land)).roundToInt().toDouble()
                val each = k / rows
                for (i in 0 until k) {
                    val row = floor(i / each)
                    put(0, v(((i % each + rand() * .5) / each + row * .618) % 1 * 2 - 1, (row + .5) / rows, far))
                }
            }
            many(.035) { i ->
                val r = sqrt(i)
                val a = i * all * .035 * 2.39996
                put(1, v(r * cos(a), r * sin(a), r))
            }
            many(.02) {
                val (u, w) = even()
                put(2, v(u * 2 - 1, w, 0.0))
            }
            // The free dots: the logo, the play button, the four places films come from, the subtitle, the shackle.
            val hero = (all * .21).roundToInt()
            val each = (hero * .185).roundToInt()
            for (i in 0 until hero) {
                val k = (i * .6180339887) % 1
                val which = i / each
                val j = i % each
                val own = if (which > 3) v(floor(rand() * 4), 9.0, 0.0, 0.0) else thing(which, j)
                val lock = shackle()
                val logo = mark(k)
                val chrome = player(k)
                val text = if ((i * .7548776662) % 1 < .58) letter() else even().let { v(it[0], it[1], 0.0, 2.0) }
                put(3, v(which.toDouble(), 0.0, 0.0), own, lock, logo, chrome, text)
            }
            sortFree(n - hero)
            many(.05) {
                val (s, q) = even()
                put(4, v(s, q, 0.0))
            }
            many(.03) {
                val (s, q) = even()
                put(5, v(s, q, 0.0))
            }
            while (n < count) {
                val (u, w) = even()
                put(6, v(u * 2 - 1, w, rand()))
            }
            for (i in 0 until EDGE + 2) {
                val at = (count + i) * FLOATS
                data[at] = 7f
                data[at + 1] = if (i > 0) ((i - 1).toDouble() / EDGE).toFloat() else 0f
                data[at + 2] = if (i > 0) 1f else 0f
            }
            return data
        }
    }
}
