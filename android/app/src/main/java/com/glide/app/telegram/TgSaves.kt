package com.glide.app.telegram

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.drinkless.tdlib.TdApi
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/**
 * Offline saves (docs/telegram.md, Decisions 2026-11-02): whole films, one at a time, downloaded
 * while [TelegramSaveService] keeps the app alive, then moved out of TDLib's cache to
 * `filesDir/telegram/<chatId>_<messageId>.<ext>`, which [TelegramDataSource] plays with no network.
 */
object TgSaves {
    private const val TAG = "GlideTelegram"

    class Item(val uri: String, val chatId: Long, val messageId: Long, val name: String) {
        @Volatile var fileId = 0
        @Volatile var done = 0L
        @Volatile var total = 0L
        /** All of it is on disk; moved out of TDLib's cache once the player lets go of it. */
        @Volatile var complete = false
        /** Stopped by the user (or the 6 h cap): stays queued with its bytes, no service kept for it. */
        @Volatile var paused = false
        /** Counts pauses, so a run woken by a pause can tell it wasn't cancelled. */
        @Volatile var pauses = 0
    }

    /** The saves that are going: not paused. The first is the one downloading. */
    fun active() = queue.filter { !it.paused }

    /** File [fileId] is being saved now (queued and not paused). */
    fun downloading(fileId: Int) = queue.any { it.fileId == fileId && !it.paused }

    /** Waiting and downloading, in order; the first is the one downloading. */
    val queue = CopyOnWriteArrayList<Item>()
    private val worker = Executors.newSingleThreadExecutor()

    /** The queue or a download's progress changed (progress at most once a second). */
    val onChange = CopyOnWriteArraySet<() -> Unit>()
    private var lastTick = 0L

    private fun dir() = Td.app.filesDir.resolve("telegram")

    private fun prefs() = Td.app.getSharedPreferences("telegram_saves", Context.MODE_PRIVATE)

    /** The queue on disk: a save Android killed resumes at [restore] (see [revive]). */
    private fun persist() = prefs().edit().putString("queue", JSONArray(queue.map {
        JSONObject().put("chatId", it.chatId).put("messageId", it.messageId).put("name", it.name).put("paused", it.paused)
    }).toString()).apply()

    /** The last run left a save going (not paused). */
    fun hasPending(): Boolean {
        val q = JSONArray(prefs().getString("queue", null) ?: return false)
        return (0 until q.length()).any { !q.getJSONObject(it).optBoolean("paused") }
    }

    /**
     * App process start (and the service's restart after a kill): starts TDLib when unfinished saves
     * were left, so [restore] runs at sign-in. Off the calling thread; nothing without a signed-in session.
     */
    fun revive() {
        if (!Td.available) return
        kotlin.concurrent.thread {
            runCatching { if (hasPending()) Td.start() }.onFailure { Log.w(TAG, "revive", it) }
        }
    }

    /** The session is gone (signed out elsewhere): the saves can't go on. */
    fun dropQueue() {
        if (queue.isEmpty()) return
        queue.toList().forEach(::cancel)
        changed()
    }

    private fun startService() = try {
        Td.app.startForegroundService(Intent(Td.app, TelegramSaveService::class.java))
    } catch (e: Exception) {
        // Android 12+ refuses this from the background; the download goes on while the process lives,
        // and the next launch's [revive] starts it again.
        Log.w(TAG, "save service not started", e)
    }

    /**
     * Re-queues the saves the last run didn't finish, with their downloads under way before [Td]'s
     * start-up cache cleanup, which would otherwise delete their bytes. Not on TDLib's thread.
     */
    fun restore() {
        val pending = JSONArray(prefs().getString("queue", null) ?: return)
        for (i in 0 until pending.length()) {
            val o = pending.getJSONObject(i)
            val chatId = o.getLong("chatId")
            val messageId = o.getLong("messageId")
            if (file(chatId, messageId) != null || queue.any { it.uri == "tg://$chatId/$messageId" }) continue
            val paused = o.optBoolean("paused")
            val f = try {
                Td.onDisk(chatId, messageId).also {
                    Td.saving += it.id
                    if (!paused) Td.post(TdApi.DownloadFile(it.id, 1, 0, 0, false))
                }
            } catch (e: Exception) {
                Log.w(TAG, "restore tg://$chatId/$messageId", e)
                null
            }
            save(chatId, messageId, o.getString("name"), paused)
            // A paused save shows what it has at once, not 0 until Resume.
            if (f != null) queue.firstOrNull { it.chatId == chatId && it.messageId == messageId }?.let {
                it.fileId = f.id
                it.total = f.total
                it.done = f.local.downloadedSize
            }
        }
    }

    /** The saved film of message [messageId] in [chatId], or null. */
    fun file(chatId: Long, messageId: Long): File? =
        dir().listFiles()?.firstOrNull { it.name.startsWith("${chatId}_$messageId.") }

    /** Saved films: `tg://` URI → file. */
    fun saved(): List<Pair<String, File>> = dir().listFiles().orEmpty().mapNotNull { f ->
        val (chat, msg) = f.nameWithoutExtension.split('_').takeIf { it.size == 2 } ?: return@mapNotNull null
        "tg://$chat/$msg" to f
    }

    fun save(chatId: Long, messageId: Long, name: String, paused: Boolean = false) {
        val uri = "tg://$chatId/$messageId"
        if (queue.any { it.uri == uri } || file(chatId, messageId) != null) return
        val item = Item(uri, chatId, messageId, name).also { it.paused = paused }
        queue += item
        persist()
        changed()
        if (paused) return
        startService()
        worker.execute { run(item) }
    }

    /** Stops a save's download but keeps it queued, with the bytes it has. */
    fun pause(chatId: Long, messageId: Long) {
        val item = queue.firstOrNull { it.chatId == chatId && it.messageId == messageId } ?: return
        if (item.paused || item.complete) return
        item.paused = true
        item.pauses++
        persist()
        // Wakes the synchronous downloadFile in [run]; TDLib keeps the bytes. While the player
        // streams it, the download is the player's: left alone, it stops at the player's window.
        if (item.fileId != 0 && !Td.streaming(item.fileId)) Td.post(TdApi.CancelDownloadFile(item.fileId, false))
        changed()
    }

    fun pauseAll() = queue.forEach { pause(it.chatId, it.messageId) }

    /** Continues a paused save from the bytes TDLib has. */
    fun resume(chatId: Long, messageId: Long) {
        val item = queue.firstOrNull { it.chatId == chatId && it.messageId == messageId } ?: return
        if (!item.paused) return
        item.paused = false
        persist()
        changed()
        startService()
        // The worker is one thread: this runs after a pause's run has let go.
        worker.execute { run(item) }
    }

    /** Cancels a save waiting or downloading (what's downloaded stays in TDLib's cache), or deletes a saved film. */
    fun remove(chatId: Long, messageId: Long) {
        val item = queue.firstOrNull { it.chatId == chatId && it.messageId == messageId }
        if (item != null) cancel(item) else file(chatId, messageId)?.delete()
        changed()
    }

    private fun cancel(item: Item) {
        queue.remove(item)
        persist()
        // A paused save has no [run] to let go of it.
        if (item.paused) Td.saving -= item.fileId
        // Wakes the synchronous downloadFile in [run].
        if (item.fileId != 0) Td.post(TdApi.CancelDownloadFile(item.fileId, false))
    }

    /** Cancels every save and deletes every saved film (logging out, Settings). */
    fun wipe() {
        queue.toList().forEach(::cancel)
        dir().deleteRecursively()
        changed()
    }

    private fun run(item: Item) {
        if (item !in queue || item.paused) return
        val mine = item.pauses
        // Paused since this run began (even if resumed already): the cancel woke it, not the user.
        fun stopped() = item.paused || item.pauses != mine
        try {
            val f = Td.onDisk(item.chatId, item.messageId)
            item.fileId = f.id
            item.total = f.total
            // Not deleted when another film is opened.
            Td.saving += f.id
            // The notification's bar, with the size known now.
            changed()
            while (item in queue && !stopped()) {
                // The player leads (TDLib keeps one download per file, and [Td] sends the player's
                // asks on to the end while saving). When that stops short (paused after a window,
                // or its last ask was the film's tail), fill the first hole; the player moves the
                // download back when it needs another range. Kept from TDLib's cache once it closes.
                if (Td.streaming(f.id)) {
                    val now = Td.send(TdApi.GetFile(f.id)).local
                    if (!now.isDownloadingActive && !now.isDownloadingCompleted) {
                        val hole = Td.send(TdApi.GetFileDownloadedPrefixSize(f.id, 0)).size
                        Td.post(TdApi.DownloadFile(f.id, 1, hole, 0, false))
                    }
                    Thread.sleep(2000)
                    continue
                }
                // Returns when complete or cancelled; the player opening replaces it (code 200).
                val r = try {
                    Td.send(TdApi.DownloadFile(f.id, 1, 0, 0, true), timeoutSec = null)
                } catch (e: Td.TdException) {
                    if (e.code == 200) continue else throw e
                }
                if (r.local.isDownloadingCompleted) {
                    keep(item, r)
                    break
                }
                Thread.sleep(1000)
            }
        } catch (e: Exception) {
            // A cancel ends the download with an error too.
            if (item in queue && !stopped()) Log.w(TAG, "save ${item.uri}", e)
        } finally {
            // Paused: stays queued, and in [Td.saving] so its bytes survive start-up cleanup.
            if (!stopped()) {
                Td.saving -= item.fileId
                queue.remove(item)
                persist()
            }
            changed()
        }
    }

    /** Moves the finished film out of TDLib's cache (Android may empty it) and makes TDLib forget it. */
    private fun keep(item: Item, f: TdApi.File) {
        val src = File(f.local.path)
        val dst = dir().apply { mkdirs() }.resolve("${item.chatId}_${item.messageId}.${src.extension.ifEmpty { "mp4" }}")
        // Same volume (/data), so a rename: instant, and never a half-copied film.
        if (!src.renameTo(dst)) throw java.io.IOException("can't move ${src.path}")
        Td.send(TdApi.DeleteFile(f.id))
        Log.d(TAG, "saved ${item.uri} (${dst.length()} bytes)")
    }

    /** TDLib's `updateFile`, for the progress of the film downloading. */
    fun onFile(f: TdApi.File) {
        val item = queue.firstOrNull { it.fileId == f.id } ?: return
        item.done = f.local.downloadedSize
        // Shown as saved now, even while the player still reads it.
        if (f.local.isDownloadingCompleted && !item.complete) {
            item.complete = true
            changed()
            return
        }
        val now = System.currentTimeMillis()
        if (now - lastTick >= 1000) {
            lastTick = now
            changed()
        }
    }

    private fun changed() = onChange.forEach { it() }
}

/** Keeps the app alive while [TgSaves] downloads, with a progress notification and Cancel. */
class TelegramSaveService : Service() {
    // Changes come from TDLib's thread and the save's; one thread, so no notify lands after
    // the service has stopped (an ongoing notification left behind with no way to clear it).
    private val main = Handler(Looper.getMainLooper())
    private var alive = true
    private val update: () -> Unit = { main.post { show() } }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "Telegram downloads", NotificationManager.IMPORTANCE_LOW))
        TgSaves.onChange += update
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // No intent: Android restarted the service after the app was killed.
        if (intent == null) TgSaves.revive()
        if (intent?.action == CANCEL) TgSaves.active().firstOrNull()?.let { TgSaves.remove(it.chatId, it.messageId) }
        try {
            ServiceCompat.startForeground(this, ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } catch (e: Exception) {
            // A restart from the background can be refused (Android 12+); the next launch revives the saves.
            Log.w("GlideTelegram", "save service refused", e)
            stopSelf()
            return START_NOT_STICKY
        }
        // A restart has an empty queue until sign-in restores it.
        if (TgSaves.active().isEmpty() && !TgSaves.hasPending()) stopSelf()
        return START_STICKY
    }

    /** Android 15 caps dataSync at 6 hours a day: pause rather than be stopped (or lose the saves); Resume continues them. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        TgSaves.pauseAll()
        stopSelf()
    }

    override fun onDestroy() {
        alive = false
        TgSaves.onChange -= update
        super.onDestroy()
    }

    private fun show() {
        if (!alive) return
        if (TgSaves.active().isEmpty()) {
            stopSelf()
            return
        }
        getSystemService(NotificationManager::class.java).notify(ID, notification())
    }

    private fun notification(): Notification {
        val active = TgSaves.active()
        val item = active.firstOrNull()
        val waiting = active.size - 1
        val percent = if (item != null && item.total > 0) (item.done * 100 / item.total).toInt() else 0
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        val cancel = PendingIntent.getService(this, 1, Intent(this, TelegramSaveService::class.java).setAction(CANCEL), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(item?.name ?: "Downloading")
            .setContentText(if (waiting > 0) "$percent% · $waiting more waiting" else "$percent%")
            .setProgress(100, percent, item == null || item.total == 0L)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .addAction(0, "Cancel", cancel)
            .build()
    }

    companion object {
        private const val CHANNEL = "telegram_saves"
        private const val ID = 7301
        private const val CANCEL = "com.glide.app.telegram.CANCEL_SAVE"
    }
}

/** `tg://chatId/messageId` → its ids, or null. */
fun tgIds(uri: String): Pair<Long, Long>? {
    val u = Uri.parse(uri)
    return (u.host?.toLongOrNull() ?: return null) to (u.pathSegments.firstOrNull()?.toLongOrNull() ?: return null)
}
