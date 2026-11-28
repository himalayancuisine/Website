package com.himalayancuisine.tablet

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import org.json.JSONArray
import org.json.JSONObject

/**
 * Draws a ticket from the blocks the website sends (see lib/ticket.js on the website):
 * banner, center, text, row, rule, space. The layout is decided by the website, so it can change without a new app.
 */
object TicketRenderer {
    private const val PAD = 8          // dots of margin left and right
    private const val GAP = 6          // dots between blocks
    private const val FEED = 90        // blank paper at the end, so the cut does not touch the last line

    private fun sizePx(size: String?, width: Int): Float {
        val k = width / 576f
        return k * when (size) { "sm" -> 24f; "lg" -> 38f; "xl" -> 50f; else -> 29f }
    }

    private fun paint(size: String?, bold: Boolean, width: Int, color: Int = Color.BLACK) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = sizePx(size, width)
        typeface = if (bold) Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD) else Typeface.SANS_SERIF
        this.color = color
    }

    private fun layout(text: String, p: TextPaint, w: Int, align: Layout.Alignment = Layout.Alignment.ALIGN_NORMAL): StaticLayout =
        StaticLayout.Builder.obtain(text, 0, text.length, p, w.coerceAtLeast(10)).setAlignment(align).setIncludePad(false).build()

    /** One drawing step, measured first so the picture can be exactly as tall as the ticket. */
    private class Step(val height: Int, val draw: (Canvas, Int) -> Unit)

    private fun steps(blocks: JSONArray, width: Int): List<Step> {
        val inner = width - 2 * PAD
        val out = ArrayList<Step>()
        for (i in 0 until blocks.length()) {
            val b = blocks.optJSONObject(i) ?: continue
            val size = b.optString("size", "md")
            val bold = b.optBoolean("bold", false)
            when (b.optString("t")) {
                "banner" -> {
                    val p = paint("xl", true, width, Color.WHITE)
                    val l = layout(b.optString("text"), p, inner - 16, Layout.Alignment.ALIGN_CENTER)
                    val h = l.height + 24
                    out += Step(h) { c, y ->
                        c.drawRect(0f, y.toFloat(), width.toFloat(), (y + h).toFloat(), Paint().apply { color = Color.BLACK })
                        c.save(); c.translate((PAD + 8).toFloat(), (y + 12).toFloat()); l.draw(c); c.restore()
                    }
                }
                "center", "text" -> {
                    val l = layout(b.optString("text"), paint(size, bold, width), inner,
                        if (b.optString("t") == "center") Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL)
                    out += Step(l.height) { c, y -> c.save(); c.translate(PAD.toFloat(), y.toFloat()); l.draw(c); c.restore() }
                }
                "row" -> {
                    val p = paint(size, bold, width)
                    val right = b.optString("right")
                    val rw = if (right.isEmpty()) 0 else p.measureText(right).toInt() + 12
                    val l = layout(b.optString("left"), p, inner - rw)
                    out += Step(l.height) { c, y ->
                        c.save(); c.translate(PAD.toFloat(), y.toFloat()); l.draw(c); c.restore()
                        if (right.isNotEmpty()) c.drawText(right, (width - PAD).toFloat() - p.measureText(right), y - p.fontMetrics.ascent, p)
                    }
                }
                "rule" -> {
                    val heavy = b.optBoolean("heavy", false)
                    val h = if (heavy) 14 else 12
                    out += Step(h) { c, y ->
                        val p = Paint().apply {
                            color = Color.BLACK; strokeWidth = if (heavy) 4f else 2f
                            if (!heavy) pathEffect = DashPathEffect(floatArrayOf(10f, 6f), 0f)
                        }
                        c.drawLine(PAD.toFloat(), (y + h / 2).toFloat(), (width - PAD).toFloat(), (y + h / 2).toFloat(), p)
                    }
                }
                "space" -> out += Step(b.optInt("h", 10).coerceIn(0, 200)) { _, _ -> }
            }
        }
        return out
    }

    fun render(blocks: JSONArray, width: Int): Bitmap {
        val list = steps(blocks, width)
        val height = list.sumOf { it.height + GAP } + FEED
        val bmp = Bitmap.createBitmap(width, height.coerceAtLeast(50), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.WHITE)
        var y = 0
        for (s in list) { s.draw(c, y); y += s.height + GAP }
        return bmp
    }

    /** A sample ticket for the "Test print" button. */
    fun testTicket(ip: String, paperMm: Int): JSONArray = JSONArray().apply {
        put(JSONObject().put("t", "banner").put("text", "TEST PRINT"))
        put(JSONObject().put("t", "center").put("text", "Himalayan Orders app").put("size", "sm"))
        put(JSONObject().put("t", "space").put("h", 8))
        put(JSONObject().put("t", "text").put("text", "If you can read this, printing works.").put("size", "md").put("bold", true))
        put(JSONObject().put("t", "row").put("left", "Printer").put("right", ip).put("size", "sm"))
        put(JSONObject().put("t", "row").put("left", "Paper").put("right", "$paperMm mm").put("size", "sm"))
        put(JSONObject().put("t", "rule").put("heavy", true))
        put(JSONObject().put("t", "row").put("left", "2 x Chicken Momo").put("right", "$27.98").put("size", "md").put("bold", true))
        put(JSONObject().put("t", "text").put("text", "    Medium spice").put("size", "sm"))
        put(JSONObject().put("t", "rule"))
        put(JSONObject().put("t", "row").put("left", "TOTAL").put("right", "$30.29").put("size", "lg").put("bold", true))
    }
}
