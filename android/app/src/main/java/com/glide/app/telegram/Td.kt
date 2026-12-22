package com.glide.app.telegram

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.glide.app.BuildConfig
import com.glide.app.LowMemory
import com.glide.app.Trace
import org.drinkless.tdlib.Client
import org.drinkless.tdlib.TdApi
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** A file's size, or TDLib's estimate while it isn't known. */
val TdApi.File.total get() = if (size > 0) size else expectedSize

/** One TDLib client for the process, started on first use (docs/telegram.md). */
object Td {
    private const val TAG = "GlideTelegram"

    /** Builds without an API ID hide Telegram. */
    val available get() = BuildConfig.TELEGRAM_API_ID != 0 && BuildConfig.TELEGRAM_API_HASH.isNotEmpty()

    class TdException(val code: Int, val text: String) : IOException("$code $text")

    lateinit var app: Context
        private set
    private var client: Client? = null
    private val windows = ConcurrentHashMap<Int, TgWindow>()

    /** Films streamed or prefetched this run; opening one deletes the others' bytes. */
    private val films = ConcurrentHashMap.newKeySet<Int>()

    /** Films being saved for offline ([TgSaves]): never deleted for another film. */
    val saving: MutableSet<Int> = ConcurrentHashMap.newKeySet()

    /** Per file, the last `downloadFile`: offset, prefix already on disk, when (for the first-byte log). */
    private val asked = ConcurrentHashMap<Int, LongArray>()

    /** (chat, message) → film's file id, for this client's run: a seek reopens without asking TDLib. */
    private val opened = ConcurrentHashMap<Pair<Long, Long>, Int>()

    /** The chat list, from updates ([ChatStore]); emptied when TDLib closes. */
    val chats = ChatStore()

    @Volatile
    var auth: TdApi.AuthorizationState? = null
        private set

    /** Sign-in state as it changes, on TDLib's thread. */
    val onAuth = CopyOnWriteArraySet<(TdApi.AuthorizationState) -> Unit>()

    /** The user's chat folders, in Telegram's order; TDLib sends them once signed in. */
    @Volatile
    var folders: Array<TdApi.ChatFolderInfo> = emptyArray()
        private set

    /** Every new message (`updateNewMessage`), on TDLib's thread: the chat list is kept live from these. */
    val onMessage = CopyOnWriteArraySet<(TdApi.Message) -> Unit>()

    /** A listed chat changed, on the main thread: at most every 2 s, and not while a film streams. */
    val onChats = CopyOnWriteArraySet<() -> Unit>()

    /** Every `updateFile`, on TDLib's thread (the debug screen's download speed). */
    @Volatile
    var onFile: ((TdApi.File) -> Unit)? = null

    fun init(context: Context) {
        app = context.applicationContext
    }

    @Synchronized
    private fun client(): Client = client ?: run {
        check(available) { "no Telegram API ID in this build" }
        val at = android.os.SystemClock.elapsedRealtime()
        Client.execute(TdApi.SetLogVerbosityLevel(1))
        Client.create({ onUpdate(it) }, null, null).also {
            client = it
            network = watchNetwork(it)
            val ms = android.os.SystemClock.elapsedRealtime() - at
            Trace.log("tg", "start $ms ms${Trace.slow(ms, 1000)}")
        }
    }

    /** Starts TDLib if needed; the sign-in state follows through [onAuth]. */
    fun start() {
        idle(false)
        client()
    }

    private val handler = Handler(Looper.getMainLooper())
    private val closeIfIdle = Runnable {
        synchronized(this) {
            if (client == null || windows.isNotEmpty() || TgSaves.active().isNotEmpty()) return@Runnable
            Log.i(TAG, "idle: closing TDLib")
            Trace.log("tg", "idle close")
            client!!.send(TdApi.Close()) {}
        }
    }

    /**
     * Low memory only (docs/tv-low-memory.md §5.2): [on] when the Telegram pages are left, TDLib
     * closes 30 s later unless a film is streaming or saving; a Telegram page shown again cancels
     * that, and the next call starts TDLib again.
     */
    fun idle(on: Boolean) {
        handler.removeCallbacks(closeIfIdle)
        if (on && LowMemory.on) handler.postDelayed(closeIfIdle, 30_000)
    }

    private val gate = ChangeGate(2000)

    private val tellChats = Runnable {
        if (gate.fire(android.os.SystemClock.elapsedRealtime(), windows.isNotEmpty())) onChats.forEach { it() }
    }

    private fun scheduleChats() {
        gate.schedule(android.os.SystemClock.elapsedRealtime(), windows.isNotEmpty())?.let { handler.postDelayed(tellChats, it) }
    }

    private fun chatsChanged(changed: Boolean) {
        if (!changed) return
        gate.changed()
        scheduleChats()
    }

    private var network: ConnectivityManager.NetworkCallback? = null

    /**
     * Tells TDLib when the network changes, so it reconnects at once rather than after a timeout.
     * Only on a real change: each `setNetworkType` makes it reconnect.
     */
    private fun watchNetwork(c: Client): ConnectivityManager.NetworkCallback? {
        val cm = app.getSystemService(ConnectivityManager::class.java) ?: return null
        val callback = object : ConnectivityManager.NetworkCallback() {
            private var last: Pair<Network?, Class<*>>? = null

            private fun tell(net: Network?, type: TdApi.NetworkType) {
                val now = Pair<Network?, Class<*>>(net, type.javaClass)
                if (now == last) return
                last = now
                c.send(TdApi.SetNetworkType(type)) {}
            }

            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) =
                tell(network, networkType(networkCapabilities))

            override fun onLost(network: Network) = tell(null, TdApi.NetworkTypeNone())
        }
        return runCatching { cm.registerDefaultNetworkCallback(callback); callback }.getOrNull()
    }

    private fun networkType(c: NetworkCapabilities): TdApi.NetworkType = when {
        c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> TdApi.NetworkTypeWiFi()
        !c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> TdApi.NetworkTypeOther()
        Build.VERSION.SDK_INT >= 28 && !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING) -> TdApi.NetworkTypeMobileRoaming()
        else -> TdApi.NetworkTypeMobile()
    }

    private fun unwatchNetwork() {
        val callback = network ?: return
        network = null
        runCatching { app.getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(callback) }
    }

    /** What the last client told: none of it holds for the next one. */
    private fun forget() {
        chats.clear()
        opened.clear()
    }

    /** Last run's streamed films are cleared once per process, not on every restart after [idle]. */
    private var cleaned = false

    /**
     * [f]'s answer, waiting for it; never call on TDLib's thread. [inOrder] sees the answer on
     * TDLib's thread, in order with updates. Gives up after [timeoutSec] (null: waits as long as it
     * takes, for a whole film's download).
     */
    fun <R : TdApi.Object> send(f: TdApi.Function<R>, timeoutSec: Long? = 30, inOrder: (R) -> Unit = {}): R {
        val latch = CountDownLatch(1)
        var result: TdApi.Object? = null
        if (f is TdApi.DownloadFile) dirs()
        val at = android.os.SystemClock.elapsedRealtime()
        client().send(f) {
            val ms = android.os.SystemClock.elapsedRealtime() - at
            if (it is TdApi.Error) Trace.log("tg", "${f.javaClass.simpleName} error ${it.code}")
            else if (ms > 2000 && f !is TdApi.DownloadFile) Trace.log("tg", "${f.javaClass.simpleName} $ms ms slow")
            // An [inOrder] that throws must not leave the caller waiting forever.
            try {
                @Suppress("UNCHECKED_CAST")
                if (it !is TdApi.Error) inOrder(it as R)
            } finally {
                result = it
                latch.countDown()
            }
        }
        if (timeoutSec == null) latch.await() else if (!latch.await(timeoutSec, TimeUnit.SECONDS)) {
            Trace.log("tg", "${f.javaClass.simpleName} timeout $timeoutSec s")
            throw TdException(-1, "timeout")
        }
        val r = result
        if (r is TdApi.Error) throw TdException(r.code, r.message)
        @Suppress("UNCHECKED_CAST")
        return r as R
    }

    /** [fs] sent together, all answers awaited: one round trip instead of one each. */
    fun <R : TdApi.Object> sendAll(fs: List<TdApi.Function<R>>): List<R> {
        val latch = CountDownLatch(fs.size)
        val results = arrayOfNulls<TdApi.Object>(fs.size)
        fs.forEachIndexed { i, f -> client().send(f) { results[i] = it; latch.countDown() } }
        latch.await()
        results.forEach { if (it is TdApi.Error) throw TdException(it.code, it.message) }
        @Suppress("UNCHECKED_CAST")
        return results.map { it as R }
    }

    /** Fire and forget; errors only logged. */
    fun post(f: TdApi.Function<*>) = client().also { if (f is TdApi.DownloadFile) dirs() }.send(f) { if (it is TdApi.Error) Log.w(TAG, "${f.javaClass.simpleName}: ${it.code} ${it.message}") }

    private fun onUpdate(o: TdApi.Object) {
        when (o) {
            is TdApi.UpdateAuthorizationState -> {
                val s = o.authorizationState
                auth = s
                Log.i(TAG, "auth: ${s.javaClass.simpleName}")
                when (s) {
                    is TdApi.AuthorizationStateWaitTdlibParameters -> {
                        post(parameters())
                        // None of these is used here; each costs disk writes or a dropped connection.
                        for (name in listOf("disable_top_chats", "disable_persistent_network_statistics", "disable_time_adjustment_protection")) {
                            post(TdApi.SetOption(name, TdApi.OptionValueBoolean(true)))
                        }
                    }
                    // Last run's streamed films; thumbnails and chat photos stay. Unfinished
                    // saves restart first, so their bytes are kept.
                    is TdApi.AuthorizationStateReady -> kotlin.concurrent.thread {
                        runCatching { TgSaves.restore() }.onFailure { Log.w(TAG, "restore saves", it) }
                        // Its chats are left out: a paused save isn't downloading, and TDLib would delete its bytes.
                        if (!cleaned) post(optimize(0, FILMS, TgSaves.queue.map { it.chatId }.distinct().toLongArray()))
                        cleaned = true
                    }
                    // Signed out elsewhere: the saves can't go on.
                    is TdApi.AuthorizationStateWaitPhoneNumber -> TgSaves.dropQueue()
                    // This client is finished; the next call starts a new one.
                    is TdApi.AuthorizationStateClosed -> synchronized(this) {
                        unwatchNetwork()
                        forget()
                        client = null
                    }
                    else -> {}
                }
                onAuth.forEach { it(s) }
            }
            is TdApi.UpdateChatFolders -> folders = o.chatFolders
            is TdApi.UpdateNewMessage -> onMessage.forEach { it(o.message) }
            // The chat list: each chat once, then its changes (any message in, deleted or edited
            // last, or a chat pinned moves it).
            is TdApi.UpdateNewChat -> chats.add(entry(o.chat))
            is TdApi.UpdateChatTitle -> chatsChanged(chats.edit(o.chatId) { it.copy(title = o.title) })
            is TdApi.UpdateChatPhoto -> chatsChanged(chats.edit(o.chatId) { it.copy(photo = o.photo?.small?.id ?: 0) })
            is TdApi.UpdateChatLastMessage -> chatsChanged(chats.edit(o.chatId) { it.copy(last = lastOf(o.lastMessage), orders = orders(o.positions)) })
            is TdApi.UpdateChatDraftMessage -> chatsChanged(chats.edit(o.chatId) { it.copy(orders = orders(o.positions)) })
            is TdApi.UpdateChatPosition -> listKey(o.position.list)?.let { chatsChanged(chats.position(o.chatId, it, o.position.order)) }
            is TdApi.UpdateFile -> {
                firstByte(o.file)
                TgSaves.onFile(o.file)
                windows[o.file.id]?.onUpdate(progress(o.file))
                onFile?.invoke(o.file)
            }
        }
    }

    private fun parameters() = TdApi.SetTdlibParameters().apply {
        // The session lives here; data_extraction_rules.xml keeps it off backups and transfers.
        databaseDirectory = app.filesDir.resolve("tdlib").path
        filesDirectory = app.cacheDir.resolve("tdlib").path
        useFileDatabase = true
        useChatInfoDatabase = true
        useMessageDatabase = true
        useSecretChats = false
        apiId = BuildConfig.TELEGRAM_API_ID
        apiHash = BuildConfig.TELEGRAM_API_HASH
        systemLanguageCode = java.util.Locale.getDefault().language
        deviceModel = "${Build.MANUFACTURER} ${Build.MODEL}"
        systemVersion = "Android ${Build.VERSION.RELEASE}"
        applicationVersion = BuildConfig.VERSION_NAME
    }

    /** The film in message [messageId] of [chatId] (a video, or a video sent as a file). */
    fun file(chatId: Long, messageId: Long): TdApi.File =
        when (val c = message(chatId, messageId).content) {
            is TdApi.MessageVideo -> c.video.video
            is TdApi.MessageDocument -> c.document.document
            else -> throw TdException(404, "message $messageId is not a video")
        }

    /** A message, its chat loaded first (TDLib knows no message of a chat it hasn't seen). */
    fun message(chatId: Long, messageId: Long): TdApi.Message {
        send(TdApi.GetChat(chatId))
        return send(TdApi.GetMessage(chatId, messageId))
    }

    /**
     * Drops a file from TDLib's cache. Cancel first: `deleteFile` alone unlinks the partial file
     * while its download keeps writing into the deleted copy, and TDLib still counts those bytes.
     */
    fun delete(fileId: Int) {
        send(TdApi.CancelDownloadFile(fileId, false))
        send(TdApi.DeleteFile(fileId))
    }

    /**
     * [file], made to forget a partial file that's gone from disk (Android clears cacheDir; the
     * app died mid-delete), so its download starts over.
     */
    fun onDisk(chatId: Long, messageId: Long): TdApi.File {
        val f = file(chatId, messageId)
        if (f.local.path.isEmpty() || java.io.File(f.local.path).exists()) return f
        // Its window still says those bytes are there.
        windows.remove(f.id)
        delete(f.id)
        return file(chatId, messageId)
    }

    /**
     * `tg://chatId/messageId` → its download window and size. One window per file, shared. Keeps
     * one film's bytes: every other film streamed or prefetched this run is deleted.
     */
    fun open(chatId: Long, messageId: Long): Pair<TgWindow, Long> {
        // A seek reopens the film: its window has all that's needed.
        opened[chatId to messageId]?.let { id ->
            val w = windows[id]
            if (w != null && (w.path.isEmpty() || java.io.File(w.path).exists())) return w to w.size
        }
        val f = onDisk(chatId, messageId)
        for (id in films) if (id != f.id && id !in saving && films.remove(id)) {
            windows.remove(id)
            runCatching { delete(id) }
        }
        films += f.id
        val size = f.total
        // Seeded before it's registered, so no update can land ahead of the seed.
        val window = windows[f.id] ?: TgWindow(size, tdlib(f.id)).also {
            it.onUpdate(progress(f))
            windows.putIfAbsent(f.id, it)
        }
        opened[chatId to messageId] = f.id
        return windows.getValue(f.id) to size
    }

    /**
     * Fetches the film's first and last [PREFETCH] bytes before Play: Matroska needs both (header,
     * then the Cues at the end) before its first frame, ~3 s each (docs/telegram.md, step (a)).
     * Low priority, and stops once the film is playing: its own reads lead then.
     */
    fun prefetch(chatId: Long, messageId: Long) {
        val f = onDisk(chatId, messageId)
        // Being saved: its download is under way, and a prefetch would only take it over.
        if (f.id in saving) return
        val size = f.total
        films += f.id
        for (offset in listOf(0L, maxOf(0L, size - PREFETCH))) {
            if (windows.containsKey(f.id)) return
            val want = minOf(PREFETCH, size - offset)
            if (send(TdApi.GetFileDownloadedPrefixSize(f.id, offset)).size >= want) continue
            Log.d(TAG, "prefetch ${f.id} @ $offset")
            send(TdApi.DownloadFile(f.id, 1, offset, want, true))
        }
    }

    /**
     * A small file (thumbnail, chat photo), downloaded whole: [done] gets its path ("" on an
     * error) on TDLib's thread. No thread waits meanwhile: a screen of rows asks for many at once.
     */
    fun download(fileId: Int, done: (String) -> Unit) {
        dirs()
        client().send(TdApi.DownloadFile(fileId, 16, 0, 0, true)) { done((it as? TdApi.File)?.local?.path.orEmpty()) }
    }

    /** The player is reading this file (its download leads). */
    fun streaming(fileId: Int) = windows.containsKey(fileId)
    /** Bytes in TDLib's file cache, counted on disk: the fast figure leaves out partly downloaded films. */
    fun cacheSize(): Long = send(TdApi.GetStorageStatistics(0)).size

    /**
     * Stops the films' downloads: each asks for the rest of the file, which TDLib would otherwise
     * fetch whole in the background after the player has gone. What's downloaded stays.
     */
    fun stopStreams() {
        windows.keys.forEach { post(TdApi.CancelDownloadFile(it, false)) }
        windows.clear()
        // Chat changes held back while it streamed.
        scheduleChats()
    }

    /** Empties the file cache; the session and chat lists stay. A file still downloading isn't deleted, so stop those first. */
    fun clearCache() {
        stopStreams()
        films.clear()
        send(optimize(0))
    }

    /**
     * Remakes TDLib's file folder before every `downloadFile` (player, prefetch, saves, pictures):
     * Android empties cacheDir when storage runs low (an hour of a film on a 4 GB TV), and TDLib
     * makes only the last level of `tdlib/temp/`, so every download kept failing, even after
     * reopening the film.
     */
    private fun dirs() = app.cacheDir.resolve("tdlib/temp").mkdirs()

    /** Streamed films: videos, and videos sent as files. Offline saves will live outside TDLib's cache. */
    private val FILMS = arrayOf<TdApi.FileType>(TdApi.FileTypeVideo(), TdApi.FileTypeDocument())

    private fun optimize(size: Long, types: Array<TdApi.FileType>? = null, keepChats: LongArray? = null) =
        TdApi.OptimizeStorage(size, -1, -1, 0, types, null, keepChats?.takeIf { it.isNotEmpty() }, false, 0)

    /**
     * Signs out and wipes the session and cache, then starts a fresh client (waiting for a phone
     * number). Also how sign-in switches from QR to phone: TDLib can't leave the QR state.
     */
    fun logOut() {
        val closed = CountDownLatch(1)
        val listener: (TdApi.AuthorizationState) -> Unit = { if (it is TdApi.AuthorizationStateClosed) closed.countDown() }
        onAuth += listener
        try {
            send(TdApi.LogOut())
            closed.await(30, TimeUnit.SECONDS)
        } finally {
            onAuth -= listener
        }
        windows.clear()
        films.clear()
        forget()
        TgSaves.wipe()
        app.filesDir.resolve("tdlib").deleteRecursively()
        app.cacheDir.resolve("tdlib").deleteRecursively()
        start()
    }

    private fun tdlib(fileId: Int) = object : TgWindow.Tdlib {
        override fun prefixAt(pos: Long) = send(TdApi.GetFileDownloadedPrefixSize(fileId, pos)).size

        override fun download(offset: Long, limit: Long) {
            // Being saved: on to the end, so the save goes on while it plays (TDLib keeps one
            // download per file); the save fills in the rest once the player closes.
            val l = if (TgSaves.downloading(fileId)) 0 else limit
            Log.d(TAG, "downloadFile $fileId @ $offset +$l")
            val at = System.nanoTime()
            send(TdApi.DownloadFile(fileId, 32, offset, l, false)) {
                asked[fileId] = longArrayOf(offset, it.local.downloadedPrefixSize, at)
                windows[fileId]?.onUpdate(progress(it))
            }
        }
    }

    /** Logs how long TDLib took to bring the first new bytes of a `downloadFile` (one part, up to 1 MB). */
    private fun firstByte(f: TdApi.File) {
        val (offset, prefix, at) = asked[f.id] ?: return
        if (f.local.downloadOffset != offset || f.local.downloadedPrefixSize <= prefix) return
        asked.remove(f.id)
        Log.d(TAG, "first byte ${f.id} @ $offset in ${(System.nanoTime() - at) / 1_000_000} ms")
    }

    private const val PREFETCH = 2L shl 20

    private fun progress(f: TdApi.File) = f.local.run {
        Progress(path, downloadOffset, downloadedPrefixSize, isDownloadingActive, isDownloadingCompleted)
    }
}
