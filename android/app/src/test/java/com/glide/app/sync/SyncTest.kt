package com.glide.app.sync

import com.glide.app.smb.Discovery
import com.glide.app.smb.PhoneSignIn
import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong
import javax.crypto.AEADBadTagException
import kotlin.concurrent.thread

/** One copy from phone to TV over this machine's own LAN address, and every way it must be refused. */
class SyncTest {
    private val now = AtomicLong(1_000)
    private val received = CopyOnWriteArrayList<String>()
    private val me = Discovery.ownAddress()!!
    private lateinit var tv: SyncServer
    private val direct = listOf({ url: URL -> url.openConnection() as HttpURLConnection })

    private fun startTv(answer: String? = "saved"): SyncServer =
        SyncServer(me, "Living room TV", now::get) { received += it; answer?.let(tv::answer) }.also { tv = it }
    private fun phone(code: SyncCode = SyncCode.parse(tv.code.link)) = SyncClient(code, direct)
    private fun status(path: String, body: ByteArray): Int =
        (URL("http://${me.hostAddress}:${tv.code.port}$path").openConnection() as HttpURLConnection).run {
            requestMethod = "POST"; doOutput = true
            outputStream.use { it.write(body) }
            responseCode
        }

    @After
    fun stop() { if (::tv.isInitialized) tv.stop() }

    @Test
    fun copyArrivesWholeAndTheAnswerComesBack() {
        startTv()
        val text = "{\"name\":\"Amélie 東京 🎬\"}" + "x".repeat(700_000)
        assertEquals("Living room TV", phone().hello())
        assertEquals("saved", phone().send(text))
        assertEquals(listOf(text), received)
    }

    @Test
    fun theCameraLinkInTheManifestIsTheCodes() {
        val prefix = URL(SyncCode.PREFIX)
        val manifest = java.io.File("src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains("android:host=\"${prefix.host}\" android:path=\"${prefix.path}\""))
    }

    @Test
    fun aCodeWorksOnce() {
        startTv()
        val code = SyncCode.parse(tv.code.link)
        phone(code).send("one")
        assertTrue(runCatching { phone(code).send("two") }.isFailure)
        assertTrue(runCatching { phone(code).hello() }.isFailure)
        assertEquals(listOf("one"), received)
    }

    @Test
    fun onlyOneOfManySendsAtOnceWins() {
        startTv()
        val code = SyncCode.parse(tv.code.link)
        val wins = CopyOnWriteArrayList<String>()
        (1..6).map { thread { runCatching { wins += phone(code).send("$it") } } }.forEach { it.join() }
        assertEquals(1, received.size)
        assertEquals(1, wins.size)
    }

    @Test
    fun aWrongKeyIsRefusedAndDoesNotUseTheCodeUp() {
        startTv()
        val stranger = SyncCode.create(me, tv.code.port)
        assertTrue(runCatching { phone(stranger).hello() }.isFailure)
        assertEquals(404, status("/${stranger.id}/send", stranger.seal("evil", "send")))
        // Even one who has seen the path on the network.
        assertEquals(403, status("/${tv.code.id}/send", stranger.seal("evil", "send")))
        assertTrue(received.isEmpty())
        assertEquals("saved", phone().send("mine"))
    }

    @Test
    fun aChangedOrMisusedMessageIsRefused() {
        startTv()
        val sealed = tv.code.seal("text", "send")
        assertEquals("text", tv.code.open(sealed, "send"))
        for (i in listOf(0, 12, sealed.size - 1)) {
            val bad = sealed.clone().also { it[i] = (it[i].toInt() xor 1).toByte() }
            assertThrows(AEADBadTagException::class.java) { tv.code.open(bad, "send") }
        }
        // The TV's own hello, sent back to it as a copy.
        assertEquals(403, status("/${tv.code.id}/send", tv.code.seal("Living room TV", "hello")))
        assertFalse(sealed.contentEquals(tv.code.seal("text", "send")))
    }

    @Test
    fun aCodeEndsAfterFiveMinutes() {
        startTv()
        now.addAndGet(SyncServer.LIFE_MS - 1)
        assertEquals("Living room TV", phone().hello())
        now.addAndGet(1)
        assertTrue(runCatching { phone().hello() }.isFailure)
        assertEquals(410, status("/${tv.code.id}/send", tv.code.seal("late", "send")))
        assertTrue(received.isEmpty())
    }

    @Test
    fun leavingTheScreenEndsTheCode() {
        startTv()
        tv.stop()
        assertTrue(runCatching { phone().send("late") }.isFailure)
        assertTrue(received.isEmpty())
    }

    @Test
    fun leavingWhileItSavesStillAnswers() {
        startTv(answer = null)
        var got: String? = null
        val sending = thread { got = phone().send("x") }
        while (received.isEmpty()) Thread.sleep(5)
        tv.stop()
        tv.answer("saved")
        sending.join()
        assertEquals("saved", got)
    }

    @Test
    fun tooLargeIsRefusedBeforeItIsRead() {
        startTv()
        java.net.Socket(me, tv.code.port).use {
            it.getOutputStream().write("POST /${tv.code.id}/send HTTP/1.1\r\nContent-Length: ${SyncServer.MAX_BYTES + 1000}\r\n\r\n".toByteArray())
            assertTrue(it.getInputStream().bufferedReader().readLine().contains("413"))
        }
        assertEquals("saved", phone().send("small"))
    }

    @Test
    fun theNextRouteIsTriedWhenOneCannotConnect() {
        startTv()
        val dead = { _: URL -> URL("http://${me.hostAddress}:1/").openConnection() as HttpURLConnection }
        assertEquals("Living room TV", SyncClient(tv.code, listOf(dead) + direct).hello())
    }

    @Test
    fun linksReadBackAndBadOnesDoNot() {
        val code = SyncCode.create(InetAddress.getByName("192.168.200.254") as Inet4Address, 65001)
        val back = SyncCode.parse(code.link)
        assertEquals("192.168.200.254", back.address.hostAddress)
        assertEquals(65001, back.port)
        assertEquals("hi", back.open(code.seal("hi", "send"), "send"))

        val m = PhoneSignIn.qr(code.link)
        val pixels = IntArray(m.width * m.height) { if (m[it % m.width, it / m.width]) 0 else 0xFFFFFF }
        assertEquals(code.link, QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(m.width, m.height, pixels)))).text)

        assertThrows(SyncCode.Newer::class.java) { SyncCode.parse("${SyncCode.PREFIX}#2.anything") }
        val data = code.link.substringAfter("#1.")
        // The same code pointing at a public address (8.8.8.8).
        val public = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(
            byteArrayOf(8, 8, 8, 8) + java.util.Base64.getUrlDecoder().decode(data).drop(4).toByteArray())
        for (bad in listOf(
            "${SyncCode.PREFIX}#1.$public", "${SyncCode.PREFIX}#1.${data.dropLast(4)}", "${SyncCode.PREFIX}#0.$data",
            "${SyncCode.PREFIX}#", "${SyncCode.PREFIX}#1.%%", "https://evil.example/sync#1.$data", "http://glide.glidemediaplayer.workers.dev/sync#1.$data",
        )) assertThrows(bad, IllegalArgumentException::class.java) { SyncCode.parse(bad) }
    }
}
