package com.glide.app.sync

import java.net.Inet4Address
import java.net.InetAddress
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * What the TV's QR code carries for "Sync from device" (docs/after-addons.md section 9): where the
 * TV listens and a random key made for this one copy. Everything sent is sealed with the key, so
 * the plain http underneath shows only noise. The key sits after `#`, which no browser sends.
 */
class SyncCode(val address: Inet4Address, val port: Int, private val key: ByteArray) {
    init {
        // Private addresses only: a made-up code must not be able to send the user's addons to the internet.
        require(address.isSiteLocalAddress && port in 1..65535 && key.size == KEY_BYTES)
    }

    /** `https://HOST/sync#1.` and base64url of address (4 bytes), port (2) and key (16). */
    val link: String
        get() = "$PREFIX#$VERSION." + Base64.getUrlEncoder().withoutPadding()
            .encodeToString(address.address + byteArrayOf((port shr 8).toByte(), port.toByte()) + key)

    /** Names this code in the TV's paths, so an old code is told apart from a wrong key. Says nothing about the key. */
    val id: String = MessageDigest.getInstance("SHA-256").digest("glide-sync/id/".toByteArray() + key)
        .take(8).joinToString("") { "%02x".format(it) }

    /** [text] sealed: 12-byte IV, then AES-GCM. [what] is bound in, so one message can't pass for another. */
    fun seal(text: String, what: String): ByteArray {
        val iv = ByteArray(IV_BYTES).also { SecureRandom().nextBytes(it) }
        return iv + cipher(Cipher.ENCRYPT_MODE, iv, what).doFinal(text.toByteArray())
    }

    /** Throws unless [sealed] was made by [seal] with this key and the same [what], unchanged. */
    fun open(sealed: ByteArray, what: String): String {
        require(sealed.size >= OVERHEAD) { "Too short" }
        val iv = sealed.copyOf(IV_BYTES)
        return String(cipher(Cipher.DECRYPT_MODE, iv, what).doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES))
    }

    private fun cipher(mode: Int, iv: ByteArray, what: String) = Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, iv))
        updateAAD("glide-sync/$VERSION/$what".toByteArray())
    }

    /** A code from a newer Glide, in a form this one can't read. */
    class Newer : Exception("Made by a newer Glide")

    companion object {
        /** Also in AndroidManifest.xml (the link's intent filter) and site/ (the page behind it). */
        const val PREFIX = "https://glide.glidemediaplayer.workers.dev/sync"
        private const val VERSION = 1
        private const val KEY_BYTES = 16
        private const val IV_BYTES = 12
        private const val TAG_BITS = 128
        /** What sealing adds to a message. */
        const val OVERHEAD = IV_BYTES + TAG_BITS / 8

        fun create(address: Inet4Address, port: Int) =
            SyncCode(address, port, ByteArray(KEY_BYTES).also { SecureRandom().nextBytes(it) })

        fun isLink(link: String?) = link != null && link.length <= 512 && link.startsWith("$PREFIX#")

        /** Throws [Newer] for a later version's code and IllegalArgumentException for anything else unreadable. */
        fun parse(link: String): SyncCode {
            require(isLink(link)) { "Not a sync link" }
            val (version, data) = Regex("(\\d{1,4})\\.([A-Za-z0-9_-]+)").matchEntire(link.substringAfter('#'))?.destructured
                ?: throw IllegalArgumentException("Not a sync code")
            if (version.toInt() > VERSION) throw Newer()
            val bytes = Base64.getUrlDecoder().decode(data)
            require(version.toInt() == VERSION && bytes.size == 6 + KEY_BYTES) { "Not a sync code" }
            return SyncCode(
                InetAddress.getByAddress(bytes.copyOf(4)) as Inet4Address,
                (bytes[4].toInt() and 255 shl 8) or (bytes[5].toInt() and 255),
                bytes.copyOfRange(6, bytes.size),
            )
        }
    }
}
