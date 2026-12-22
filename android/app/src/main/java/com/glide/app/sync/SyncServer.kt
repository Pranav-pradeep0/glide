package com.glide.app.sync

import android.util.Log
import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * The TV's side of one code: listens on the home network until the code is used, [LIFE_MS] old or
 * [stop]ped. Two sealed requests: `hello` answers [hello] (the TV's name), `send` hands the copy to
 * [onReceived] and waits for [answer], so the phone says "Sent" only once the TV has saved it.
 *
 * Only the holder of the key can use a code up: a request that doesn't open is refused and changes
 * nothing. [clock] is in ms and must keep counting while the device sleeps.
 */
class SyncServer(
    address: Inet4Address,
    private val hello: String,
    private val clock: () -> Long,
    private val onReceived: (String) -> Unit,
) {
    private val socket = ServerSocket(0, 8, address)
    val code = SyncCode.create(address, socket.localPort)
    private val endsAt = clock() + LIFE_MS
    private val answers = ArrayBlockingQueue<String>(1)
    private enum class State { OPEN, USED, STOPPED }
    private var state = State.OPEN

    init {
        thread(name = "sync-server", isDaemon = true) {
            while (!socket.isClosed) {
                val client = runCatching { socket.accept() }.getOrNull() ?: break
                thread(isDaemon = true) {
                    // The class only: a message could quote what was sent.
                    runCatching { client.use(::serve) }.onFailure { Log.w(TAG, "request failed: ${it.javaClass.simpleName}") }
                }
            }
        }
    }

    /** Leaving the screen. A copy already received still gets its [answer]. */
    fun stop() {
        moveTo(State.STOPPED)
        socket.close()
    }

    /** What to tell the phone about the copy it sent. */
    fun answer(text: String) { answers.offer(text) }

    /** False unless the code was still open: two sends at once, or a send as the screen closes, can't both win. */
    @Synchronized
    private fun moveTo(next: State): Boolean {
        if (state != State.OPEN) return false
        if (next == State.USED && clock() >= endsAt + BODY_MS) return false
        state = next
        return true
    }

    @Synchronized
    private fun open() = state == State.OPEN && clock() < endsAt

    private fun serve(client: Socket) {
        client.soTimeout = 10_000
        val input = client.getInputStream().buffered()
        val request = line(input).split(' ')
        var length = -1
        var headers = 0
        while (true) {
            val header = line(input)
            if (header.isEmpty()) break
            if (++headers > 50) throw IOException("Too many headers")
            if (header.startsWith("content-length:", ignoreCase = true)) length = header.substringAfter(':').trim().toIntOrNull() ?: -1
        }
        val path = request.getOrNull(1)
        // Closing on unread data resets the connection, and the phone would miss the reply.
        fun refuse(status: String) {
            if (length in 1..65_536) read(input, length)
            reply(client, status)
        }
        when {
            request[0] != "POST" -> refuse("404 Not Found")
            !open() -> refuse("410 Gone")
            path == "/${code.id}/hello" -> reply(client, "200 OK", code.seal(hello, "hello"))
            path != "/${code.id}/send" -> refuse("404 Not Found")
            length !in SyncCode.OVERHEAD..MAX_BYTES + SyncCode.OVERHEAD -> reply(client, "413 Content Too Large")
            else -> receive(client, input, length)
        }
    }

    private fun receive(client: Socket, input: InputStream, length: Int) {
        // One body in memory at a time, however many are sent.
        val text = synchronized(answers) {
            val body = read(input, length)
            runCatching { code.open(body, "send") }.getOrNull()
        } ?: return reply(client, "403 Forbidden")
        if (!moveTo(State.USED)) return reply(client, "410 Gone")
        socket.close()
        onReceived(text)
        // No answer: the connection just closes, and the phone says it couldn't finish.
        val answer = answers.poll(ANSWER_MS, TimeUnit.MILLISECONDS) ?: return
        reply(client, "200 OK", code.seal(answer, "result"))
    }

    private fun read(input: InputStream, length: Int): ByteArray {
        val until = clock() + BODY_MS
        val body = ByteArray(length)
        var n = 0
        while (n < length) {
            val r = input.read(body, n, length - n)
            if (r < 0 || clock() > until) throw IOException("Body cut short")
            n += r
        }
        return body
    }

    private fun line(input: InputStream): String {
        val out = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0) throw IOException("Closed early")
            if (c == '\n'.code) return out.toString().trimEnd('\r')
            if (out.length >= 2048) throw IOException("Line too long")
            out.append(c.toChar())
        }
    }

    private fun reply(client: Socket, status: String, body: ByteArray = ByteArray(0)) {
        client.getOutputStream().apply {
            write("HTTP/1.1 $status\r\nContent-Type: application/octet-stream\r\nContent-Length: ${body.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".toByteArray())
            write(body)
            flush()
        }
    }

    companion object {
        private const val TAG = "GlideSync"
        const val LIFE_MS = 5 * 60_000L
        /** A full history and many addons come to well under 1 MB; the smallest TVs have 1 GB of memory. */
        const val MAX_BYTES = 4 * 1024 * 1024
        private const val BODY_MS = 30_000L
        const val ANSWER_MS = 30_000L
    }
}
