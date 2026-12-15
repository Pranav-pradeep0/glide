package com.glide.app.smb

import com.glide.app.Secrets
import com.hierynomus.smbj.SMBClient
import com.hierynomus.smbj.SmbConfig
import com.hierynomus.smbj.auth.AuthenticationContext
import com.hierynomus.smbj.session.Session
import com.hierynomus.smbj.share.DiskShare
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Sessions to SMB servers: one per host, kept open between files, reopened after [drop].
 * Logins come from JS ([SmbModule.setServers]) and live only in memory; at rest the password is
 * ciphertext in MMKV, under a key that never leaves the AndroidKeyStore ([Secrets]).
 */
object Smb {
    class Login(val user: String, val password: String, val domain: String)

    /**
     * Android 17's local network permission is not granted: shown as "Allow nearby devices", never
     * retried. Nothing throws it while we target 36; the targetSdk 37 bump adds the check before
     * every connect (docs/network-shares.md).
     */
    class LocalNetworkDenied : IOException("Allow nearby devices for Glide in its settings")

    private val logins = ConcurrentHashMap<String, Login>()
    private val sessions = ConcurrentHashMap<String, Session>()
    private val shares = ConcurrentHashMap<String, DiskShare>()
    private var client: SMBClient? = null

    /** One lock per host, so a dead server's 15 s connect doesn't hold up the others. */
    private val locks = ConcurrentHashMap<String, Any>()
    private fun lock(host: String) = locks.getOrPut(host) { Any() }

    /** SmbDataSource's read-ahead threads. */
    val readers: ExecutorService = Executors.newCachedThreadPool { r -> Thread(r, "smb-read").apply { isDaemon = true } }

    @Synchronized
    fun setLogins(map: Map<String, Login>) {
        logins.clear()
        logins.putAll(map)
        closeAll()
    }

    /** `host/share`, connected and signed in. */
    fun share(host: String, name: String): DiskShare = synchronized(lock(host)) {
        shares["$host/$name"]?.takeIf { it.isConnected }?.let { return it }
        val session = sessions[host]?.takeIf { it.connection.isConnected } ?: connect(host).also { sessions[host] = it }
        (session.connectShare(name) as DiskShare).also { shares["$host/$name"] = it }
    }

    private fun connect(host: String): Session = connect(host, logins[host] ?: throw IOException("No login for $host"))

    // Its own lock, not [Smb]'s: [setLogins] holds that while it waits for each host's lock.
    private val clientLock = Any()

    private fun client(): SMBClient = synchronized(clientLock) {
        // Reads are sized by SmbDataSource; this only caps them, under the server's own maximum.
        client ?: SMBClient(
            SmbConfig.builder()
                .withSecurityProvider(SmbSecurity)
                .withReadBufferSize(4 shl 20)
                .withTimeout(15, TimeUnit.SECONDS)
                .withSoTimeout(30, TimeUnit.SECONDS)
                .build()
        ).also { client = it }
    }

    private fun connect(host: String, login: Login): Session {
        val auth = if (login.user.isEmpty()) AuthenticationContext.guest()
            else AuthenticationContext(login.user, login.password.toCharArray(), login.domain)
        val at = android.os.SystemClock.elapsedRealtime()
        val connection = client().connect(host)
        return try {
            connection.authenticate(auth).also {
                val ms = android.os.SystemClock.elapsedRealtime() - at
                com.glide.app.Trace.log("smb", "connect $host $ms ms${com.glide.app.Trace.slow(ms, 1500)}")
            }
        } catch (e: Exception) {
            com.glide.app.Trace.log("smb", "connect $host failed ${android.os.SystemClock.elapsedRealtime() - at} ms ${e.javaClass.simpleName}")
            // Windows closes the connection after a failed sign-in, but smbj hands the same one
            // out again while its socket still looks open: the next try would fail with a reset.
            runCatching { connection.close(true) }
            throw e
        }
    }

    /** A session of its own under [login], closed after [block]: for signing in before anything is saved. */
    fun <T> withLogin(host: String, login: Login, block: (Session) -> T): T {
        val session = connect(host, login)
        try {
            return block(session)
        } finally {
            runCatching { session.close() }
        }
    }

    /** After a failure: the next [share] for [host] connects again. */
    fun drop(host: String) {
        synchronized(lock(host)) {
            sessions.remove(host)?.let { runCatching { it.connection.close(true) } }
            shares.keys.removeAll { it.startsWith("$host/") }
        }
    }

    private fun closeAll() {
        sessions.keys.toList().forEach(::drop)
        synchronized(clientLock) {
            client?.close()
            client = null
        }
    }
}
