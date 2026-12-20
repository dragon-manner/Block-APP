package com.blockapp.android.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** The faces Pip makes on the native screens. The shared UI has more (components/Pip.tsx). */
enum class PipMood { HAPPY, STERN, WORRIED, SLEEPY }

/**
 * Pip, the sprout from the shared UI (ui/src/components/Pip.tsx), drawn with the same geometry
 * on a 120-unit canvas so the block wall shows the same character as the app.
 *
 * Static on purpose: it pops in once (a finite spring) and then holds still. A looping
 * animation here would be a node whose bounds change forever, which keeps every accessibility
 * service on the phone awake (see ui/Motion.kt), and the wall is shown by Canopy's own service.
 */
@Composable
fun PipArt(mood: PipMood, modifier: Modifier = Modifier, size: Dp = 120.dp) {
    val pop = remember { Animatable(POP_FROM) }
    LaunchedEffect(Unit) { pop.animateTo(1f, spring(dampingRatio = POP_DAMPING, stiffness = POP_STIFFNESS)) }
    Canvas(
        modifier
            .size(size)
            .graphicsLayer {
                scaleX = pop.value
                scaleY = pop.value
                transformOrigin = TransformOrigin(0.5f, 1f)
            },
    ) {
        val k = this.size.minDimension / UNITS
        withTransform({ scale(k, k, Offset.Zero) }) { drawPip(mood) }
    }
}

private fun path(block: Path.() -> Unit) = Path().apply(block)

private fun DrawScope.drawPip(mood: PipMood) {
    drawOval(Color.Black.copy(alpha = 0.28f), Offset(30f, 106.5f), Size(60f, 9f))
    drawOval(Feet, Offset(38f, 100.5f), Size(18f, 9f))
    drawOval(Feet, Offset(64f, 100.5f), Size(18f, 9f))
    rotate(22f, pivot = Offset(21f, 77f)) { drawOval(Arm, Offset(15f, 67f), Size(12f, 20f)) }
    rotate(-22f, pivot = Offset(99f, 77f)) { drawOval(Arm, Offset(93f, 67f), Size(12f, 20f)) }

    drawPath(path { moveTo(60f, 31f); quadraticBezierTo(59f, 22f, 61f, 15f) }, Stem, style = Stroke(3.4f, cap = StrokeCap.Round))
    drawPath(path { moveTo(60f, 21f); cubicTo(52f, 10f, 38f, 9f, 33f, 14f); cubicTo(38f, 23f, 51f, 26f, 60f, 21f); close() }, LeafDark)
    drawPath(path { moveTo(61f, 17f); cubicTo(66f, 5f, 81f, 2f, 88f, 6f); cubicTo(84f, 16f, 71f, 21f, 61f, 17f); close() }, LeafLight)

    drawPath(
        path {
            moveTo(60f, 28f)
            cubicTo(84f, 28f, 100f, 48f, 100f, 72f)
            cubicTo(100f, 94f, 84f, 106f, 60f, 106f)
            cubicTo(36f, 106f, 20f, 94f, 20f, 72f)
            cubicTo(20f, 48f, 36f, 28f, 60f, 28f)
            close()
        },
        Body,
    )
    drawPath(
        path {
            moveTo(23f, 82f)
            cubicTo(29f, 99f, 44f, 106f, 60f, 106f)
            cubicTo(76f, 106f, 91f, 99f, 97f, 82f)
            cubicTo(89f, 96f, 75f, 101f, 60f, 101f)
            cubicTo(45f, 101f, 31f, 96f, 23f, 82f)
            close()
        },
        Color.Black.copy(alpha = 0.11f),
    )
    rotate(-35f, pivot = Offset(41f, 45f)) { drawOval(Color.White.copy(alpha = 0.32f), Offset(32f, 40f), Size(18f, 10f)) }
    drawOval(Cheek.copy(alpha = 0.45f), Offset(28f, 74.4f), Size(12f, 7.2f))
    drawOval(Cheek.copy(alpha = 0.45f), Offset(80f, 74.4f), Size(12f, 7.2f))

    val line = Stroke(3f, cap = StrokeCap.Round)
    if (mood == PipMood.SLEEPY) {
        drawPath(path { moveTo(37f, 66f); quadraticBezierTo(46f, 71f, 55f, 66f) }, Ink, style = line)
        drawPath(path { moveTo(65f, 66f); quadraticBezierTo(74f, 71f, 83f, 66f) }, Ink, style = line)
    } else {
        val down = if (mood == PipMood.WORRIED) 2f else 0f
        drawOval(Color.White, Offset(36.5f, 53f), Size(19f, 22f))
        drawOval(Color.White, Offset(64.5f, 53f), Size(19f, 22f))
        drawCircle(Ink, 6f, Offset(47.5f, 66f + down))
        drawCircle(Ink, 6f, Offset(75.5f, 66f + down))
        drawCircle(Color.White, 2.2f, Offset(50f, 62.5f + down))
        drawCircle(Color.White, 2.2f, Offset(78f, 62.5f + down))
    }
    when (mood) {
        PipMood.STERN -> {
            // Half-lowered lids and brows pointing in: "not now", not angry.
            drawPath(path { moveTo(34f, 50f); lineTo(58f, 50f); lineTo(58f, 61f); lineTo(34f, 56f); close() }, Body)
            drawPath(path { moveTo(62f, 50f); lineTo(86f, 50f); lineTo(86f, 56f); lineTo(62f, 61f); close() }, Body)
            drawLine(Ink, Offset(37f, 48f), Offset(55f, 54f), 2.8f, StrokeCap.Round)
            drawLine(Ink, Offset(65f, 54f), Offset(83f, 48f), 2.8f, StrokeCap.Round)
            drawLine(Ink, Offset(54f, 81f), Offset(66f, 81f), 3f, StrokeCap.Round)
        }
        PipMood.WORRIED -> {
            drawPath(path { moveTo(37f, 52f); quadraticBezierTo(45f, 50f, 53f, 45f) }, Ink, style = Stroke(2.6f, cap = StrokeCap.Round))
            drawPath(path { moveTo(67f, 45f); quadraticBezierTo(75f, 50f, 83f, 52f) }, Ink, style = Stroke(2.6f, cap = StrokeCap.Round))
            drawPath(path { moveTo(51f, 83f); quadraticBezierTo(55.5f, 79f, 60f, 83f); quadraticBezierTo(64.5f, 87f, 69f, 83f) }, Ink, style = line)
        }
        PipMood.SLEEPY -> drawOval(Mouth, Offset(57f, 78.4f), Size(6f, 7.2f))
        PipMood.HAPPY -> drawPath(path { moveTo(52f, 79f); quadraticBezierTo(60f, 87f, 68f, 79f) }, Ink, style = line)
    }
}

private const val UNITS = 120f
private const val POP_FROM = 0.6f

/** Bouncy enough to read as a character arriving, settled in about half a second. */
private const val POP_DAMPING = 0.45f
private const val POP_STIFFNESS = 320f

private val Body = Color(0xFF86CF6A)
private val Arm = Color(0xFF79BA60)
private val Feet = Color(0xFF5FA748)
private val Stem = Color(0xFF4E9A3A)
private val LeafDark = Color(0xFF5DB547)
private val LeafLight = Color(0xFF7DD35E)
private val Ink = Color(0xFF1B2A1F)
private val Cheek = Color(0xFFFF7E95)
private val Mouth = Color(0xFF2A1418)
