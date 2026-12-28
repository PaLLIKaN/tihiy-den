package ru.tihiyden.diary

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
internal fun SyncScreen(data: DiaryData, sync: DiarySync, state: SyncState) {
    var address by rememberSaveable { mutableStateOf("") }
    var disconnect by rememberSaveable { mutableStateOf(false) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val enabled = state.ready && !state.busy
    LaunchedEffect(lifecycle, state.code, state.error) {
        if (state.code.isNotEmpty() && state.error == null) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (isActive) { delay(3000); sync.checkPair() }
        }
    }

    Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLowest, shape = RoundedCornerShape(24.dp)) {
            Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(if (state.connected) Icons.Outlined.CloudDone else Icons.Outlined.Devices, null, tint = Sage)
                    Text(when {
                        state.broken -> "Подключение недоступно"
                        state.connected -> "Связано с дневником"
                        state.code.isNotEmpty() -> "Подтвердите телефон"
                        state.address.isNotEmpty() -> "Телефон подтверждён"
                        else -> "Подключить телефон"
                    }, style = MaterialTheme.typography.titleLarge)
                }
                if (state.address.isNotEmpty()) Text(state.address.removePrefix("https://"), color = Muted)
                if (state.busy && state.code.isEmpty() || !state.ready) LinearProgressIndicator(Modifier.fillMaxWidth())
                state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                when {
                    state.broken -> Unit
                    state.connected -> {
                        val last = DateTimeFormatter.ofPattern("dd.MM.yyyy  HH:mm")
                            .withZone(ZoneId.systemDefault()).format(Instant.ofEpochMilli(state.last))
                        Text("Последний обмен • " + last, style = MaterialTheme.typography.bodyMedium)
                        if (state.pending) Text("Есть изменения на телефоне", color = Sage)
                        Button(onClick = { sync.sync() }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
                            Text("Синхронизировать сейчас")
                        }
                        HorizontalDivider()
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Автоматически", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                            Switch(checked = state.auto, onCheckedChange = sync::setAuto, enabled = enabled)
                        }
                        Text("При открытии, после изменений и раз в минуту, пока дневник открыт. Без сети записи остаются на телефоне.",
                            style = MaterialTheme.typography.bodySmall, color = Muted)
                        if (state.conflicts > 0) {
                            Text("Одновременных правок — " + state.conflicts + ". При разных версиях сохранены обе. При удалении и правке оставлена правка.")
                            TextButton(onClick = sync::acknowledge, enabled = enabled) { Text("Понятно") }
                        }
                    }
                    state.code.isNotEmpty() -> {
                        Text("Откройте «Мои устройства» в веб-версии дневника. Введите код и нажмите «Проверить код».")
                        SelectionContainer {
                            Text(state.code.chunked(4).joinToString(" "), fontFamily = FontFamily.Monospace,
                                style = MaterialTheme.typography.titleLarge, color = Sage)
                        }
                        Text("Сверьте отпечаток на двух экранах", style = MaterialTheme.typography.bodyMedium)
                        Text(state.check, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.titleLarge)
                        Text("Подтверждайте только при совпадении. Код действует 10 минут.", color = Muted)
                        if (state.error == null) Text("Ждём подтверждения…", color = Sage)
                        else OutlinedButton(onClick = sync::checkPair, enabled = enabled) { Text("Проверить ещё раз") }
                    }
                    state.address.isNotEmpty() -> {
                        if (state.remoteCount == null) {
                            OutlinedButton(onClick = sync::checkPair, enabled = enabled) { Text("Проверить дневник") }
                        } else {
                            val count = data.entries.size + data.thoughts.size + data.media.size
                            Text("На телефоне — " + count + ". В дневнике — " + state.remoteCount + ".")
                            Text("Записи с телефона появятся на всех подключённых устройствах. Разные версии одной записи сохранятся отдельно.")
                            Text("После объединения удаление также синхронизируется.", color = Muted)
                            Button(onClick = { sync.sync(true) }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
                                Text("Объединить записи")
                            }
                        }
                    }
                    else -> {
                        Text("Войдите в свой дневник в браузере. Здесь укажите адрес того же сервера.")
                        OutlinedTextField(value = address, onValueChange = { address = it.take(265) },
                            label = { Text("Адрес сервера") }, singleLine = true,
                            placeholder = { Text("https://имя.duckdns.org") }, enabled = enabled,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp))
                        Button(onClick = { sync.begin(address) }, enabled = enabled && address.isNotBlank(),
                            modifier = Modifier.fillMaxWidth()) { Text("Получить код") }
                    }
                }
            }
        }
        Row(Modifier.padding(horizontal = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Outlined.Lock, null, tint = Sage, modifier = Modifier.size(19.dp))
            Text("Сквозное шифрование защищает записи и обложки. Оформление и настройки телефона остаются локальными.",
                color = Muted, style = MaterialTheme.typography.bodyMedium)
        }
        if (state.address.isNotEmpty() || state.broken) {
            TextButton(onClick = { disconnect = true }, enabled = enabled, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                Text(if (state.connected || state.broken) "Отключить синхронизацию" else "Отменить подключение")
            }
        }
        Spacer(Modifier.height(20.dp))
    }
    if (disconnect) AlertDialog(
        onDismissRequest = { disconnect = false },
        title = { Text("Отключить телефон?") },
        text = { Text("Записи останутся на телефоне. Ключи подключения будут удалены. Удалите телефон также в «Моих устройствах» веб-версии, чтобы обновить ключ дневника.") },
        confirmButton = { TextButton(onClick = { disconnect = false; sync.forget() }, enabled = enabled) { Text("Отключить") } },
        dismissButton = { TextButton(onClick = { disconnect = false }) { Text("Назад") } },
    )
}
