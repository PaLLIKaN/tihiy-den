package ru.tihiyden.diary

import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

internal data class Exchange(val data: DiaryData?, val conflicts: Int, val remoteCount: Int)

// This mirrors the web vault's encrypted header and its per-object associated data.
internal class SyncVault(private val api: SyncTransport, private val profile: JSONObject) {
    private val id = profile.getString("id")
    private val owner = profile.getString("owner")
    private val base = profile.optJSONObject("base") ?: JSONObject()

    fun exchange(local: DiaryData, preview: Boolean = false): Exchange {
        val phone = local.rows()
        val previous = profile.optLong("rev", 0)
        val query = JSONObject().put("device", id)
        if (!preview && previous > 0 && base.length() == phone.size &&
            phone.all { (key, item) -> item.rowHash() == base.optString(key) }) query.put("since", previous)
        val incoming = api.post("pull", query)
        val rev = incoming.getLong("rev")
        val epoch = incoming.getLong("epoch")
        require(owner == incoming.getString("owner") && rev > 0 && rev >= previous &&
            epoch > 0 && epoch >= profile.optLong("epoch", 0))
        if (query.has("since") && previous == rev) {
            require(epoch == profile.getLong("epoch"))
            return Exchange(null, 0, phone.size)
        }
        val prefix = owner + "/" + epoch + "/"
        val root = openEnvelope(profile, prefix, incoming.getString("envelope"))
        val keyHash = root.b64().hash()
        if (profile.optLong("epoch") == epoch) require(keyHash == profile.getString("keyHash"))
        val cipher = SyncCipher(root)
        root.fill(0)
        val header = JSONObject(cipher.decrypt(prefix + "head/" + rev, incoming.getString("header")))
        val member = header.getJSONObject("devices").getJSONObject(id)
        require(member.getString("pub") == profile.getString("pub"))
        val refs = header.getJSONObject("refs")
        if (preview) return Exchange(null, 0, refs.length())
        val blobs = incoming.getJSONObject("blobs")
        fun read(oid: String): String {
            require(oid.matches(Regex("[a-f0-9]{32}")))
            return cipher.decrypt(prefix + oid, blobs.getString(oid))
        }
        val remote = buildMap {
            for (slot in refs.keys()) {
                val ref = refs.getJSONObject(slot)
                val item = JSONObject(read(ref.getString("object")))
                if (slot.startsWith("media/")) {
                    val cover = if (ref.has("cover")) JSONTokener(read(ref.getString("cover"))).nextValue() as String else ""
                    item.put("cover", cover)
                }
                put(slot, item)
            }
        }
        // Validate every incoming record before allowing either side to change.
        remote.diary()
        val (merged, conflicts) = combineRows(base, phone, remote)
        val result = merged.diary()
        val changed = (remote.keys + merged.keys).filter { merged[it]?.rowHash() != remote[it]?.rowHash() }
        var finalRev = rev
        if (changed.isNotEmpty()) {
            val add = JSONObject()
            fun write(value: String): String {
                val oid = syncId()
                add.put(oid, cipher.encrypt(prefix + oid, value))
                return oid
            }
            for (slot in changed) {
                val item = merged[slot]
                if (item == null) {
                    refs.remove(slot)
                    continue
                }
                val record = JSONObject(item.toString())
                val cover = record.remove("cover") as? String
                val ref = JSONObject().put("object", write(record.toString()))
                if (!cover.isNullOrEmpty()) {
                    val oid = if (cover == remote[slot]?.optString("cover"))
                        refs.getJSONObject(slot).getString("cover") else write(JSONObject.quote(cover))
                    ref.put("cover", oid)
                }
                refs.put(slot, ref)
            }
            val keep = JSONArray()
            for (slot in refs.keys()) {
                val ref = refs.getJSONObject(slot)
                keep.put(ref.getString("object"))
                if (ref.has("cover")) keep.put(ref.getString("cover"))
            }
            val plan = syncAlarms(header, result, System.currentTimeMillis())
            val commit = JSONObject().put("base", rev).put("epoch", epoch).put("device", id)
                .put("keep", keep).put("add", add).put("plan", plan)
                .put("header", cipher.encrypt(prefix + "head/" + (rev + 1), header.toString()))
            finalRev = api.post("commit", commit).getLong("rev")
            require(finalRev == rev + 1)
        }
        profile.put("base", merged.hashes()).put("rev", finalRev).put("epoch", epoch).put("keyHash", keyHash)
        return Exchange(result, conflicts, remote.size)
    }
}

// Preserve opaque reminder IDs so edits do not send a second early reminder.
internal fun syncAlarms(header: JSONObject, data: DiaryData, now: Long): JSONArray {
    val old = header.getJSONObject("alarms")
    val alarms = JSONObject()
    val plan = JSONArray()
    val zone = ZoneId.of(header.getString("zone"))
    val lead = header.getInt("lead").also { require(it in 1..2) }
    fun add(key: String, at: Long, group: String) {
        val alarm = old.optJSONObject(key) ?: JSONObject().put("id", syncId())
            .put("at", maxOf(now + 5000, at)).put("group", group)
        alarms.put(key, alarm)
        if (alarm.getLong("at") > now) plan.put(alarm)
    }
    for (task in data.entries) {
        if (task.done || task.time.isBlank() || task.kind != EntryKind.TASK) continue
        val at = LocalDateTime.parse(task.date.toString() + "T" + task.time).atZone(zone).toInstant().toEpochMilli()
        if (at <= now) continue
        val key = "entries/" + task.id + "/" + at
        if (at > now + 7000) add(key + "/early", at - lead * 3600000L, "tasks")
        add(key + "/start", at, "tasks")
    }
    if (data.media.any { it.status != MediaStatus.DONE }) {
        val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
        var sat = today.plusDays((13L - today.dayOfWeek.value) % 7)
        fun weekend() = sat.atTime(11, 0).atZone(zone).toInstant().toEpochMilli()
        if (weekend() <= now) sat = sat.plusWeeks(1)
        repeat(52) {
            val at = weekend()
            add("sat/" + at, at, "weekend")
            sat = sat.plusWeeks(1)
        }
    }
    if (plan.length() > 2000) throw SyncFailure("В расписании больше 2 000 напоминаний.")
    header.put("alarms", alarms)
    return plan
}
