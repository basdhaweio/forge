package io.basdhaweio.forge

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// Home-screen widget. The page sends a summary after every change (MainActivity.Bridge.widget), so the widget is drawn
// from what's stored here — no network. The system also asks for a redraw every 30 minutes, which turns yesterday's
// numbers into a fresh day after midnight; a running fast's clock is a Chronometer, so it keeps counting on its own.
// Nothing here writes Forge's data: every button opens the app on an action URL and the page does the logging.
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

        private fun build(ctx: Context, s: JSONObject?): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_forge)
            v.setOnClickPendingIntent(R.id.summary, open(ctx, 1, "#/"))
            v.setOnClickPendingIntent(R.id.btn_water, open(ctx, 2, "#/do/water"))
            v.setOnClickPendingIntent(R.id.btn_pt, open(ctx, 3, "#/do/pt"))
            v.setOnClickPendingIntent(R.id.btn_log, open(ctx, 5, "#/do/log"))
            v.setOnClickPendingIntent(R.id.fast_row, open(ctx, 4, "#/fuel"))

            if (s == null) {
                v.setTextViewText(R.id.goals, "Open Forge once and this fills in")
                v.setProgressBar(R.id.goals_bar, 1, 0, false)
                v.setViewVisibility(R.id.fast_row, View.GONE)
                return v
            }

            val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            val fresh = s.optString("date") == today   // a summary from yesterday shows a fresh day

            val freezes = s.optInt("freezes")
            v.setTextViewText(R.id.streak, "🔥 " + s.optInt("streak") + (if (freezes > 0) "  " + "❄".repeat(freezes) else ""))
            v.setTextViewText(R.id.level, "Lv " + s.optInt("level") + " · " + s.optString("title"))

            // This week's goals: "2 of 4 goals this week". Older pages send only the sentence, so that is the fallback.
            val week = s.optJSONObject("week")
            if (week != null && week.optInt("total") > 0) {
                val met = week.optInt("met")
                val total = week.optInt("total")
                v.setTextViewText(R.id.goals, if (met >= total) "All $total goals done this week" else "$met of $total goals this week")
                v.setProgressBar(R.id.goals_bar, total, met.coerceAtMost(total), false)
            } else {
                v.setTextViewText(R.id.goals, s.optString("mission", "This week"))
                v.setProgressBar(R.id.goals_bar, 1, 0, false)
            }

            val water = s.optJSONObject("water")
            if (water != null) {
                v.setTextViewText(R.id.water, "💧 " + (if (fresh) water.optString("text") else water.optString("empty")))
                v.setProgressBar(R.id.water_bar, 1000, if (fresh) (water.optDouble("pct", 0.0) * 1000).toInt() else 0, false)
                v.setTextViewText(R.id.btn_water, "💧 " + water.optString("cup", "+16 oz"))
            }

            // A running fast takes the water line's place: the clock, and when it reaches its target.
            val fast = s.optJSONObject("fast")
            if (fast != null && fast.has("start")) {
                val start = fast.optLong("start")
                val targetH = fast.optInt("targetH", 16)
                val base = SystemClock.elapsedRealtime() - (System.currentTimeMillis() - start)
                v.setChronometer(R.id.fast_clock, base, null, true)
                val ends = SimpleDateFormat("EEE h:mm a", Locale.US).format(Date(start + targetH * 3_600_000L))
                v.setTextViewText(R.id.fast_info, "$targetH h at $ends")
                v.setViewVisibility(R.id.fast_row, View.VISIBLE)
                v.setViewVisibility(R.id.water_row, View.GONE)
            } else {
                v.setChronometer(R.id.fast_clock, SystemClock.elapsedRealtime(), null, false)
                v.setViewVisibility(R.id.fast_row, View.GONE)
                v.setViewVisibility(R.id.water_row, View.VISIBLE)
            }
            return v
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
