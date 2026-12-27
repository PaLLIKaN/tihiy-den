package ru.tihiyden.diary

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

const val DEFAULT_ACCENT: Int = -12032176 // #486750
val WINTER_ACCENT = 0xff126159.toInt()

data class Appearance(val winter: Boolean, val accent: Int)

class ThemePreferences(context: Context, name: String = "appearance") {
    private val preferences = context.getSharedPreferences(name, Context.MODE_PRIVATE)
    private fun key(winter: Boolean) = if (winter) "winter_accent" else "accent"
    fun isWinter() = preferences.getBoolean("winter", false)
    fun read(winter: Boolean = isWinter()): Int =
        preferences.getInt(key(winter), if (winter) WINTER_ACCENT else DEFAULT_ACCENT) or (0xff shl 24)
    fun appearance() = isWinter().let { Appearance(it, read(it)) }
    // The view model needs the commit result before it applies the new palette.
    private fun persist(change: SharedPreferences.Editor.() -> Unit) = preferences.edit().apply(change).commit()
    fun save(color: Int, winter: Boolean = isWinter()) = persist { putInt(key(winter), color or (0xff shl 24)) }
    fun setWinter(enabled: Boolean) = persist { putBoolean("winter", enabled) }
}

class ThemeViewModel(application: Application) : AndroidViewModel(application) {
    private val preferences = ThemePreferences(application)
    private val _appearance = MutableStateFlow(preferences.appearance())
    val appearance = _appearance.asStateFlow()
    private val _saving = MutableStateFlow(false)
    val saving = _saving.asStateFlow()
    private val _error = MutableStateFlow(false)
    val error = _error.asStateFlow()
    fun clearError() { _error.value = false }
    fun save(color: Int, onSaved: () -> Unit) = update(onSaved) { preferences.save(color) }
    fun setWinter(enabled: Boolean) = update { preferences.setWinter(enabled) }

    private fun update(onSaved: () -> Unit = {}, write: () -> Boolean) {
        if (_saving.value) return
        _saving.value = true
        viewModelScope.launch {
            try {
                if (withContext(Dispatchers.IO) { write() }) {
                    _appearance.value = preferences.appearance()
                    onSaved()
                } else _error.value = true
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { _error.value = true }
            finally { _saving.value = false }
        }
    }
}

/** The seed stays exact; text and controls receive darker, readable companion tones. */
fun diaryColorScheme(accent: Int, winter: Boolean = false): ColorScheme {
    val seed = Color(accent or (0xff shl 24))
    var primary = seed
    while ((1.05f / (primary.luminance() + .05f)) < 4.6f) primary = lerp(primary, Color.Black, .05f)
    val secondary = if (winter) WinterBerry else lerp(primary, Color(0xff716078), .32f)
    val ink = if (winter) Color(0xff163540) else lerp(primary, Color.Black, .62f)
    val muted = if (winter) Color(0xff435f6b) else lerp(primary, Color(0xff444444), .6f)
    val background = if (winter) Color(0xffedf5f7) else lerp(seed, Color.White, .965f)
    val card = if (winter) Color.White else lerp(seed, Color.White, .99f)
    val container = lerp(seed, if (winter) Color(0xfff0f9fc) else Color.White, .86f)
    val surfaceSeed = if (winter) Color(0xff427187) else seed
    val outlineVariant = lerp(surfaceSeed, Color.White, .78f)
    return lightColorScheme(
        primary = primary, onPrimary = Color.White,
        primaryContainer = container, onPrimaryContainer = ink,
        inversePrimary = lerp(seed, Color.White, .6f),
        secondary = secondary, onSecondary = Color.White,
        secondaryContainer = lerp(secondary, Color.White, .9f), onSecondaryContainer = ink,
        tertiary = secondary, onTertiary = Color.White,
        tertiaryContainer = lerp(secondary, Color.White, .86f), onTertiaryContainer = ink,
        background = background, onBackground = ink,
        surface = background, onSurface = ink,
        surfaceVariant = lerp(surfaceSeed, Color.White, .91f), onSurfaceVariant = muted,
        surfaceTint = primary, inverseSurface = ink, inverseOnSurface = background,
        outline = lerp(primary, Color(0xff666666), .35f), outlineVariant = outlineVariant,
        surfaceBright = card, surfaceDim = lerp(surfaceSeed, Color.White, .86f),
        surfaceContainerLowest = card, surfaceContainerLow = background,
        surfaceContainer = lerp(surfaceSeed, Color.White, .94f),
        surfaceContainerHigh = lerp(surfaceSeed, Color.White, .91f),
        surfaceContainerHighest = lerp(surfaceSeed, Color.White, .88f),
    )
}

data class ThemeActions(
    val accent: Int = DEFAULT_ACCENT,
    val winter: Boolean = false,
    val saving: Boolean = false,
    val save: (Int, () -> Unit) -> Unit = { _, done -> done() },
    val setWinter: (Boolean) -> Unit = {},
)
val LocalThemeActions = staticCompositionLocalOf { ThemeActions() }

@Composable
fun DiaryTheme(actions: ThemeActions = ThemeActions(), content: @Composable () -> Unit) {
    val scheme = remember(actions.accent, actions.winter) { diaryColorScheme(actions.accent, actions.winter) }
    CompositionLocalProvider(LocalThemeActions provides actions) {
        MaterialTheme(
            colorScheme = scheme,
            shapes = Shapes(small = RoundedCornerShape(12.dp), medium = RoundedCornerShape(20.dp), large = RoundedCornerShape(28.dp), extraLarge = RoundedCornerShape(32.dp)),
            content = content,
        )
    }
}

val Ink: Color @Composable get() = MaterialTheme.colorScheme.onSurface
val Sage: Color @Composable get() = MaterialTheme.colorScheme.primary
val Muted: Color @Composable get() = MaterialTheme.colorScheme.onSurfaceVariant
val Paper: Color @Composable get() = MaterialTheme.colorScheme.background
val Lilac: Color @Composable get() = MaterialTheme.colorScheme.secondary
