package io.basdhaweio.forge

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.net.Uri
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

// Home-screen widget: the streak and the day's count; a glass that fills with today's water, the week as a bar per day
// with an arrow against last week, and the day's other quests as round icons; then a ring per weekly goal. The page
// sends a summary after every change (MainActivity.Bridge.widget), so the widget is drawn from what's stored here — no
// network. The system also asks for a redraw every 30 minutes, which turns yesterday's numbers into a fresh day after
// midnight; a running fast's clock is a Chronometer, so it keeps counting on its own. Nothing here writes Forge's
// data: every tap opens the app on an action URL (#/do/water, #/do/task/<id>, #/do/goal/<id>) and the page does the
// logging.
class ForgeWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        render(context)
    }

    // No onAppWidgetOptionsChanged: some launchers (Samsung) fire it after every redraw, and redrawing in response
    // made the Library widget blink. The layout is the same at any size anyway.

    companion object {
        fun render(ctx: Context) {
            val mgr = AppWidgetManager.getInstance(ctx)
            val ids = mgr.getAppWidgetIds(ComponentName(ctx, ForgeWidget::class.java))
            if (ids.isEmpty()) return
            val views = build(ctx, WidgetData.load(ctx))
            for (id in ids) mgr.updateAppWidget(id, views)
        }

        private val DAY_IDS = intArrayOf(R.id.d0, R.id.d1, R.id.d2, R.id.d3, R.id.d4, R.id.d5, R.id.d6)

        private fun build(ctx: Context, s: JSONObject?): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_forge)
            v.setOnClickPendingIntent(R.id.summary, open(ctx, 1, "#/"))
            v.setOnClickPendingIntent(R.id.hint, open(ctx, 1, "#/"))
            v.setOnClickPendingIntent(R.id.chart_box, open(ctx, 1, "#/"))
            v.setOnClickPendingIntent(R.id.btn_log, open(ctx, 5, "#/do/log"))
            v.setOnClickPendingIntent(R.id.fast_row, open(ctx, 4, "#/fuel"))
            v.setOnClickPendingIntent(R.id.glass_box, open(ctx, 2, "#/do/water"))
            v.removeAllViews(R.id.dots)
            v.removeAllViews(R.id.rings)

            // No summary yet, or one from a page that predates the quests list: the hint stands in until Forge is opened.
            val tasks = s?.optJSONArray("tasks")
            if (s == null || tasks == null || tasks.length() == 0) {
                if (s != null) v.setTextViewText(R.id.streak, "🔥 " + s.optInt("streak"))
                v.setTextViewText(R.id.count, "")
                v.setViewVisibility(R.id.hint, View.VISIBLE)
                v.setViewVisibility(R.id.body, View.GONE)
                v.setViewVisibility(R.id.rings, View.GONE)
                v.setViewVisibility(R.id.fast_row, View.GONE)
                return v
            }

            val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            val fresh = s.optString("date") == today   // a summary from yesterday shows a fresh day: nothing done yet
            // The week's numbers hold until the week turns (Monday), then the bars and rings start again from nothing.
            val sameWeek = fresh || today <= s.optString("weekEnd")
            val dp = ctx.resources.displayMetrics.density

            val freezes = s.optInt("freezes")
            v.setTextViewText(R.id.streak, "🔥 " + s.optInt("streak") + (if (freezes > 0) "  " + "❄".repeat(freezes) else ""))

            // The glass: today's water against the target. A tap adds the usual cup.
            val water = s.optJSONObject("water")
            val waterPct = if (fresh && water != null) water.optDouble("pct", 0.0).toFloat() else 0f
            v.setImageViewBitmap(R.id.glass, glass(ctx, dp, waterPct))
            v.setTextViewText(R.id.glass_text, if (water == null) "" else if (fresh) water.optString("text") else water.optString("empty"))

            // The week: a bar per day, today's in the accent colour, and the arrow against last week.
            val todayIx = (Calendar.getInstance().get(Calendar.DAY_OF_WEEK) + 5) % 7   // Monday 0 … Sunday 6
            val sent = s.optJSONArray("bars")
            val xp = FloatArray(7) { i -> if (sameWeek && sent != null) sent.optDouble(i, 0.0).toFloat() else 0f }
            if (!fresh) xp[todayIx] = 0f   // the summary is from an earlier day, so today has nothing yet
            v.setImageViewBitmap(R.id.bars, bars(ctx, dp, xp, todayIx))
            for (i in 0 until 7) v.setTextColor(DAY_IDS[i], ctx.getColor(if (i == todayIx) R.color.widget_accent2 else R.color.widget_muted))
            val trend = if (sameWeek && fresh && !s.isNull("trend")) s.optDouble("trend", Double.NaN) else Double.NaN
            if (trend.isNaN()) {
                v.setTextViewText(R.id.trend, "")
            } else {
                val pct = Math.round(Math.abs(trend) * 100).toInt()
                v.setTextViewText(R.id.trend, if (pct == 0) "＝" else (if (trend > 0) "▲ " else "▼ ") + pct + "%")
                v.setTextColor(R.id.trend, ctx.getColor(if (trend > 0 && pct > 0) R.color.widget_green else R.color.widget_muted))
            }

            // The day's quests. Water is the glass; the others are round icons beside the chart (room for four).
            val n = tasks.length()
            var done = 0
            var dots = 0
            for (i in 0 until n) {
                val t = tasks.optJSONObject(i) ?: continue
                val isDone = fresh && t.optBoolean("done")
                if (isDone) done++
                if (t.optString("kind") == "water" || dots >= 4) continue
                dots++
                val dot = RemoteViews(ctx.packageName, R.layout.widget_dot)
                dot.setTextViewText(R.id.icon, t.optString("icon"))
                if (isDone) {
                    dot.setInt(R.id.icon, "setBackgroundResource", R.drawable.widget_dot_done)
                    dot.setViewVisibility(R.id.tick, View.VISIBLE)
                }
                // A tap does the quest; one that's done just opens Today.
                dot.setOnClickPendingIntent(R.id.tile, open(ctx, 10 + i, if (isDone) "#/" else "#/do/task/" + Uri.encode(t.optString("id"))))
                v.addView(R.id.dots, dot)
            }

            // The weekly goals: an icon in a ring that closes as the goal is met. A tap logs one of that kind.
            val goals = s.optJSONArray("goals")
            val ng = minOf(goals?.length() ?: 0, 8)
            for (i in 0 until ng) {
                val g = goals?.optJSONObject(i) ?: continue
                val met = sameWeek && g.optBoolean("met")
                val item = RemoteViews(ctx.packageName, R.layout.widget_ring)
                item.setTextViewText(R.id.icon, g.optString("icon"))
                item.setImageViewBitmap(R.id.ring, ring(ctx, dp, if (met) 1f else if (sameWeek) g.optDouble("pct", 0.0).toFloat() else 0f, met))
                item.setOnClickPendingIntent(R.id.tile, open(ctx, 20 + i, if (met) "#/" else "#/do/goal/" + Uri.encode(g.optString("id"))))
                v.addView(R.id.rings, item)
            }
            v.setViewVisibility(R.id.hint, View.GONE)
            v.setViewVisibility(R.id.body, View.VISIBLE)
            v.setViewVisibility(R.id.rings, if (ng > 0) View.VISIBLE else View.GONE)

            // A running fast: its clock sits in the header (tap for Fuel) and the count shortens to make room.
            val fast = s.optJSONObject("fast")
            val fasting = fast != null && fast.has("start")
            if (fast != null && fasting) {
                val base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - fast.optLong("start"))
                v.setChronometer(R.id.fast_clock, base, null, true)
                v.setViewVisibility(R.id.fast_row, View.VISIBLE)
            } else {
                v.setChronometer(R.id.fast_clock, SystemClock.elapsedRealtime(), null, false)
                v.setViewVisibility(R.id.fast_row, View.GONE)
            }
            v.setTextViewText(R.id.count, if (fasting) "$done/$n" else if (done >= n) "All $n done today" else "$done of $n today")
            return v
        }

        // ----- the pictures: drawn here because a widget can only show views and bitmaps -----

        // A tumbler, wider at the top, with water up to pct of its height and a small wave on the surface.
        private fun glass(ctx: Context, dp: Float, pct: Float): Bitmap {
            val w = 46 * dp
            val h = 56 * dp
            val bmp = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            val m = 2 * dp       // room for the outline
            val inset = 6 * dp   // how much narrower the base is, each side
            val r = 4 * dp
            val shape = Path()
            shape.moveTo(m, m)
            shape.lineTo(w - m, m)
            shape.lineTo(w - m - inset, h - m - r)
            shape.quadTo(w - m - inset, h - m, w - m - inset - r, h - m)
            shape.lineTo(m + inset + r, h - m)
            shape.quadTo(m + inset, h - m, m + inset, h - m - r)
            shape.close()
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            c.save()
            c.clipPath(shape)
            paint.color = ctx.getColor(R.color.widget_track)
            c.drawRect(0f, 0f, w, h, paint)
            val p = pct.coerceIn(0f, 1f)
            if (p > 0f) {
                val full = p >= 1f
                val top = m + (h - 2 * m) * (1 - p) + (if (full) 0f else 3 * dp)
                val amp = if (full) 0f else 2.5f * dp
                val step = w / 4
                val wave = Path()
                wave.moveTo(0f, top)
                for (i in 0 until 4) wave.quadTo(step * i + step / 2, top + (if (i % 2 == 0) -amp else amp), step * (i + 1), top)
                wave.lineTo(w, h)
                wave.lineTo(0f, h)
                wave.close()
                paint.color = ctx.getColor(R.color.widget_sky)
                c.drawPath(wave, paint)
            }
            c.restore()
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 2 * dp
            paint.strokeJoin = Paint.Join.ROUND
            paint.color = ctx.getColor(R.color.widget_glass)
            c.drawPath(shape, paint)
            return bmp
        }

        // Seven bars, Monday first, as tall as the day's XP against the week's best. A day with nothing is a stub.
        private fun bars(ctx: Context, dp: Float, xp: FloatArray, todayIx: Int): Bitmap {
            val w = 168 * dp
            val h = 44 * dp
            val bmp = Bitmap.createBitmap(w.toInt(), h.toInt(), Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            var max = 1f
            for (x in xp) if (x > max) max = x
            val slot = w / 7
            val gap = 3 * dp
            val r = 3 * dp
            for (i in 0 until 7) {
                val bar = if (xp[i] > 0f) maxOf(h * (xp[i] / max), 5 * dp) else 3 * dp
                paint.color = ctx.getColor(if (xp[i] <= 0f) R.color.widget_track else if (i == todayIx) R.color.widget_accent else R.color.widget_idle)
                c.drawRoundRect(RectF(slot * i + gap, h - bar, slot * (i + 1) - gap, h), r, r, paint)
            }
            return bmp
        }

        // A ring pct of the way round, from the top; gold and closed once the goal is met.
        private fun ring(ctx: Context, dp: Float, pct: Float, met: Boolean): Bitmap {
            val size = 32 * dp
            val bmp = Bitmap.createBitmap(size.toInt(), size.toInt(), Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            val stroke = 3.5f * dp
            val box = RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = stroke
            paint.strokeCap = Paint.Cap.ROUND
            paint.color = ctx.getColor(R.color.widget_track)
            c.drawOval(box, paint)
            val p = pct.coerceIn(0f, 1f)
            if (p > 0f) {
                paint.color = ctx.getColor(if (met) R.color.widget_accent2 else R.color.widget_accent)
                c.drawArc(box, -90f, 360f * p, false, paint)
            }
            return bmp
        }

        private fun open(ctx: Context, code: Int, hash: String): PendingIntent {
            val i = Intent(ctx, MainActivity::class.java)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse(LIVE_URL + hash))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
    }
}

// The last summary the page sent (see js/native.js for its shape).
object WidgetData {
    private const val FILE = "widget"
    private const val KEY = "summary"

    fun save(ctx: Context, json: String) {
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
    }

    fun load(ctx: Context): JSONObject? {
        val raw = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY, null) ?: return null
        return try { JSONObject(raw) } catch (e: Exception) { null }
    }
}
