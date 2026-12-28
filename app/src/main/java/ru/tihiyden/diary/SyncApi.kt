package ru.tihiyden.diary

import org.json.JSONObject
import java.net.URI
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal class SyncFailure(val explanation: String, val status: Int = 0) : Exception(explanation)
internal fun syncOrigin(text: String): String {
    val origin = text.trim().trimEnd('/').lowercase()
    val uri = runCatching { URI(if ("://" in origin) origin else "https://" + origin) }.getOrNull()
    val host = uri?.host
    if (host == null || uri.scheme != "https" || uri.toString() != "https://" + host ||
        !host.contains('.') || !host.matches(Regex("[a-z0-9.-]{3,253}")))
        throw SyncFailure("Укажите только имя сервера с HTTPS, без пути и номера порта.")
    return uri.toString()
}

internal fun interface SyncTransport {
    fun post(path: String, body: JSONObject): JSONObject
}

internal class SyncHttp(address: String) : SyncTransport {
    private val origin = syncOrigin(address)
    private var cookie: String? = null

    override fun post(path: String, body: JSONObject): JSONObject {
        val conn = URL(origin + "/api/v2/" + path).openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.connectTimeout = 8000
            conn.readTimeout = if (path == "pull" || path == "commit") 60000 else 15000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Origin", origin)
            cookie?.let { conn.setRequestProperty("Cookie", it) }
            val payload = body.toString().toByteArray()
            conn.setFixedLengthStreamingMode(payload.size)
            conn.outputStream.use { it.write(payload) }
            val status = conn.responseCode
            if (status != 200) throw SyncFailure(when (status) {
                401 -> "Сеанс истёк. Повторите синхронизацию."
                403 -> "Нет доступа. Проверьте адрес и список «Мои устройства» в веб-версии."
                404 -> "Сервер не поддерживает подключение Android. Проверьте адрес и версию."
                409 -> "Дневник изменился во время обмена. Повторите синхронизацию."
                410 -> "Код истёк. Отмените подключение и получите новый код."
                413 -> "Слишком большой объём данных. Записи остались на телефоне."
                429 -> "Слишком много запросов. Повторите через минуту."
                else -> "Сервер временно недоступен. Повторите позднее."
            }, status)
            conn.getHeaderField("Set-Cookie")?.substringBefore(';')?.let {
                require(it.matches(Regex("__Host-td=[a-f0-9]{64}")))
                cookie = it
            }
            // Bound heap usage before parsing untrusted JSON on a phone.
            val limit = if (path == "pull") minOf(Runtime.getRuntime().maxMemory() / 12, 48L * 1024 * 1024) else 65536L
            val result = conn.inputStream.reader(Charsets.UTF_8).use { input ->
                val tmp = CharArray(16384)
                buildString {
                    while (true) {
                        val n = input.read(tmp)
                        if (n < 0) break
                        if (length + n > limit) throw SyncFailure("Дневник слишком большой для памяти телефона. Записи не изменены.")
                        append(tmp, 0, n)
                    }
                }
            }
            return JSONObject(result)
        } finally { conn.disconnect() }
    }
}

internal fun authenticate(api: SyncTransport, keys: SyncKeys, profile: JSONObject, pair: Boolean): JSONObject {
    val mode = if (pair) "pair" else "login"
    val pub = profile.getString("pub")
    val signing = profile.getString("signing")
    val request = JSONObject().put("mode", mode)
    if (pair) request.put("pub", pub).put("signing", signing) else request.put("device", profile.getString("id"))
    val challenge = api.post("android-challenge", request)
    val id = challenge.getString("id")
    val nonce = challenge.getString("nonce")
    require(id.matches(Regex("[a-f0-9]{32}")) && nonce.matches(Regex("[a-f0-9]{64}")))
    if (pair) profile.put("id", id) else require(profile.getString("id") == id)
    val signature = keys.sign(listOf("tihiy-den/v2/android", profile.getString("origin"), mode, id, pub, signing, nonce)
        .joinToString("\n"))
    val result = api.post("android-auth", JSONObject().put("ticket", challenge.getString("ticket")).put("signature", signature))
    if (pair) {
        val code = result.getString("code")
        require(code.matches(Regex("[a-f0-9]{16}")))
        profile.put("code", code).put("poll", result.getString("poll"))
            .put("expires", System.currentTimeMillis() + 600000)
    } else {
        require(result.getString("owner") == profile.getString("owner"))
    }
    return result
}

internal fun fingerprint(p: JSONObject) = ("tihiy-den/v2/pair/" + p.getString("id") + "/" + p.getString("pub"))
    .hash().take(12).uppercase().chunked(4).joinToString(" ")
