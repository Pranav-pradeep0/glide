package com.glide.app.player

import android.net.Uri
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

/** A link that redirects to `file`: the player asks the redirect once, then the file on every seek. */
@RunWith(RobolectricTestRunner::class)
class AddonLandingTest {
    private val link = Uri.parse("https://addon.example/play/abc")
    private val file = Uri.parse("https://cdn.example/film.mkv")

    /** Answers `link` by landing on `file`; `file` until [expired]. Records each address asked. */
    private class Server(val link: Uri, val file: Uri) : DataSource {
        val asked = mutableListOf<Uri>()
        var expired = false
        private var at: Uri? = null
        override fun addTransferListener(l: TransferListener) {}
        override fun open(dataSpec: DataSpec): Long {
            asked += dataSpec.uri
            if (dataSpec.uri == file && expired) throw IOException("403")
            at = file
            return 100
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int) = -1
        override fun getUri() = at
        override fun close() { at = null }
    }

    @Test
    fun redirectsAreFollowedOnceThenTheFileIsAskedDirectly() {
        val server = Server(link, file)
        val source = AddonSource.Checked(server, HashMap())
        repeat(3) { source.open(DataSpec(link, it * 1000L, 10)); source.close() }
        assertEquals(listOf(link, file, file), server.asked)
    }

    @Test
    fun anExpiredLandingIsForgottenAndTheLinkAskedAgain() {
        val server = Server(link, file)
        val source = AddonSource.Checked(server, HashMap())
        source.open(DataSpec(link)); source.close()
        server.expired = true
        source.open(DataSpec(link)); source.close()
        assertEquals(listOf(link, file, link), server.asked)
    }
}
