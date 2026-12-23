package com.glide.app.tips

import com.glide.app.tips.TipPurchase.State.OTHER
import com.glide.app.tips.TipPurchase.State.PAID
import com.glide.app.tips.TipPurchase.State.PENDING
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every way a tip can go, against a stand-in for Google Play and a clock moved by hand. */
class TipsTest {
    private val clock = Clock()
    private val play = FakePlay()
    private val catalogue = play.catalogue
    private val memory = FakeMemory()
    private val states = ArrayList<TipState>()
    private var tips = newProcess()

    /** The app killed and opened again: only [memory] and what Play knows survive. */
    private fun newProcess(): Tips {
        clock.drop()
        return Tips(play, memory, clock::later) { states += it }
    }

    private fun ready() {
        tips.start()
        tips.open()
        assertEquals(3, tips.state().products.size)
        play.consumed.clear()
    }

    private fun buy(id: String = "tip_medium", launch: TipAnswer = TipAnswer.OK) = tips.buy(id) {
        play.launched += it
        launch
    }

    // --- Prices ---

    @Test fun `shows Play's own prices, smallest tip first`() {
        play.catalogue = listOf(TipProduct("tip_large", "₹399.00"), TipProduct("tip_small", "₹49.00"))
        tips.start()
        assertEquals(listOf("tip_small" to "₹49.00", "tip_large" to "₹399.00"), tips.state().products)
        assertTrue(tips.state().offered)
        assertFalse(tips.state().loading)
    }

    @Test fun `the exact product whose price was shown is the one bought`() {
        ready()
        buy("tip_large")
        assertTrue(play.launched.single() === play.catalogue[2])
    }

    @Test fun `no Play Store - nothing is offered and nothing crashes`() {
        memory.offered = true
        play.connect = TipAnswer.UNAVAILABLE
        tips.start()
        clock.run(3_600_000)
        assertFalse(tips.state().offered)
        assertFalse(tips.state().loading)
        assertTrue(tips.state().loadFailed)
        assertTrue("no pointless retries", play.connects <= 2)
        buy()
        assertTrue(play.launched.isEmpty())
    }

    @Test fun `the row never shows until Play has returned a product`() {
        for (answer in TipAnswer.entries) {
            play.catalogue = if (answer == TipAnswer.OK) emptyList() else catalogue
            // Refused at the connection, then at the question.
            for (atConnect in listOf(true, false)) {
                play.connect = if (atConnect) answer else TipAnswer.OK
                play.productsAnswer = answer
                tips = newProcess()
                tips.start()
                tips.open()
                clock.run(3_600_000)
                tips.start()
                clock.run(3_600_000)
                assertFalse("$answer", tips.state().offered)
                assertFalse("$answer", tips.state().loading)
            }
        }
        assertTrue(states.none { it.offered })
        // The products go live: it appears by itself at the next start or return.
        play.connect = TipAnswer.OK
        play.productsAnswer = TipAnswer.OK
        play.catalogue = catalogue.take(1)
        tips.start()
        assertTrue(tips.state().offered)
    }

    @Test fun `products not set up in Play - nothing is offered`() {
        memory.offered = true
        play.catalogue = emptyList()
        tips.start()
        assertFalse(tips.state().offered)
    }

    @Test fun `no network - retried, then failed, and the row stays`() {
        memory.offered = true
        play.productsAnswer = TipAnswer.NETWORK
        tips.open()
        assertTrue(tips.state().loading)
        clock.run(10_000)
        assertEquals(3, play.productQueries)
        assertTrue(tips.state().loadFailed)
        assertTrue(tips.state().offered)
        // Try again, with the network back.
        play.productsAnswer = TipAnswer.OK
        tips.open()
        assertEquals(3, tips.state().products.size)
        assertFalse(tips.state().loadFailed)
    }

    @Test fun `prices already shown survive a failed refresh`() {
        ready()
        play.productsAnswer = TipAnswer.NETWORK
        tips.open()
        clock.run(10_000)
        assertEquals(3, tips.state().products.size)
    }

    @Test fun `service disconnected - connected again and carried on`() {
        play.connect = TipAnswer.RETRY
        tips.open()
        assertTrue(tips.state().products.isEmpty())
        play.connect = TipAnswer.OK
        clock.run(1_000)
        assertEquals(3, tips.state().products.size)
    }

    @Test fun `Play never answers - loading ends by itself`() {
        play.silent = true
        tips.open()
        clock.run(200_000)
        assertFalse(tips.state().loading)
        assertTrue(tips.state().loadFailed)
    }

    // --- A tip that works ---

    @Test fun `paid - thanked once and consumed once`() {
        ready()
        buy()
        assertEquals("tip_medium", tips.state().buying)
        assertFalse(tips.state().thanks)
        play.pays("A", "tip_medium")
        assertNull(tips.state().buying)
        assertNull(tips.state().outcome)
        assertTrue(tips.state().thanks)
        assertTrue(tips.state().supported)
        assertEquals(listOf("A"), play.consumed)
        tips.thanked()
        assertFalse(tips.state().thanks)
        clock.run(3_600_000)
        tips.start()
        assertFalse(tips.state().thanks)
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `the same tip can be bought again`() {
        ready()
        buy(); play.pays("A", "tip_medium"); tips.thanked()
        buy(); play.pays("B", "tip_medium")
        assertTrue(tips.state().thanks)
        assertEquals(listOf("A", "B"), play.consumed)
    }

    @Test fun `the payment is saved before it is consumed`() {
        ready()
        buy()
        play.onConsume = { assertTrue(memory.thanksDue && "A" in memory.counted) }
        play.pays("A", "tip_medium")
        assertEquals(1, play.consumed.size)
    }

    @Test fun `double tap opens one buy screen`() {
        ready()
        buy(); buy(); buy("tip_small")
        assertEquals(1, play.launched.size)
    }

    @Test fun `the same purchase delivered twice - one thank-you`() {
        ready()
        play.hold = true
        buy()
        play.pays("A", "tip_medium")
        play.onPurchases(TipAnswer.OK, listOf(TipPurchase("A", listOf("tip_medium"), PAID)))
        assertEquals("one consume at a time", 1, play.consumeCalls)
        tips.thanked()
        play.release()
        play.onPurchases(TipAnswer.OK, listOf(TipPurchase("A", listOf("tip_medium"), PAID)))
        assertFalse(tips.state().thanks)
        assertEquals(1, memory.counted.size)
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `Play answering a question twice does nothing twice`() {
        play.twice = true
        ready()
        buy()
        play.pays("A", "tip_medium")
        assertEquals(1, play.consumeCalls)
        assertEquals(1, memory.counted.size)
    }

    // --- Pending ---

    @Test fun `pending - not thanked, not consumed, not sold again`() {
        ready()
        buy()
        play.pends("A", "tip_medium")
        assertNull(tips.state().buying)
        assertEquals(setOf("tip_medium"), tips.state().pending)
        assertFalse(tips.state().thanks || tips.state().supported)
        clock.run(3_600_000)
        tips.start()
        assertEquals(0, play.consumeCalls)
        assertEquals(setOf("tip_medium"), tips.state().pending)
        buy()
        assertEquals(1, play.launched.size)
        // Another size is still fine.
        buy("tip_small")
        assertEquals(2, play.launched.size)
    }

    @Test fun `pending completes while the app is open`() {
        ready()
        buy(); play.pends("A", "tip_medium")
        play.pays("A", "tip_medium")
        assertTrue(tips.state().thanks)
        assertTrue(tips.state().pending.isEmpty())
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `pending completes while the app is closed`() {
        ready()
        buy(); play.pends("A", "tip_medium")
        tips = newProcess()
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), PAID)
        tips.start()
        assertTrue(tips.state().thanks)
        assertTrue(tips.state().pending.isEmpty())
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `pending that is never paid goes away without a thank-you`() {
        ready()
        buy(); play.pends("A", "tip_medium")
        play.bought.clear()
        tips.open()
        assertTrue(tips.state().pending.isEmpty())
        assertFalse(tips.state().thanks)
        buy()
        assertEquals(2, play.launched.size)
    }

    @Test fun `an unknown purchase state is left alone`() {
        ready()
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), OTHER)
        tips.start()
        assertEquals(0, play.consumeCalls)
        assertFalse(tips.state().thanks)
        assertTrue(tips.state().pending.isEmpty())
    }

    // --- Not paid ---

    @Test fun `each way it can fail, and buying again works after each`() {
        val expected = mapOf(
            TipAnswer.CANCELLED to TipOutcome.CANCELLED,
            TipAnswer.NETWORK to TipOutcome.OFFLINE,
            TipAnswer.DECLINED to TipOutcome.DECLINED,
            TipAnswer.ALREADY_OWNED to TipOutcome.UNFINISHED,
            TipAnswer.ITEM_UNAVAILABLE to TipOutcome.FAILED,
            TipAnswer.UNAVAILABLE to TipOutcome.FAILED,
            TipAnswer.BROKEN to TipOutcome.FAILED,
            TipAnswer.RETRY to TipOutcome.FAILED,
            TipAnswer.NOT_OWNED to TipOutcome.FAILED,
        )
        assertEquals(TipAnswer.entries.toSet() - TipAnswer.OK, expected.keys)
        ready()
        for ((answer, outcome) in expected) {
            // Reported after the buy screen.
            buy()
            assertNull(tips.state().outcome)
            play.onPurchases(answer, emptyList())
            assertNull("$answer", tips.state().buying)
            assertEquals("$answer", outcome, tips.state().outcome)
            // Refused before it opened.
            buy(launch = answer)
            clock.run(Tips.REFUSED_MS)
            assertNull("$answer", tips.state().buying)
            assertEquals("$answer", outcome, tips.state().outcome)
            assertTrue("the row stays", tips.state().offered)
        }
        assertFalse(tips.state().thanks || tips.state().supported)
        assertEquals(0, play.consumeCalls)
    }

    @Test fun `item unavailable - the prices are read again`() {
        ready()
        val before = play.productQueries
        buy(launch = TipAnswer.ITEM_UNAVAILABLE)
        clock.run(Tips.REFUSED_MS)
        assertEquals(before + 1, play.productQueries)
    }

    @Test fun `a refusal reported twice does not end the next buy screen`() {
        ready()
        buy(launch = TipAnswer.RETRY)
        buy() // The second half of a double tap: nothing opens.
        assertEquals(1, play.launched.size)
        play.onPurchases(TipAnswer.RETRY, emptyList())
        assertEquals(TipOutcome.FAILED, tips.state().outcome)
        buy()
        clock.run(Tips.REFUSED_MS)
        assertEquals("tip_medium", tips.state().buying)
        assertNull(tips.state().outcome)
    }

    @Test fun `a buy screen that never reports ends when the page is opened again`() {
        ready()
        buy()
        tips.open()
        clock.run(Tips.RESULT_GRACE_MS)
        assertNull(tips.state().buying)
    }

    @Test fun `an error that comes with a payment is still a payment`() {
        ready()
        buy()
        // Play took the money, but the result got lost on the way.
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), PAID)
        play.onPurchases(TipAnswer.RETRY, emptyList())
        assertTrue(tips.state().thanks)
        assertNull(tips.state().outcome)
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `already owned - the unfinished tip is finished`() {
        ready()
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), PAID)
        buy(launch = TipAnswer.ALREADY_OWNED)
        clock.run(Tips.REFUSED_MS)
        assertTrue(tips.state().thanks)
        assertEquals(listOf("A"), play.consumed)
        assertEquals("never opened again by itself", 1, play.launched.size)
    }

    @Test fun `already owned because it is pending - shown as pending`() {
        ready()
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), PENDING)
        buy(launch = TipAnswer.ALREADY_OWNED)
        clock.run(Tips.REFUSED_MS)
        assertEquals(setOf("tip_medium"), tips.state().pending)
        assertNull(tips.state().outcome)
        assertEquals(0, play.consumeCalls)
    }

    @Test fun `no result after coming back - buying ends, and a late payment still counts`() {
        ready()
        buy()
        tips.returned()
        clock.run(Tips.RESULT_GRACE_MS - 1)
        assertEquals("tip_medium", tips.state().buying)
        clock.run(1)
        assertNull(tips.state().buying)
        play.pays("A", "tip_medium")
        assertTrue(tips.state().thanks)
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `the timer of one buy screen does not end the next`() {
        ready()
        buy()
        tips.returned()
        play.onPurchases(TipAnswer.CANCELLED, emptyList())
        buy("tip_small")
        clock.run(Tips.RESULT_GRACE_MS)
        assertEquals("tip_small", tips.state().buying)
    }

    @Test fun `another tip completing does not end the open buy screen`() {
        ready()
        buy(); play.pends("A", "tip_medium")
        buy("tip_small")
        play.pays("A", "tip_medium")
        assertEquals("tip_small", tips.state().buying)
        assertTrue(tips.state().thanks)
    }

    // --- Consuming until it succeeds (Play refunds after 3 days) ---

    @Test fun `consume fails - tried again until it works, thanked once`() {
        ready()
        play.consumeAnswer = TipAnswer.NETWORK
        buy(); play.pays("A", "tip_medium")
        assertTrue("thanked at once: it is paid", tips.state().thanks)
        tips.thanked()
        clock.run(3 * 24 * 3_600_000L)
        assertTrue("still trying after days", play.consumeCalls > 200)
        assertTrue(play.consumed.isEmpty())
        val calls = play.consumeCalls
        play.consumeAnswer = TipAnswer.OK
        clock.run(900_000)
        assertEquals(listOf("A"), play.consumed)
        assertEquals(calls + 1, play.consumeCalls)
        assertFalse(tips.state().thanks)
        clock.run(3_600_000)
        assertEquals("then it stops", calls + 1, play.consumeCalls)
        assertEquals(0, clock.waiting)
    }

    @Test fun `every kind of consume error is retried`() {
        for (answer in TipAnswer.entries - TipAnswer.OK - TipAnswer.NOT_OWNED) {
            play.reset()
            memory.counted.clear()
            tips = newProcess()
            play.consumeAnswer = answer
            play.bought["A"] = TipPurchase("A", listOf("tip_small"), PAID)
            tips.start()
            play.consumeAnswer = TipAnswer.OK
            clock.run(60_000)
            assertEquals("$answer", listOf("A"), play.consumed)
        }
    }

    @Test fun `consume never answers - asked again`() {
        ready()
        play.silentConsume = true
        buy(); play.pays("A", "tip_medium")
        play.silentConsume = false
        clock.run(60_000)
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `killed before the consume - finished at the next start, thanked once`() {
        ready()
        play.consumeAnswer = TipAnswer.RETRY
        buy(); play.pays("A", "tip_medium")
        tips.thanked()
        tips = newProcess()
        play.consumeAnswer = TipAnswer.OK
        tips.start()
        assertEquals(listOf("A"), play.consumed)
        assertFalse(tips.state().thanks)
    }

    @Test fun `killed during the buy screen - thanked at the next start`() {
        ready()
        buy()
        tips = newProcess()
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), PAID)
        tips.start()
        assertTrue(tips.state().thanks)
        assertEquals(listOf("A"), play.consumed)
        // Killed again before the thank-you was seen.
        tips = newProcess()
        assertTrue(tips.state().thanks)
    }

    @Test fun `already consumed elsewhere counts as done`() {
        ready()
        play.consumeAnswer = TipAnswer.NOT_OWNED
        play.onConsume = { play.bought.clear() }
        buy(); play.pays("A", "tip_medium")
        clock.run(3_600_000)
        assertEquals(1, play.consumeCalls)
        assertEquals(0, clock.waiting)
    }

    @Test fun `not owned from an out-of-date Play - consumed after all, within limits`() {
        ready()
        play.consumeAnswer = TipAnswer.NOT_OWNED
        buy(); play.pays("A", "tip_medium")
        play.consumeAnswer = TipAnswer.OK
        clock.run(10_000)
        assertEquals(listOf("A"), play.consumed)
        // Never gets better: a few tries, not for ever.
        play.reset()
        play.consumeAnswer = TipAnswer.NOT_OWNED
        play.bought["B"] = TipPurchase("B", listOf("tip_medium"), PAID)
        tips.start()
        clock.run(24 * 3_600_000L)
        assertTrue("${play.consumeCalls}", play.consumeCalls in 2..10)
        assertEquals(0, clock.waiting)
    }

    @Test fun `coming back tries again soon, not after an old long wait`() {
        ready()
        play.consumeAnswer = TipAnswer.NETWORK
        buy(); play.pays("A", "tip_medium")
        clock.run(3_600_000) // Waits are 15 minutes by now.
        tips.start()
        play.consumeAnswer = TipAnswer.OK
        clock.run(Tips.RETRY_MS[0])
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `Play unreachable at start - looked for again, then left until the next start`() {
        play.ownedAnswer = TipAnswer.RETRY
        play.bought["A"] = TipPurchase("A", listOf("tip_medium"), PAID)
        tips.start()
        clock.run(24 * 3_600_000L)
        assertEquals(1 + Tips.RETRY_MS.size, play.ownedQueries)
        play.ownedAnswer = TipAnswer.OK
        tips.start()
        assertEquals(listOf("A"), play.consumed)
    }

    @Test fun `a list read before the payment does not lose it`() {
        ready()
        play.holdOwned = true
        val before = play.ownedQueries
        tips.start() // Asks what is owned: nothing yet.
        assertEquals(before + 1, play.ownedQueries)
        buy()
        play.silentConsume = true
        play.pays("A", "tip_medium")
        play.release() // The old, empty list, while the consume is still open.
        play.silentConsume = false
        clock.run(60_000)
        assertEquals(listOf("A"), play.consumed)
        assertTrue(tips.state().thanks)
    }

    @Test fun `something that is not a tip is never touched`() {
        ready()
        play.bought["X"] = TipPurchase("X", listOf("something_else"), PAID)
        tips.start()
        play.onPurchases(TipAnswer.OK, listOf(TipPurchase("X", listOf("something_else"), PAID)))
        assertEquals(0, play.consumeCalls)
        assertFalse(tips.state().thanks)
    }

    // --- The page ---

    @Test fun `opening the page clears the last message, but not an open buy screen`() {
        ready()
        buy(); play.onPurchases(TipAnswer.CANCELLED, emptyList())
        tips.open()
        assertNull(tips.state().outcome)
        buy()
        tips.open()
        assertEquals("tip_medium", tips.state().buying)
    }

    @Test fun `the page is told of every change, once`() {
        ready()
        buy()
        play.pays("A", "tip_medium")
        assertEquals(tips.state(), states.last())
        assertTrue(states.zipWithNext().all { (a, b) -> a != b })
    }

    @Test fun `a purchase's text form does not hold the token`() {
        assertFalse(TipPurchase("SECRET", listOf("tip_small"), PAID).toString().contains("SECRET"))
    }

    // --- Stand-ins ---

    private class Clock {
        private class Job(val at: Long, val run: () -> Unit)
        private val jobs = ArrayList<Job>()
        private var now = 0L
        val waiting get() = jobs.size

        fun later(ms: Long, run: () -> Unit) {
            jobs += Job(now + ms, run)
        }

        fun drop() = jobs.clear()

        fun run(ms: Long) {
            val end = now + ms
            while (true) {
                val next = jobs.filter { it.at <= end }.minByOrNull { it.at } ?: break
                jobs -= next
                now = next.at
                next.run()
            }
            now = end
        }
    }

    /** Remembers bought tips until they are consumed, as Play does. */
    private class FakePlay : TipShop {
        override var onPurchases: (TipAnswer, List<TipPurchase>) -> Unit = { _, _ -> }

        var connect = TipAnswer.OK
        var productsAnswer = TipAnswer.OK
        var ownedAnswer = TipAnswer.OK
        var consumeAnswer = TipAnswer.OK
        var catalogue = listOf(TipProduct("tip_small", "₹49.00"), TipProduct("tip_medium", "₹149.00"), TipProduct("tip_large", "₹399.00"))
        val bought = LinkedHashMap<String, TipPurchase>()

        var silent = false
        var silentConsume = false
        var twice = false
        /** Answers wait for [release]; what they say was decided when asked. */
        var hold = false
        var holdOwned = false
        private val waiting = ArrayList<() -> Unit>()

        val launched = ArrayList<TipProduct>()
        val consumed = ArrayList<String>()
        var onConsume: () -> Unit = {}
        var connects = 0
        var productQueries = 0
        var ownedQueries = 0
        var consumeCalls = 0

        private fun answer(held: Boolean = hold, run: () -> Unit) {
            if (silent) return
            if (held) {
                waiting += run
                return
            }
            run()
            if (twice) run()
        }

        fun release() {
            hold = false
            holdOwned = false
            while (waiting.isNotEmpty()) waiting.removeAt(0)()
        }

        fun reset() {
            bought.clear(); consumed.clear(); consumeCalls = 0; consumeAnswer = TipAnswer.OK
        }

        fun pays(token: String, id: String) = report(TipPurchase(token, listOf(id), PAID))
        fun pends(token: String, id: String) = report(TipPurchase(token, listOf(id), PENDING))

        private fun report(purchase: TipPurchase) {
            bought[purchase.token] = purchase
            onPurchases(TipAnswer.OK, listOf(purchase))
        }

        override fun connect(done: (TipAnswer) -> Unit) {
            connects++
            val now = connect
            answer { done(now) }
        }

        override fun products(ids: List<String>, done: (TipAnswer, List<TipProduct>) -> Unit) {
            productQueries++
            val now = productsAnswer
            answer { done(now, if (now == TipAnswer.OK) catalogue else emptyList()) }
        }

        override fun owned(done: (TipAnswer, List<TipPurchase>) -> Unit) {
            ownedQueries++
            val now = ownedAnswer
            val list = if (now == TipAnswer.OK) bought.values.toList() else emptyList()
            answer(hold || holdOwned) { done(now, list) }
        }

        override fun consume(token: String, done: (TipAnswer) -> Unit) {
            consumeCalls++
            onConsume()
            check(bought[token]?.state != PENDING) { "consumed a pending payment" }
            if (silentConsume) return
            answer {
                val now = if (consumeAnswer == TipAnswer.OK && token !in bought) TipAnswer.NOT_OWNED else consumeAnswer
                if (now == TipAnswer.OK) {
                    bought.remove(token)
                    consumed += token
                }
                done(now)
            }
        }
    }

    private class FakeMemory : TipMemory {
        override var offered = false
        override var thanksDue = false
        override var supported = false
        val counted = HashSet<String>()

        override fun count(token: String): Boolean {
            if (!counted.add(token)) return false
            thanksDue = true
            supported = true
            return true
        }
    }
}
