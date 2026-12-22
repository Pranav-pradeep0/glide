package com.glide.app.telegram

import org.drinkless.tdlib.TdApi

/** A chat's last message as its row shows it: seconds (0 none), one line, and whether it's a video ([text] its name). */
data class Last(val date: Int = 0, val text: String = "", val video: Boolean = false)

/** What the chat list keeps of a chat; [orders]: its place in each list it's on (0: all chats, else a folder's id). */
data class ChatEntry(
    val id: Long,
    val title: String,
    val group: Boolean,
    /** Not a channel (docs/telegram.md "Decisions") and not a secret chat. */
    val listed: Boolean,
    /** The small photo's file id, 0 for none. */
    val photo: Int,
    val last: Last = Last(),
    val orders: Map<Int, Long> = emptyMap(),
)

/**
 * The chats TDLib has told of, filled from its updates alone, so the list is read without asking
 * it (TDLib's "getting started": `updateNewChat` first, then changes). Written on TDLib's thread,
 * read on others.
 */
class ChatStore {
    private val chats = HashMap<Long, ChatEntry>()

    /** By list, the longest page TDLib has been asked to load: up to there the list has no gaps. */
    private val loaded = HashMap<Int, Int>()

    /** Saved Messages' chat, 0 until asked. */
    @Volatile
    var saved = 0L

    @Synchronized
    fun add(chat: ChatEntry) {
        chats[chat.id] = chat
    }

    /** True when a chat the list shows changed. */
    @Synchronized
    fun edit(id: Long, change: (ChatEntry) -> ChatEntry): Boolean {
        val old = chats[id] ?: return false
        val new = change(old)
        chats[id] = new
        return new.listed && new != old
    }

    /** `updateChatPosition`: one list's place; order 0 takes the chat off that list. */
    fun position(id: Long, list: Int, order: Long) =
        edit(id) { it.copy(orders = if (order == 0L) it.orders - list else it.orders + (list to order)) }

    @Synchronized
    fun get(id: Long): ChatEntry? = chats[id]

    /** The first [limit] chats of [list] in Telegram's order (order, then id, both descending), the unlisted ones dropped. */
    @Synchronized
    fun snapshot(list: Int, limit: Int): List<ChatEntry> = chats.values
        .filter { list in it.orders }
        .sortedWith(compareByDescending<ChatEntry> { it.orders[list] }.thenByDescending { it.id })
        .take(limit)
        .filter { it.listed }

    @Synchronized
    fun isLoaded(list: Int, limit: Int) = (loaded[list] ?: 0) >= limit

    @Synchronized
    fun setLoaded(list: Int, limit: Int) {
        loaded[list] = limit
    }

    /** TDLib closed (idle, signed out): the next client tells everything again. */
    @Synchronized
    fun clear() {
        chats.clear()
        loaded.clear()
        saved = 0
    }
}

/**
 * When to tell JS the list changed: at most once per [gapMs], never while held (a film streaming);
 * a change meanwhile is sent afterwards. The caller does the waiting.
 */
class ChangeGate(private val gapMs: Long) {
    private var dirty = false
    private var scheduled = false
    private var sentAt = -gapMs

    @Synchronized
    fun changed() {
        dirty = true
    }

    /** ms until [fire] should run, or null: nothing changed, held, or a run is already coming. */
    @Synchronized
    fun schedule(now: Long, held: Boolean): Long? {
        if (!dirty || scheduled || held) return null
        scheduled = true
        return maxOf(0L, sentAt + gapMs - now)
    }

    /** The scheduled run: true to send now. */
    @Synchronized
    fun fire(now: Long, held: Boolean): Boolean {
        scheduled = false
        if (!dirty || held) return false
        dirty = false
        sentAt = now
        return true
    }
}

/** A list's key in [ChatEntry.orders]; null for the archive, which Glide doesn't show. */
fun listKey(list: TdApi.ChatList): Int? = when (list) {
    is TdApi.ChatListMain -> 0
    is TdApi.ChatListFolder -> list.chatFolderId
    else -> null
}

fun orders(positions: Array<TdApi.ChatPosition>): Map<Int, Long> =
    positions.mapNotNull { p -> listKey(p.list)?.takeIf { p.order != 0L }?.let { it to p.order } }.toMap()

fun entry(c: TdApi.Chat): ChatEntry {
    val t = c.type
    return ChatEntry(
        id = c.id,
        title = c.title,
        group = t !is TdApi.ChatTypePrivate,
        listed = t !is TdApi.ChatTypeSecret && !(t is TdApi.ChatTypeSupergroup && t.isChannel),
        photo = c.photo?.small?.id ?: 0,
        last = lastOf(c.lastMessage),
        orders = orders(c.positions),
    )
}

/** A film's name: its file's, else its caption's first line. */
fun filmName(fileName: String, caption: TdApi.FormattedText?): String =
    fileName.ifEmpty { caption?.text?.lineSequence()?.firstOrNull()?.trim().orEmpty() }.ifEmpty { "Video" }

/** A film last: its name, as the newest-video hint names it, so a stale hint can't win. */
fun lastOf(m: TdApi.Message?): Last {
    if (m == null) return Last()
    val film = when (val c = m.content) {
        is TdApi.MessageVideo -> filmName(c.video.fileName, c.caption)
        is TdApi.MessageDocument -> if (Tg.isVideo(c.document.mimeType, c.document.fileName)) filmName(c.document.fileName, c.caption) else null
        else -> null
    }
    return Last(m.date, film ?: preview(m), film != null)
}

/** The last message in one line, as Telegram's chat list shows it. */
private fun preview(m: TdApi.Message): String = when (val c = m.content) {
    is TdApi.MessageText -> c.text.text
    is TdApi.MessageDocument -> c.document.fileName.ifBlank { "File" }
    is TdApi.MessagePhoto -> c.caption.text.ifBlank { "Photo" }
    is TdApi.MessageAnimation -> "GIF"
    is TdApi.MessageSticker -> "Sticker"
    is TdApi.MessageVoiceNote -> "Voice message"
    is TdApi.MessageVideoNote -> "Video message"
    is TdApi.MessageAudio -> c.audio.title.ifBlank { "Audio" }
    else -> ""
}.lineSequence().firstOrNull()?.trim()?.take(120).orEmpty()
