package ru.tihiyden.diary

import android.app.Application
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.IOException
import javax.net.ssl.SSLException

internal data class SyncState(
    val ready: Boolean = false,
    val busy: Boolean = false,
    val address: String = "",
    val code: String = "",
    val check: String = "",
    val connected: Boolean = false,
    val remoteCount: Int? = null,
    val last: Long = 0,
    val auto: Boolean = true,
    val error: String? = null,
    val conflicts: Int = 0,
    val broken: Boolean = false,
    val pending: Boolean = false,
)

internal class DiarySync(
    private val app: Application,
    private val scope: CoroutineScope,
    private val store: DiaryStore,
    private val mutex: Mutex,
    private val data: MutableStateFlow<DiaryData>,
    private val notification: MutableStateFlow<String?>,
) {
    private val keys = SyncKeys()
    private val current = MutableStateFlow(SyncState())
    val state = current.asStateFlow()
    private var debounce: Job? = null

    init {
        scope.launch {
            current.value = try {
                withContext(Dispatchers.IO) {
                    val box = mutex.withLock { store.syncBox() }
                    if (box == null) SyncState(ready = true) else describe(keys.restore(box))
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                SyncState(ready = true, broken = true, error = "Не удалось открыть ключ подключения. Отключите синхронизацию и свяжите устройство заново.")
            }
        }
    }

    private fun describe(p: JSONObject) = SyncState(
        ready = true, address = p.getString("origin"), code = p.optString("code", ""),
        check = if (p.has("code")) fingerprint(p) else "",
        connected = p.has("rev"), auto = p.optBoolean("auto", true),
        remoteCount = if (p.has("count")) p.getInt("count") else null,
        last = p.optLong("last", 0), conflicts = p.optInt("conflicts", 0),
    )

    private suspend fun profile() = keys.restore(mutex.withLock { requireNotNull(store.syncBox()) })
    private suspend fun persist(p: JSONObject): SyncState {
        val box = keys.protect(p)
        mutex.withLock { store.applySync(box) }
        return describe(p)
    }

    private fun run(action: suspend () -> SyncState) {
        if (!current.value.ready || current.value.busy) return
        current.value = current.value.copy(busy = true, error = null)
        scope.launch {
            try {
                val result = withContext(Dispatchers.IO) { action() }
                current.value = result
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                val message = when (e) {
                    is SyncFailure -> e.explanation
                    is SSLException -> "Не удалось проверить сертификат. Проверьте адрес и дату на телефоне."
                    is java.net.UnknownHostException -> "Не удалось найти сервер. Проверьте его имя и подключение к домашнему Wi-Fi."
                    is IOException -> "Нет связи с сервером. Проверьте домашний Wi-Fi. Записи сохранены на телефоне."
                    else -> "Не удалось проверить данные или ключи. Записи на телефоне сохранены."
                }
                current.value = current.value.copy(busy = false, error = message)
            }
        }
    }

    fun begin(address: String) = run {
        val origin = syncOrigin(address)
        check(mutex.withLock { store.syncBox() == null })
        val p = keys.create(origin)
        authenticate(SyncHttp(origin), keys, p, true)
        persist(p)
    }

    fun checkPair() = run {
        val p = profile()
        val api = SyncHttp(p.getString("origin"))
        if (p.has("code")) {
            if (System.currentTimeMillis() > p.getLong("expires"))
                throw SyncFailure("Код истёк. Отмените подключение и запросите новый код.")
            val reply = api.post("poll", JSONObject().put("poll", p.getString("poll")))
            if (reply.optBoolean("waiting", false)) return@run describe(p)
            p.put("owner", reply.getString("owner"))
            p.remove("code")
            p.remove("poll")
            p.remove("expires")
            current.value = persist(p).copy(busy = true)
        }
        authenticate(api, keys, p, false)
        val count = SyncVault(api, p).exchange(DiaryData(), preview = true).remoteCount
        persist(p.put("count", count))
    }

    fun sync(acceptMerge: Boolean = false) = run {
        val p = profile()
        require(p.has("rev") || acceptMerge && p.has("count"))
        val before = mutex.withLock { store.read() }
        val api = SyncHttp(p.getString("origin"))
        authenticate(api, keys, p, false)
        val vault = SyncVault(api, p)
        val result = try { vault.exchange(before) } catch (e: SyncFailure) {
            if (e.status != 409) throw e
            vault.exchange(before)
        }
        p.remove("count")
        p.put("last", System.currentTimeMillis())
        if (result.conflicts > 0) p.put("conflicts", result.conflicts)
        val box = keys.protect(p)
        mutex.withLock {
            if (before != store.read()) throw SyncFailure("Во время обмена появились записи. Повторите синхронизацию.")
            val changed = result.data?.takeIf { it != before }
            val updated = store.applySync(box, changed)
            if (updated != null) {
                data.value = updated
                ReminderScheduler.refresh(app)
            }
        }
        if (result.conflicts > 0) notification.value = "Сохранены расходящиеся изменения. Проверьте раздел «Синхронизация»."
        describe(p)
    }

    fun setAuto(on: Boolean) = run {
        persist(profile().put("auto", on)).copy(pending = current.value.pending)
    }

    fun acknowledge() = run {
        persist(profile().put("conflicts", 0)).copy(pending = current.value.pending)
    }

    fun forget() = run {
        mutex.withLock { store.applySync(null) }
        keys.clear()
        SyncState(ready = true)
    }

    fun autoSync() {
        val s = current.value
        if (s.connected && s.auto && !s.busy) sync()
    }

    fun changed() {
        if (!current.value.connected) return
        current.value = current.value.copy(pending = true)
        debounce?.cancel()
        debounce = scope.launch { delay(2200); autoSync() }
    }
}
