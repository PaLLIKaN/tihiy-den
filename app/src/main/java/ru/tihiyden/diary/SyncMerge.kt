package ru.tihiyden.diary

import org.json.JSONArray
import org.json.JSONObject

internal typealias SyncRows = Map<String, JSONObject>
private val groups = listOf("entries", "thoughts", "media")

internal fun DiaryData.rows(): SyncRows {
    val doc = BackupCodec.document(this)
    return buildMap {
        for (group in groups) {
            val rows = doc.getJSONArray(group)
            for (i in 0 until rows.length()) {
                val row = rows.getJSONObject(i)
                put(group + "/" + row.getString("id"), row)
            }
        }
    }
}

internal fun SyncRows.diary(): DiaryData {
    val doc = JSONObject()
    groups.forEach { doc.put(it, JSONArray()) }
    for ((slot, row) in this) {
        val group = slot.substringBefore('/')
        require(slot == group + "/" + row.getString("id"))
        doc.getJSONArray(group).put(row)
    }
    return BackupCodec.records(doc)
}

internal fun JSONObject.rowHash(): String {
    val canonical = JSONArray()
    keys().asSequence().sorted().forEach { canonical.put(it).put(get(it)) }
    return canonical.toString().hash()
}

internal fun SyncRows.hashes() = JSONObject().also { out -> forEach { (k, row) -> out.put(k, row.rowHash()) } }
internal data class Combined(val rows: SyncRows, val conflicts: Int)

// A missing row means deletion only if it was present at the previous successful exchange.
// Distinct concurrent edits survive as two records. A retry reuses the same copy ID.
internal fun combineRows(base: JSONObject, local: SyncRows, remote: SyncRows): Combined {
    val rows = remote.toMutableMap()
    var conflicts = 0
    for (slot in local.keys + remote.keys) {
        val before = if (base.has(slot)) base.getString(slot) else null
        val phone = local[slot]
        val server = remote[slot]
        val mine = phone?.rowHash()
        val theirs = server?.rowHash()
        when {
            mine == theirs || mine == before -> Unit
            theirs == before -> if (phone == null) rows.remove(slot) else rows[slot] = phone
            phone == null -> conflicts++ // retain an edit despite a concurrent deletion
            server == null -> { rows[slot] = phone; conflicts++ }
            else -> {
                conflicts++
                val copy = JSONObject(phone.toString())
                val id = ("td/v2/copy/" + slot + "/" + mine).hash().take(32)
                val target = slot.substringBefore('/') + "/" + id
                copy.put("id", id).put("title", (phone.getString("title").ifBlank { "Заметка" }) + " (копия с телефона)")
                if (!rows.containsKey(target) && !local.containsKey(target)) rows[target] = copy
            }
        }
    }
    return Combined(rows, conflicts)
}
