package ru.tihiyden.diary

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.isActive
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

internal val WinterBerry = Color(0xffac3343)
private val Pine = Color(0xff0c504a)
private val Gold = Color(0xffffdc99)
private val Snow = Color(0xfff1fbff)
private val Night = Color(0xff123249)

@Composable
internal fun WinterQuote(quote: CalendarQuote, today: LocalDate) {
    Box(
        Modifier.fillMaxWidth().heightIn(min = 132.dp).clip(RoundedCornerShape(24.dp))
            .background(Brush.horizontalGradient(listOf(Night, Color(0xff204964), Color(0xff326586)))),
        contentAlignment = Alignment.CenterStart,
    ) {
        Canvas(Modifier.matchParentSize().graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }) {
            val scale = minOf(size.width * .45f / 158f, size.height / 136f)
            translate(size.width - 158 * scale, size.height - 136 * scale) {
                scale(scale, pivot = Offset.Zero) { village() }
            }
        }
        Snowfall(Modifier.matchParentSize())
        Column(Modifier.fillMaxWidth(.58f).padding(start = 18.dp, top = 14.dp, bottom = 16.dp)) {
            Text("Цитата дня · " + today.format(DateTimeFormatter.ofPattern("d MMMM", Russian)),
                color = Gold, style = MaterialTheme.typography.labelSmall)
            Text("«${quote.text}»", Modifier.padding(top = 6.dp), color = Color(0xfffff9ed),
                fontFamily = FontFamily.Serif, style = MaterialTheme.typography.bodyLarge)
            if (quote.author.isNotBlank()) {
                Text(quote.author, Modifier.padding(top = 6.dp), color = Gold, style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}

// Read the animation only in this drawing layer. The illustration and quote stay static.
@Composable
private fun Snowfall(modifier: Modifier) {
    val flakes = remember {
        val random = Random(31)
        List(44) { Offset(random.nextFloat(), random.nextFloat()) }
    }
    var phase by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) {
        val motion = coroutineContext[MotionDurationScale]
        snapshotFlow { motion?.scaleFactor ?: 1f }.collectLatest { scale ->
            if (scale <= 0f) return@collectLatest
            var last = withFrameMillis { it }
            while (isActive) {
                // Slow snow needs at most 20 frames per second, even on a 120 Hz screen.
                delay(50)
                val now = withFrameMillis { it }
                phase = (phase + (now - last).coerceIn(0L, 150L) / (16000f * scale)) % 1f
                last = now
            }
        }
    }
    Canvas(modifier.graphicsLayer()) {
        val t = phase
        flakes.forEachIndexed { index, flake ->
            val x = flake.x * size.width + 3.dp.toPx() * sin(t * 6.283f + index)
            val y = ((flake.y + t * (1 + index % 2)) % 1f) * size.height
            val alpha = if (flake.x < .59f) .13f else .72f
            drawCircle(Snow.copy(alpha = alpha), (.55f + index % 3 * .32f).dp.toPx(), Offset(x, y))
        }
    }
}

private fun DrawScope.shape(color: Color, outline: Path.() -> Unit) =
    drawPath(Path().apply(outline).apply { close() }, color)

private fun DrawScope.glow(point: Offset, radius: Float, color: Color) {
    drawCircle(Brush.radialGradient(listOf(color, color.copy(alpha = 0f)), point, radius), radius, point)
}

private fun DrawScope.star(x: Float, y: Float, r: Float, points: Int = 4) {
    shape(Gold) {
        moveTo(x, y - r)
        for (i in 1 until points * 2) {
            val angle = i * Math.PI / points
            val radius = if (i % 2 == 0) r else r * .42f
            lineTo(x + radius * sin(angle).toFloat(), y - radius * cos(angle).toFloat())
        }
    }
}

// Fixed coordinates keep the house and tree in proportion when the quote spans more lines.
private fun DrawScope.village() {
    val moon = Offset(47f, 32f)
    glow(moon, 47f, Color(0x88ffeab3))
    drawCircle(Color(0xfffff1cb), 12f, moon)
    star(15f, 54f, 2.8f)
    star(78f, 10f, 2f)
    star(142f, 37f, 3f)
    for (i in 0..13) {
        val x = i * 12f + 6
        val h = 22f + (i * 17 % 36)
        shape(Color(0xff477696)) {
            moveTo(x - 15, 108f)
            lineTo(x - 6, 108f - h * .43f)
            lineTo(x - 10, 108f - h * .38f)
            lineTo(x, 108f - h)
            lineTo(x + 10, 108f - h * .38f)
            lineTo(x + 6, 108f - h * .43f)
            lineTo(x + 15, 108f)
        }
    }
    shape(Color(0xffbbdbea)) {
        moveTo(0f, 120f)
        cubicTo(36f, 62f, 100f, 112f, 158f, 75f)
        lineTo(158f, 136f); lineTo(0f, 136f)
    }
    translate(22f, 69f) {
        drawRect(Color(0xff833d34), Offset(31f, -6f), Size(6f, 17f))
        drawRoundRect(Snow, Offset(30f, -7f), Size(8f, 3f), CornerRadius(1f))
        drawRect(Color(0xff833d34), Offset(4f, 12f), Size(38f, 25f))
        shape(Color(0xffbb5841)) {
            moveTo(4f, 37f); lineTo(4f, 12f); lineTo(16f, 0f); lineTo(28f, 12f); lineTo(28f, 37f)
        }
        shape(Color(0xffc7e4f4)) {
            moveTo(16f, 0f); lineTo(34f, 0f); lineTo(47f, 15f); lineTo(29f, 15f)
        }
        drawPath(Path().apply {
            moveTo(0f, 15f); lineTo(16f, -1f); lineTo(31f, 15f)
        }, Snow, style = Stroke(4f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        for (x in listOf(16f, 35f)) {
            glow(Offset(x, 22f), 13f, Color(0xccffaf4b))
            drawRoundRect(Gold, Offset(x - 4, 17f), Size(8f, 10f), CornerRadius(1f))
            drawLine(WinterBerry, Offset(x, 17f), Offset(x, 27f), 1f)
            drawLine(WinterBerry, Offset(x - 4, 22f), Offset(x + 4, 22f), 1f)
        }
    }
    shape(Color(0xffdef2fc)) {
        moveTo(0f, 124f); cubicTo(43f, 75f, 85f, 120f, 158f, 89f)
        lineTo(158f, 136f); lineTo(0f, 136f)
    }
    translate(108f, 20f) { christmasTree() }
    shape(Snow) {
        moveTo(0f, 123f); cubicTo(40f, 94f, 96f, 145f, 158f, 103f)
        lineTo(158f, 136f); lineTo(0f, 136f)
    }
    translate(70f, 100f) { scale(.56f, pivot = Offset.Zero) { present(WinterBerry, Gold) } }
    translate(87f, 108f) { scale(.45f, pivot = Offset.Zero) { present(Color(0xffdf982e), Snow) } }
    // Fade only the scenery into the sky, including the leftmost trees.
    drawRect(Brush.horizontalGradient(listOf(Color.Transparent, Color.Black), 0f, 36f),
        topLeft = Offset(-20f, -16f), size = Size(56f, 156f), blendMode = BlendMode.DstIn)
}

private fun DrawScope.christmasTree() {
    drawRect(Color(0xff623934), Offset(-4f, 80f), Size(8f, 19f))
    for (i in 3 downTo 0) {
        val y = i * 18f
        val w = 17f + i * 8
        shape(if (i % 2 == 0) Pine else Color(0xff0b4142)) {
            moveTo(0f, y)
            quadraticTo(w * .5f, y + 24, w, y + 32)
            quadraticTo(0f, y + 45, -w, y + 32)
            quadraticTo(-w * .5f, y + 24, 0f, y)
        }
        drawPath(Path().apply {
            moveTo(-w + 1, y + 31)
            quadraticTo(0f, y + 43, w - 1, y + 31)
        }, Color(0xffa3d8d6), style = Stroke(2.6f, cap = StrokeCap.Round))
        for (j in -i - 1..i + 1) {
            val u = j.toFloat() / (i + 1)
            val point = Offset(w * u * .73f, y + 30 - u * u * 6)
            if ((j + i) % 2 == 0) {
                glow(point, 5f, Color(0xbbffcd4b))
                drawCircle(Gold, 1.65f, point)
            } else {
                drawCircle(Color(0xffed5548), 2.45f, point)
                drawCircle(Snow.copy(alpha = .8f), .65f, point - Offset(.7f, .8f))
            }
        }
    }
    glow(Offset.Zero, 15f, Color(0x99ffce67))
    star(0f, 0f, 9.5f, 5)
}

private fun DrawScope.sprig() {
    drawLine(Pine, Offset.Zero, Offset(41f, 0f), 1.6f)
    for (i in 0..11) {
        val x = i * 3f
        val h = 7f - i * .38f
        for (side in listOf(-1f, 1f)) {
            drawLine(if (i % 3 == 0) Color(0xff448471) else Pine,
                Offset(x, 0f), Offset(x + 8, side * h), 1.55f, StrokeCap.Round)
        }
    }
}

@Composable
internal fun WinterBranch() {
    Canvas(Modifier.size(104.dp, 50.dp)) {
        scale(size.width / 104f, pivot = Offset.Zero) {
            for ((x, y, color) in listOf(Triple(22f, 28f, WinterBerry), Triple(47f, 37f, Pine), Triple(71f, 26f, Color(0xffd69a36)))) {
                drawLine(Color(0xffb38941), Offset(x, 8f), Offset(x, y), 1f)
                drawRect(Color(0xffb38941), Offset(x - 2, y - 10), Size(4f, 4f))
                drawCircle(color, 7.5f, Offset(x, y))
                drawCircle(Snow.copy(alpha = .62f), 1.6f, Offset(x - 3, y - 3))
                drawArc(Gold, 30f, 120f, false, Offset(x - 7, y - 5), Size(14f, 8f), style = Stroke(1.3f))
            }
            translate(4f, 7f) { rotate(10f, pivot = Offset.Zero) { sprig() } }
            translate(42f, 13f) { rotate(-11f, pivot = Offset.Zero) { sprig() } }
            translate(63f, 9f) { rotate(-6f, pivot = Offset.Zero) { sprig() } }
        }
    }
}

private fun DrawScope.present(box: Color, ribbon: Color) {
    drawRoundRect(box, Offset(1f, 0f), Size(35f, 31f), CornerRadius(3f))
    drawRoundRect(lerp(box, Color.White, .12f), Offset.Zero, Size(37f, 8f), CornerRadius(2f))
    drawRect(ribbon, Offset(16f, 0f), Size(5f, 31f))
    for (side in listOf(-1f, 1f)) {
        drawPath(Path().apply {
            moveTo(18.5f, 0f)
            cubicTo(18 + side * 4, -15f, 18 + side * 21, -6f, 18.5f, 0f)
        }, ribbon, style = Stroke(2.8f))
    }
}

@Composable
internal fun WinterGifts() {
    Canvas(Modifier.size(140.dp, 68.dp)) {
        scale(size.width / 140, pivot = Offset.Zero) {
            drawOval(Color(0xffcee2e9), Offset(5f, 51f), Size(130f, 16f))
            translate(42f, 55f) { rotate(-150f, pivot = Offset.Zero) { sprig() } }
            translate(98f, 55f) { rotate(-30f, pivot = Offset.Zero) { sprig() } }
            translate(33f, 18f) { scale(1.23f, pivot = Offset.Zero) { present(Pine, Color(0xffe6ac4f)) } }
            translate(72f, 31f) { present(WinterBerry, Gold) }
            translate(50f, 44f) { scale(.62f, pivot = Offset.Zero) { present(Color(0xffe0a03e), Snow) } }
        }
    }
}
