package com.glide.app.tips

import android.app.Activity
import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.os.Handler
import android.os.Looper
import androidx.core.content.edit
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.glide.app.Trace
import java.security.MessageDigest

/**
 * Tips through Google Play Billing. The only file that uses the billing library: a build without
 * Play can bring its own PlayTips, or none, and leave the rest as it is.
 *
 * One per process, started with the app and not with the tip page: a payment can complete while the
 * page, or the whole app, is closed. Main thread only.
 */
object PlayTips {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var app: Application
    /** Made when first asked for, never while the app starts. */
    private val shop by lazy { PlayShop(app, main) }
    private val made = lazy { Tips(shop, PrefsTipMemory(app), { ms, run -> main.postDelayed(run, ms) }) { onChange?.invoke(it) } }
    private val tips by made
    internal val used get() = made.isInitialized()

    /** The screen's ear. */
    var onChange: ((TipState) -> Unit)? = null

    fun init(app: Application) {
        this.app = app
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            private var first = true

            override fun onStart(owner: LifecycleOwner) {
                // Not in the way of the first screen.
                main.postDelayed({ tips.start() }, if (first) FIRST_START_MS else 0)
                first = false
            }
        })
    }

    fun state() = tips.state()
    fun open() = tips.open()
    /** Also called as the app starts, when no buy screen can be open: that must not make the billing client. */
    fun returned() {
        if (used) tips.returned()
    }
    fun thanked() = tips.thanked()

    fun buy(id: String, activity: Activity?) = tips.buy(id) { product ->
        if (activity == null || activity.isFinishing) TipAnswer.RETRY else shop.launch(activity, product)
    }

    internal const val FIRST_START_MS = 3_000L
}

/** A tip with the one offer its price was read from. */
private class PlayProduct(
    val details: ProductDetails,
    offer: ProductDetails.OneTimePurchaseOfferDetails,
) : TipProduct(details.productId, offer.formattedPrice) {
    val offerToken: String? = offer.offerToken
}

/** Google Play. Every answer is handed over on the main thread; only answer codes are logged. */
internal class PlayShop(private val context: Context, private val main: Handler) : TipShop {
    override var onPurchases: (TipAnswer, List<TipPurchase>) -> Unit = { _, _ -> }

    /** Connected once: from then on the library reconnects by itself, as part of each call. */
    private var connected = false

    private val client = BillingClient.newBuilder(context)
        .setListener { result, purchases ->
            val answer = answer("result", result)
            val list = purchases.orEmpty().map(::purchase)
            main.post { onPurchases(answer, list) }
        }
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        .enableAutoServiceReconnection()
        .build()

    override fun connect(done: (TipAnswer) -> Unit) {
        if (connected) return done(TipAnswer.OK)
        guarded("connect", { done(TipAnswer.RETRY) }) {
            client.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(result: BillingResult) {
                    val answer = answer("connect", result)
                    main.post {
                        if (answer == TipAnswer.OK) connected = true
                        // "Developer error" here means that an earlier attempt is still running.
                        done(if (result.responseCode == BillingResponseCode.DEVELOPER_ERROR) TipAnswer.RETRY else answer)
                    }
                }

                override fun onBillingServiceDisconnected() = Unit
            })
        }
    }

    override fun products(ids: List<String>, done: (TipAnswer, List<TipProduct>) -> Unit) {
        guarded("products", { done(TipAnswer.RETRY, emptyList()) }) {
            val wanted = ids.map {
                QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(it).setProductType(BillingClient.ProductType.INAPP).build()
            }
            client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(wanted).build()) { result, found ->
                val answer = answer("products", result)
                val list = if (answer == TipAnswer.OK) found.productDetailsList.mapNotNull(::product) else emptyList()
                // Why Play left some out (UnfetchedProduct.StatusCode): 3 is "no such product".
                Trace.log("tips", "products: ${list.size} of ${ids.size}, left out: ${found.unfetchedProductList.map { it.statusCode }}")
                main.post { done(answer, list) }
            }
        }
    }

    override fun owned(done: (TipAnswer, List<TipPurchase>) -> Unit) {
        guarded("owned", { done(TipAnswer.RETRY, emptyList()) }) {
            val params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()
            client.queryPurchasesAsync(params) { result, purchases ->
                val answer = answer("owned", result)
                val list = purchases.map(::purchase)
                main.post { done(answer, list) }
            }
        }
    }

    override fun consume(token: String, done: (TipAnswer) -> Unit) {
        guarded("consume", { done(TipAnswer.RETRY) }) {
            client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build()) { result, _ ->
                val answer = answer("consume", result)
                main.post { done(answer) }
            }
        }
    }

    /** Opens Play's buy screen. The payment itself is reported to [onPurchases]. */
    fun launch(activity: Activity, product: TipProduct): TipAnswer {
        // Without a network Play's screen says "Loading..." for good and reports nothing (seen 2026-12-24).
        if (context.getSystemService(ConnectivityManager::class.java)?.activeNetwork == null) return TipAnswer.NETWORK
        if (product !is PlayProduct) return TipAnswer.BROKEN
        var answer = TipAnswer.BROKEN
        guarded("buy", {}) {
            val item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product.details)
            if (!product.offerToken.isNullOrEmpty()) item.setOfferToken(product.offerToken)
            val params = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(item.build())).build()
            answer = answer("buy", client.launchBillingFlow(activity, params))
        }
        return answer
    }

    /** The library can throw (a bad offer, a dead Play Store); a tip must never take the app down. */
    private inline fun guarded(what: String, failed: () -> Unit, call: () -> Unit) {
        try {
            call()
        } catch (e: Exception) {
            Trace.log("tips", "$what threw ${e.javaClass.simpleName}")
            failed()
        }
    }

    companion object {
        private fun product(details: ProductDetails): TipProduct? {
            // The plain "buy" offer; a rental or a pre-order is never a tip.
            val offers = listOfNotNull(details.oneTimePurchaseOfferDetails) + details.oneTimePurchaseOfferDetailsList.orEmpty()
            val offer = offers.firstOrNull { it.rentalDetails == null && it.preorderDetails == null } ?: return null
            return PlayProduct(details, offer)
        }

        internal fun purchase(purchase: Purchase) = TipPurchase(
            purchase.purchaseToken,
            purchase.productsList.map { it.productId },
            when (purchase.purchaseState) {
                Purchase.PurchaseState.PURCHASED -> TipPurchase.State.PAID
                Purchase.PurchaseState.PENDING -> TipPurchase.State.PENDING
                else -> TipPurchase.State.OTHER
            },
        )

        private fun answer(what: String, result: BillingResult): TipAnswer {
            val sub = result.onPurchasesUpdatedSubResponseCode
            Trace.log("tips", "$what: ${result.responseCode}/$sub")
            return answer(result.responseCode, sub)
        }

        internal fun answer(code: Int, sub: Int): TipAnswer = when (code) {
            BillingResponseCode.OK -> TipAnswer.OK
            BillingResponseCode.USER_CANCELED -> TipAnswer.CANCELLED
            BillingResponseCode.ITEM_ALREADY_OWNED -> TipAnswer.ALREADY_OWNED
            BillingResponseCode.ITEM_NOT_OWNED -> TipAnswer.NOT_OWNED
            BillingResponseCode.ITEM_UNAVAILABLE -> TipAnswer.ITEM_UNAVAILABLE
            BillingResponseCode.BILLING_UNAVAILABLE -> TipAnswer.UNAVAILABLE
            BillingResponseCode.FEATURE_NOT_SUPPORTED, BillingResponseCode.DEVELOPER_ERROR -> TipAnswer.BROKEN
            else -> when {
                sub == BillingClient.OnPurchasesUpdatedSubResponseCode.PAYMENT_DECLINED_DUE_TO_INSUFFICIENT_FUNDS -> TipAnswer.DECLINED
                code == BillingResponseCode.NETWORK_ERROR -> TipAnswer.NETWORK
                else -> TipAnswer.RETRY
            }
        }
    }
}

/** Kept on this device only. A payment is remembered by a hash: the token itself is never written. */
internal class PrefsTipMemory(context: Context) : TipMemory {
    private val prefs = context.getSharedPreferences("glide_tips", Context.MODE_PRIVATE)

    override var offered: Boolean
        get() = prefs.getBoolean("offered", false)
        set(value) = prefs.edit { putBoolean("offered", value) }

    override var thanksDue: Boolean
        get() = prefs.getBoolean("thanksDue", false)
        set(value) = prefs.edit { putBoolean("thanksDue", value) }

    override val supported: Boolean get() = prefs.getBoolean("supported", false)

    override fun count(token: String): Boolean {
        val hash = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
        val known = prefs.getString("counted", null)?.split(',').orEmpty()
        if (hash in known) return false
        // commit, not apply: it must be on disk before the tip is consumed.
        prefs.edit(commit = true) {
            putString("counted", (known + hash).takeLast(KEEP).joinToString(","))
            putBoolean("thanksDue", true)
            putBoolean("supported", true)
        }
        return true
    }

    private companion object {
        /** Only payments Play may still list matter: at most one per product. */
        const val KEEP = 20
    }
}
