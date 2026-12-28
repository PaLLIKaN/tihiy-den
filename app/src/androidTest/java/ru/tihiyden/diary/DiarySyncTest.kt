package ru.tihiyden.diary

import android.graphics.Bitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.net.Socket
import java.time.LocalDate
import java.util.Base64

@RunWith(AndroidJUnit4::class)
class DiarySyncTest {
    @Test fun mergesAreIdempotentAndRespectOfflineDeletions() {
        val note = Thought(id = "a", text = "Сначала")
        fun rows(item: Thought) = DiaryData(thoughts = listOf(item)).rows()
        val before = rows(note)
        val local = rows(note.copy(text = "Телефон"))
        val remote = rows(note.copy(text = "Сайт"))
        assertTrue(combineRows(before.hashes(), emptyMap(), before).rows.isEmpty())
        assertTrue(combineRows(before.hashes(), before, emptyMap()).rows.isEmpty())
        assertEquals(1, combineRows(before.hashes(), emptyMap(), remote).rows.size)
        assertEquals(1, combineRows(JSONObject(), emptyMap(), remote).rows.size)
        val conflict = combineRows(before.hashes(), local, remote)
        assertEquals(1, conflict.conflicts)
        assertEquals(2, conflict.rows.size)
        assertEquals(2, combineRows(before.hashes(), local, conflict.rows).rows.size)
        assertEquals("https://home.example.org", syncOrigin("Home.EXAMPLE.org/"))
        listOf("localhost","http://example.org","https://name@host.org","https://example.org/test").forEach {
            assertTrue(runCatching { syncOrigin(it) }.exceptionOrNull() is SyncFailure)
        }
    }

    @Test fun webVaultRoundTrip() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("syncLab") == "yes")
        val keys = SyncKeys("test." + syncId())
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val name = "sync-" + syncId() + ".db"
        try {
            Socket("127.0.0.1", 48838).use { socket ->
                socket.soTimeout = 15000
                val output = socket.getOutputStream().bufferedWriter()
                val input = socket.getInputStream().bufferedReader()
                val api = SyncTransport { path, data ->
                    output.write(JSONObject().put("path", path).put("data", data).toString())
                    output.newLine()
                    output.flush()
                    val reply = JSONObject(requireNotNull(input.readLine()))
                    val status = reply.getInt("status")
                    if (status != 200) throw SyncFailure(path, status)
                    reply.getJSONObject("body")
                }
                val p = keys.create("https://test-diary.duckdns.org")
                authenticate(api, keys, p, true)
                val poll = JSONObject().put("poll", p.getString("poll"))
                assertTrue(api.post("poll", poll).getBoolean("waiting"))
                api.post("approve", JSONObject().put("code", p.getString("code")).put("fingerprint", fingerprint(p)))
                p.put("owner", api.post("poll", poll).getString("owner"))
                authenticate(api, keys, p, false)
                val image = ByteArrayOutputStream()
                Bitmap.createBitmap(10, 8, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.JPEG, 85, image)
                val cover = Base64.getEncoder().encodeToString(image.toByteArray())
                val phone = DiaryData(
                    entries = listOf(DayEntry(id = "phone", title = "С телефона", priority = TaskPriority.HIGH,
                        date = LocalDate.parse("2040-01-01"), time = "16:30", dueDate = LocalDate.parse("2040-01-03"))),
                    thoughts = listOf(Thought(id = "local", text = "Своя запись")),
                    media = listOf(MediaEntry(id = "film", title = "Фильм", kind = MediaKind.MOVIE, cover = cover)),
                )
                val vault = SyncVault(api, p)
                assertEquals(1, vault.exchange(phone, preview = true).remoteCount)
                val merged = requireNotNull(vault.exchange(phone).data)
                assertEquals(2, merged.thoughts.size)
                val box = keys.protect(p)
                assertFalse(box.contains(p.getString("private")))
                DiaryStore(ctx, name).use { it.applySync(box, merged) }
                val restored = DiaryStore(ctx, name).use {
                    assertEquals(2, it.read().thoughts.size)
                    keys.restore(requireNotNull(it.syncBox()))
                }
                authenticate(api, keys, restored, false)
                assertNull(SyncVault(api, restored).exchange(merged).data)
                api.post("edit", JSONObject())
                val changed = merged.copy(thoughts = merged.thoughts.map {
                    if (it.id == "web") it.copy(text = "Параллельная правка") else it
                })
                val again = SyncVault(api, restored).exchange(changed)
                assertEquals(1, again.conflicts)
                assertEquals(setOf("Параллельная правка","Снова из браузера"), again.data!!.thoughts.map { it.text }.toSet())
                assertEquals(cover, again.data!!.media.single().cover)
                api.post("revoke", JSONObject())
                val rejected = runCatching { authenticate(api, keys, restored, false) }.exceptionOrNull()
                assertEquals(403, (rejected as SyncFailure).status)
            }
        } finally {
            keys.clear()
            ctx.deleteDatabase(name)
        }
    }
}
