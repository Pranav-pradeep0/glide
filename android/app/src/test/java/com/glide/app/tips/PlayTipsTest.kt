package com.glide.app.tips

import android.app.Activity
import android.content.Context
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ProcessLifecycleOwner
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClient.OnPurchasesUpdatedSubResponseCode
import com.android.billingclient.api.Purchase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.time.Duration

/** The Play side that can be checked without Play: its codes, its purchase data, what is saved. */
@RunWith(RobolectricTestRunner::class)
class PlayTipsTest {
    private val context: Context = RuntimeEnvironment.getApplication()

    @Test fun `Play's codes`() {
        val none = OnPurchasesUpdatedSubResponseCode.NO_APPLICABLE_SUB_RESPONSE_CODE
        mapOf(
            BillingResponseCode.OK to TipAnswer.OK,
            BillingResponseCode.USER_CANCELED to TipAnswer.CANCELLED,
            BillingResponseCode.SERVICE_UNAVAILABLE to TipAnswer.RETRY,
            BillingResponseCode.BILLING_UNAVAILABLE to TipAnswer.UNAVAILABLE,
            BillingResponseCode.ITEM_UNAVAILABLE to TipAnswer.ITEM_UNAVAILABLE,
            BillingResponseCode.DEVELOPER_ERROR to TipAnswer.BROKEN,
            BillingResponseCode.ERROR to TipAnswer.RETRY,
            BillingResponseCode.ITEM_ALREADY_OWNED to TipAnswer.ALREADY_OWNED,
            BillingResponseCode.ITEM_NOT_OWNED to TipAnswer.NOT_OWNED,
            BillingResponseCode.SERVICE_DISCONNECTED to TipAnswer.RETRY,
            BillingResponseCode.FEATURE_NOT_SUPPORTED to TipAnswer.BROKEN,
            BillingResponseCode.NETWORK_ERROR to TipAnswer.NETWORK,
            999 to TipAnswer.RETRY,
        ).forEach { (code, answer) -> assertEquals("$code", answer, PlayShop.answer(code, none)) }
        val declined = OnPurchasesUpdatedSubResponseCode.PAYMENT_DECLINED_DUE_TO_INSUFFICIENT_FUNDS
        assertEquals(TipAnswer.DECLINED, PlayShop.answer(BillingResponseCode.ERROR, declined))
        assertEquals(TipAnswer.OK, PlayShop.answer(BillingResponseCode.OK, declined))
    }

    /** Play's own JSON, read by the library: purchaseState 4 is pending, anything else but that is paid. */
    @Test fun `Play's purchases`() {
        fun read(state: Int) = PlayShop.purchase(
            Purchase("""{"productIds":["tip_small"],"purchaseToken":"T","purchaseState":$state,"acknowledged":false}""", ""),
        )
        assertEquals(TipPurchase.State.PAID, read(0).state)
        assertEquals(TipPurchase.State.PENDING, read(4).state)
        assertEquals(listOf("tip_small"), read(0).products)
        assertEquals("T", read(0).token)
    }

    @Test fun `no network - Play's screen is not opened`() {
        val shop = PlayShop(context, Handler(Looper.getMainLooper()))
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        val tip = TipProduct("tip_small", "₹49.00")
        // Online it gets as far as refusing this stand-in product.
        assertEquals(TipAnswer.BROKEN, shop.launch(activity, tip))
        shadowOf(context.getSystemService(ConnectivityManager::class.java)).setActiveNetworkInfo(null)
        assertEquals(TipAnswer.NETWORK, shop.launch(activity, tip))
    }

    /** The real library on a device without a Play Store, with the page opened and a tip pressed. */
    @Test fun `no Play Store - nothing is offered, nothing breaks`() {
        val main = Handler(Looper.getMainLooper())
        val shop = PlayShop(context, main)
        val answers = ArrayList<TipAnswer>()
        shop.connect { answers += it }
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(1))
        assertEquals(listOf(TipAnswer.UNAVAILABLE), answers)
        // Asked without a connection, as after Play's own process died.
        shop.products(Tips.IDS) { answer, list -> answers += answer; assertTrue(list.isEmpty()) }
        shop.owned { answer, list -> answers += answer; assertTrue(list.isEmpty()) }
        shop.consume("T") { answers += it }

        val tips = Tips(shop, PrefsTipMemory(context), { ms, run -> main.postDelayed(run, ms) }) {}
        tips.start()
        tips.open()
        tips.buy("tip_small") { throw AssertionError("nothing to buy") }
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofHours(1))
        assertFalse(tips.state().offered)
        assertFalse(tips.state().loading)
        assertFalse(TipAnswer.OK in answers)
    }

    @Test fun `starting the app does nothing about tips until later`() {
        PlayTips.init(RuntimeEnvironment.getApplication())
        (ProcessLifecycleOwner.get().lifecycle as LifecycleRegistry).handleLifecycleEvent(Lifecycle.Event.ON_START)
        // React Native reports the first screen as a return too.
        PlayTips.returned()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(PlayTips.FIRST_START_MS - 1))
        assertFalse(PlayTips.used)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMinutes(5))
        assertTrue(PlayTips.used)
        assertFalse(PlayTips.state().offered)
    }

    @Test fun `a payment is remembered across restarts, without its token`() {
        val memory = PrefsTipMemory(context)
        assertFalse(memory.thanksDue || memory.supported || memory.offered)
        assertTrue(memory.count("TOKEN-1"))
        memory.thanksDue = false
        val again = PrefsTipMemory(context)
        assertFalse(again.count("TOKEN-1"))
        assertFalse(again.thanksDue)
        assertTrue(again.supported)
        assertTrue(again.count("TOKEN-2"))
        assertTrue(again.thanksDue)
        val saved = context.getSharedPreferences("glide_tips", Context.MODE_PRIVATE).all.toString()
        assertFalse(saved.contains("TOKEN"))
        repeat(50) { memory.count("MORE-$it") }
        assertFalse(memory.count("MORE-49"))
        assertTrue(context.getSharedPreferences("glide_tips", Context.MODE_PRIVATE).getString("counted", "")!!.length < 20 * 65)
    }
}
