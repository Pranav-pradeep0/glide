package com.glide.app.tips

/**
 * "Support Glide" tips: everything that decides what happens to a payment, with no Android or Play
 * types, so TipsTest runs every case with a fake shop. PlayTips.kt holds the real one.
 *
 * The rules it keeps (docs/after-addons.md section 3):
 *  - Nothing is thanked for or consumed before Play says the payment is complete.
 *  - A paid tip is consumed until Play confirms it: Play refunds one left unconsumed for 3 days.
 *    [start] looks for those on every app start and return, so a payment that completed while the
 *    app was closed is picked up too.
 *  - One payment is thanked for once, however often Play reports it.
 *  - What a payment did comes only from Play's own list, never from what the buy screen returned.
 *
 * Main thread only, the shop's answers included. Purchase tokens never reach a log or JS.
 */
class Tips(
    private val shop: TipShop,
    private val memory: TipMemory,
    /** Runs something later on the same thread. */
    private val later: (ms: Long, run: () -> Unit) -> Unit,
    private val changed: (TipState) -> Unit,
) {
    private var products = emptyList<TipProduct>()
    private var loading = false
    private var loadFailed = false
    private var buying: String? = null
    private var outcome: TipOutcome? = null
    private var pending = emptySet<String>()

    /** Counts buy screens, so a timer for an earlier one can't end a later one. */
    private var flow = 0
    private var sweeping = false
    private var sweepAgain = false
    /** Paid, and not yet confirmed as consumed. */
    private val owed = HashSet<String>()
    private val consuming = HashSet<String>()
    private var retries = 0
    private var retryPlanned = false
    /** Counts starts, so a long wait planned before one doesn't hold up the tries after it. */
    private var started = 0
    private val waiting = ArrayList<(TipAnswer) -> Unit>()
    private var told: TipState? = null

    init {
        shop.onPurchases = ::purchasesUpdated
    }

    fun state() = TipState(
        offered = memory.offered,
        products = products.map { it.id to it.price },
        loading = loading,
        loadFailed = loadFailed,
        buying = buying,
        outcome = outcome,
        pending = pending,
        thanks = memory.thanksDue,
        supported = memory.supported,
    )

    /** The app started or came back: finish what was paid, and find out whether tips can be offered. */
    fun start() {
        started++
        retries = 0
        retryPlanned = false
        sweep()
        if (products.isEmpty()) load()
    }

    /** The tip page opened, or its Try again: fresh prices (Play's offers must not be kept for long). */
    fun open() {
        // Glide is in front, so a buy screen that never reported is over.
        if (buying == null) outcome = null else returned()
        load()
        sweep()
        tell()
    }

    /** Opens Play's buy screen through [launch]. Ignored while one is open or that tip is still being paid. */
    fun buy(id: String, launch: (TipProduct) -> TipAnswer) {
        if (buying != null || id in pending) return
        val product = products.find { it.id == id } ?: return
        flow++
        buying = id
        outcome = null
        tell()
        val answer = launch(product)
        // OK only means the screen opened: the result comes through purchasesUpdated.
        if (answer == TipAnswer.OK) return
        // Play reports most refusals to purchasesUpdated as well, a moment later. Until then this
        // flow stays the open one, or that report would end the next.
        val mine = flow
        later(REFUSED_MS) { if (flow == mine && buying != null) endFlow(answer) }
    }

    /**
     * Glide's own screen is in front again. Play normally reports the result around now; if it never
     * does (its process died), the page must not stay on "buying".
     */
    fun returned() {
        if (buying == null) return
        val mine = flow
        sweep()
        later(RESULT_GRACE_MS) {
            if (flow == mine && buying != null) {
                buying = null
                sweep()
                tell()
            }
        }
    }

    /** The thank-you was seen. */
    fun thanked() {
        memory.thanksDue = false
        tell()
    }

    // --- Buying ---

    /** Play's own report: the end of a buy screen, or a pending payment completing meanwhile. */
    private fun purchasesUpdated(answer: TipAnswer, purchases: List<TipPurchase>) {
        take(purchases)
        val mine = buying
        if (mine != null) {
            if (answer != TipAnswer.OK) {
                endFlow(answer)
            } else if (purchases.isEmpty() || purchases.any { mine in it.products }) {
                buying = null
            }
        }
        sweep()
        tell()
    }

    private fun endFlow(answer: TipAnswer) {
        buying = null
        outcome = when (answer) {
            TipAnswer.CANCELLED -> TipOutcome.CANCELLED
            TipAnswer.NETWORK -> TipOutcome.OFFLINE
            TipAnswer.DECLINED -> TipOutcome.DECLINED
            TipAnswer.ALREADY_OWNED -> TipOutcome.UNFINISHED
            else -> TipOutcome.FAILED
        }
        // The price or offer may be out of date.
        if (answer == TipAnswer.ITEM_UNAVAILABLE || answer == TipAnswer.BROKEN) load()
        // An error is not proof that nothing was paid: ask Play.
        sweep()
        tell()
    }

    // --- Finishing paid tips ---

    /** Reads what Play says this person owns and finishes it. One at a time; a call during one runs after it. */
    private fun sweep() {
        if (sweeping) {
            sweepAgain = true
            return
        }
        sweeping = true
        connected { connection ->
            if (connection != TipAnswer.OK) {
                endSweep(connection)
            } else {
                ask<Pair<TipAnswer, List<TipPurchase>>>(TipAnswer.RETRY to emptyList(), { done -> shop.owned { a, list -> done(a to list) } }) { (answer, list) ->
                    if (answer == TipAnswer.OK) {
                        val tips = list.filter(::isTip)
                        // Drops what is no longer pending; take() adds the new.
                        pending = pending intersect tips.filter { it.state == TipPurchase.State.PENDING }.flatMap { it.products }.toSet()
                        owed.retainAll(tips.mapTo(HashSet()) { it.token })
                        take(tips)
                    }
                    endSweep(answer)
                }
            }
        }
    }

    private fun endSweep(answer: TipAnswer) {
        sweeping = false
        when {
            answer == TipAnswer.OK -> if (owed.isEmpty() && !retryPlanned) retries = 0
            // No billing here and nothing known to finish: the next start asks again.
            owed.isNotEmpty() || !lasting(answer) -> planRetry()
        }
        if (sweepAgain) {
            sweepAgain = false
            sweep()
        }
        tell()
    }

    private fun isTip(purchase: TipPurchase) = purchase.products.any { it in IDS }

    private fun take(purchases: List<TipPurchase>) {
        for (purchase in purchases.filter(::isTip)) {
            when (purchase.state) {
                TipPurchase.State.PENDING -> {
                    if (!pending.containsAll(purchase.products)) outcome = null
                    pending = pending + purchase.products
                }
                TipPurchase.State.PAID -> {
                    pending = pending - purchase.products.toSet()
                    // Saved before consuming: afterwards Play no longer lists it.
                    if (memory.count(purchase.token)) outcome = null
                    consume(purchase.token)
                }
                TipPurchase.State.OTHER -> Unit
            }
        }
    }

    private fun consume(token: String) {
        owed += token
        if (!consuming.add(token)) return
        ask(TipAnswer.RETRY, { done -> shop.consume(token, done) }) { answer ->
            consuming -= token
            when (answer) {
                TipAnswer.OK -> owed -= token
                // Consumed already (an answer that got lost) or refunded, or Play's list is out of
                // date: look once more, and if the tip is still there it is consumed again.
                TipAnswer.NOT_OWNED -> {
                    owed -= token
                    planRetry()
                }
                else -> {
                    // Again: a list read before this payment was made may have dropped it.
                    owed += token
                    planRetry()
                }
            }
            tell()
        }
    }

    /**
     * Sweeps again later, waiting longer each time. For as long as the app lives while a paid tip is
     * not consumed; otherwise (Play did not answer) a few times, then at the next start.
     */
    private fun planRetry() {
        if (retryPlanned || (owed.isEmpty() && retries >= RETRY_MS.size)) return
        retryPlanned = true
        val mine = started
        later(RETRY_MS[retries.coerceAtMost(RETRY_MS.lastIndex)]) {
            if (started == mine) {
                retryPlanned = false
                sweep()
            }
        }
        retries++
    }

    // --- Prices ---

    private fun load() {
        if (loading) return
        loading = true
        loadFailed = false
        tell()
        loadTry(0)
    }

    private fun loadTry(n: Int) {
        connected { connection ->
            if (connection != TipAnswer.OK) {
                loaded(connection, emptyList(), n)
            } else {
                ask<Pair<TipAnswer, List<TipProduct>>>(TipAnswer.RETRY to emptyList(), { done -> shop.products(IDS) { a, list -> done(a to list) } }) { (answer, list) ->
                    loaded(answer, list, n)
                }
            }
        }
    }

    private fun loaded(answer: TipAnswer, list: List<TipProduct>, n: Int) {
        val lasting = lasting(answer)
        if (answer != TipAnswer.OK && !lasting && n < LOAD_TRIES - 1) {
            later(LOAD_RETRY_MS shl n) { loadTry(n + 1) }
            return
        }
        loading = false
        when {
            answer == TipAnswer.OK && list.isNotEmpty() -> {
                products = list.sortedBy { IDS.indexOf(it.id) }
                memory.offered = true
            }
            // Play can't sell tips here (no Play Store, blocked, no such products): the row is hidden.
            answer == TipAnswer.OK || lasting -> {
                products = emptyList()
                loadFailed = true
                memory.offered = false
            }
            else -> loadFailed = true
        }
        tell()
    }

    // --- Asking Play ---

    /** Asking again soon gives the same answer. */
    private fun lasting(answer: TipAnswer) =
        answer == TipAnswer.UNAVAILABLE || answer == TipAnswer.BROKEN || answer == TipAnswer.ITEM_UNAVAILABLE

    private fun connected(done: (TipAnswer) -> Unit) {
        waiting += done
        if (waiting.size > 1) return
        ask(TipAnswer.RETRY, shop::connect) { answer ->
            val all = waiting.toList()
            waiting.clear()
            all.forEach { it(answer) }
        }
    }

    /** One answer per question: a second one is dropped, and [none] stands in for one that never comes. */
    private fun <T> ask(none: T, question: ((T) -> Unit) -> Unit, done: (T) -> Unit) {
        var answered = false
        val answer = { value: T ->
            if (!answered) {
                answered = true
                done(value)
            }
        }
        later(ANSWER_MS) { answer(none) }
        question(answer)
    }

    private fun tell() {
        val now = state()
        if (now == told) return
        told = now
        changed(now)
    }

    companion object {
        /** The products in Play Console, smallest first. Prices are only ever Play's. */
        val IDS = listOf("tip_small", "tip_medium", "tip_large")

        const val ANSWER_MS = 30_000L
        const val RESULT_GRACE_MS = 10_000L
        const val REFUSED_MS = 500L
        const val LOAD_TRIES = 3
        const val LOAD_RETRY_MS = 1_000L
        val RETRY_MS = longArrayOf(2_000, 10_000, 60_000, 300_000, 900_000)
    }
}

/** What the page and the Settings row show. */
data class TipState(
    val offered: Boolean,
    /** Id and Play's formatted price. */
    val products: List<Pair<String, String>>,
    val loading: Boolean,
    val loadFailed: Boolean,
    val buying: String?,
    val outcome: TipOutcome?,
    val pending: Set<String>,
    val thanks: Boolean,
    val supported: Boolean,
)

/** How the last buy screen ended, when it was not with a payment. */
enum class TipOutcome { CANCELLED, OFFLINE, DECLINED, UNFINISHED, FAILED }

/** Play's answers, by what they mean here. */
enum class TipAnswer {
    OK, CANCELLED, NETWORK, DECLINED, ALREADY_OWNED, NOT_OWNED, ITEM_UNAVAILABLE,
    /** No billing on this device or account for now: no Play Store, an old or blocked one. */
    UNAVAILABLE,
    /** Asking the same again won't help: not set up in Play Console, or not supported. */
    BROKEN,
    /** Play did not answer, or failed for now. */
    RETRY,
}

/** A tip on offer. The price shown and the offer bought are one object, so they can't differ. */
open class TipProduct(val id: String, val price: String)

/** A payment as Play lists it. Not a data class: its text form would hold the token. */
class TipPurchase(val token: String, val products: List<String>, val state: State) {
    enum class State { PENDING, PAID, OTHER }
}

/** Google Play, or the tests' stand-in. Answers may come late, twice or never. */
interface TipShop {
    /** Payments Play reports by itself. */
    var onPurchases: (TipAnswer, List<TipPurchase>) -> Unit
    fun connect(done: (TipAnswer) -> Unit)
    fun products(ids: List<String>, done: (TipAnswer, List<TipProduct>) -> Unit)
    /** Everything bought and not consumed, pending payments included. */
    fun owned(done: (TipAnswer, List<TipPurchase>) -> Unit)
    fun consume(token: String, done: (TipAnswer) -> Unit)
}

/** What survives a restart. */
interface TipMemory {
    /** Play could sell tips here last time, so Settings shows the row at once. */
    var offered: Boolean
    var thanksDue: Boolean
    val supported: Boolean
    /** Remembers a paid tip and that a thank-you is due, in one write. False if it was known. */
    fun count(token: String): Boolean
}
