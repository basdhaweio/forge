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

// Home-screen widget: the streak, the day's count, one tile per daily quest and one per weekly goal. The page sends a summary after every
// change (MainActivity.Bridge.widget), so the widget is drawn from what's stored here — no network. The system also
// asks for a redraw every 30 minutes, which turns yesterday's ticks into a fresh day after midnight; a running fast's
// clock is a Chronometer, so it keeps counting on its own. Nothing here writes Forge's data: every tile opens the app
// on an action URL (#/do/task/<id>, #/do/goal/<id>) and the page does the logging.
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
            v.setOnClickPendingIntent(R.id.hint, open(ctx, 1, "#/"))
            v.setOnClickPendingIntent(R.id.btn_log, open(ctx, 5, "#/do/log"))
            v.setOnClickPendingIntent(R.id.fast_row, open(ctx, 4, "#/fuel"))
            v.removeAllViews(R.id.row1)
            v.removeAllViews(R.id.row2)

            // No summary yet, or one from a page that predates the tiles: the hint stands in until Forge is opened.
            val tasks = s?.optJSONArray("tasks")
            if (s == null || tasks == null || tasks.length() == 0) {
                if (s != null) v.setTextViewText(R.id.streak, "🔥 " + s.optInt("streak"))
                v.setTextViewText(R.id.count, "")
                v.setViewVisibility(R.id.hint, View.VISIBLE)
                v.setViewVisibility(R.id.row1, View.GONE)
                v.setViewVisibility(R.id.row2, View.GONE)
                v.setViewVisibility(R.id.fast_row, View.GONE)
                return v
            }

            val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            val fresh = s.optString("date") == today   // a summary from yesterday shows a fresh day: nothing done yet

            val freezes = s.optInt("freezes")
            v.setTextViewText(R.id.streak, "🔥 " + s.optInt("streak") + (if (freezes > 0) "  " + "❄".repeat(freezes) else ""))

            // Top row: one tile per daily quest. Bottom row: one slimmer tile per weekly goal. A page that sends no
            // goals gets the quests over both rows instead.
            val goals = s.optJSONArray("goals")
            val ng = minOf(goals?.length() ?: 0, 8)
            val n = minOf(tasks.length(), if (ng > 0) 6 else 8)
            val top = if (ng > 0 || n <= 4) n else (n + 1) / 2
            var done = 0
            for (i in 0 until n) {
                val t = tasks.optJSONObject(i) ?: continue
                val kind = t.optString("kind")
                val isDone = fresh && t.optBoolean("done")
                if (isDone) done++
                val tile = RemoteViews(ctx.packageName, R.layout.widget_task)
                tile.setTextViewText(R.id.icon, t.optString("icon"))
                tile.setTextViewText(R.id.label, if (t.has("text")) (if (fresh) t.optString("text") else t.optString("empty")) else t.optString("label"))
                if (isDone) markDone(ctx, tile)
                if (t.has("pct") && !isDone) {
                    val bar = if (kind == "water") R.id.bar_water else R.id.bar_protein
                    tile.setProgressBar(bar, 1000, if (fresh) (t.optDouble("pct", 0.0) * 1000).toInt() else 0, false)
                    tile.setViewVisibility(bar, View.VISIBLE)
                }
                // A tap does the quest. One that's done just opens Today, except water: another cup always counts.
                val hash = if (isDone && kind != "water") "#/" else "#/do/task/" + Uri.encode(t.optString("id"))
                tile.setOnClickPendingIntent(R.id.tile, open(ctx, 10 + i, hash))
                v.addView(if (i < top) R.id.row1 else R.id.row2, tile)
            }
            // The week's numbers hold until the week turns (Monday), then every goal starts again from nothing.
            val sameWeek = fresh || today <= s.optString("weekEnd")
            for (i in 0 until ng) {
                val g = goals?.optJSONObject(i) ?: continue
                val met = sameWeek && g.optBoolean("met")
                val tile = RemoteViews(ctx.packageName, R.layout.widget_goal)
                tile.setTextViewText(R.id.icon, g.optString("icon"))
                tile.setTextViewText(R.id.label, if (sameWeek) g.optString("text") else g.optString("empty"))
                if (met) markDone(ctx, tile)
                tile.setOnClickPendingIntent(R.id.tile, open(ctx, 20 + i, if (met) "#/" else "#/do/goal/" + Uri.encode(g.optString("id"))))
                v.addView(R.id.row2, tile)
            }
            v.setViewVisibility(R.id.hint, View.GONE)
            v.setViewVisibility(R.id.row1, View.VISIBLE)
            v.setViewVisibility(R.id.row2, if (ng > 0 || n > top) View.VISIBLE else View.GONE)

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

        private fun markDone(ctx: Context, tile: RemoteViews) {
            tile.setInt(R.id.tile, "setBackgroundResource", R.drawable.widget_task_done)
            tile.setTextColor(R.id.label, ctx.getColor(R.color.widget_done_text))
            tile.setViewVisibility(R.id.tick, View.VISIBLE)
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
