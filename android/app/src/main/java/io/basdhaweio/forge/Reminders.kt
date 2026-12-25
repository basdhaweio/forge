package io.basdhaweio.forge

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

// Reminders that arrive while the app is closed. The page works out what is worth saying over the next 14 days and
// hands the list over (MainActivity.Bridge.reminders, js/remind.js); this file stores it and keeps ONE inexact alarm
// set for the next entry. When the alarm fires the stored list is read again — so a reminder the page has since
// dropped (the thing was logged, the fast ended) is simply not there — and these rules are applied here:
//   · nothing during the quiet hours, nothing while paused, nothing if it is hours late
//   · at most one a day (entries marked "extra" are exempt)
//   · after three in a row that were never followed by opening the app, silence until the app is next opened
//   · entries marked "jetlag" wait two days after the phone's clock moved three hours or more
// Entries with a "local" time are wall-clock times in whatever zone the phone is in now; "at" is a fixed instant.
// The alarm is set again after a restart, an app update, and a clock or time-zone change (ReminderReceiver).
// No exact-alarm permission: setWindow is inexact, so a reminder can land some minutes late.
object Reminders {
    private const val FILE = "reminders"
    private const val APP = "Forge"
    const val ACTION_FIRE = "io.basdhaweio.forge.REMINDER_FIRE"
    const val ACTION_PAUSE = "io.basdhaweio.forge.REMINDER_PAUSE"
    private const val WINDOW_MS = 10 * 60_000L
    private const val GRACE_MS = 3 * 3_600_000L
    private const val TEST_ID = "test"

    private class Item(val id: String, val type: String, val at: Long, val title: String, val text: String,
                       val route: String, val extra: Boolean, val jetlag: Boolean, val hide: Boolean)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    // ---- called by the page ----
    fun save(ctx: Context, json: String) {
        prefs(ctx).edit().putString("list", json).apply()
        schedule(ctx)
    }

    fun test(ctx: Context, seconds: Int) {
        prefs(ctx).edit().putLong("test", System.currentTimeMillis() + seconds.coerceIn(10, 86_400) * 1000L).apply()
        schedule(ctx)
    }

    fun pause(ctx: Context, days: Int) {
        prefs(ctx).edit().putLong("pausedUntil", if (days > 0) System.currentTimeMillis() + days * 86_400_000L else 0L).apply()
    }

    // The app came to the front: whatever was sent has been seen.
    fun opened(ctx: Context) {
        prefs(ctx).edit().putInt("ignored", 0).apply()
        noteZone(ctx, false)
    }

    fun info(ctx: Context): String {
        val p = prefs(ctx)
        return JSONObject()
            .put("allowed", NotificationManagerCompat.from(ctx).areNotificationsEnabled())
            .put("pausedUntil", p.getLong("pausedUntil", 0L))
            .put("ignored", p.getInt("ignored", 0))
            .toString()
    }

    // ---- the stored list ----
    private fun list(ctx: Context): JSONObject? {
        val raw = prefs(ctx).getString("list", null) ?: return null
        return try { JSONObject(raw) } catch (e: Exception) { null }
    }

    private fun localToMillis(s: String): Long? = try {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.US).apply { timeZone = TimeZone.getDefault() }.parse(s)?.time
    } catch (e: Exception) { null }

    private fun items(ctx: Context): List<Item> {
        val out = ArrayList<Item>()
        val root = list(ctx)
        if (root != null && root.optBoolean("on")) {
            val arr = root.optJSONArray("items")
            if (arr != null) for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val at = if (o.has("at")) o.optLong("at") else localToMillis(o.optString("local")) ?: continue
                out.add(Item(o.optString("id"), o.optString("type"), at, o.optString("title"), o.optString("text"),
                    o.optString("route", "#/"), o.optBoolean("extra"), o.optBoolean("jetlag"), o.optBoolean("hide")))
            }
        }
        val test = prefs(ctx).getLong("test", 0L)
        if (test > 0) out.add(Item(TEST_ID, "test", test, "$APP test reminder", "It arrived with $APP closed, so reminders work.", "#/settings/reminders", true, false, false))
        return out
    }

    private fun fired(ctx: Context): JSONObject =
        try { JSONObject(prefs(ctx).getString("fired", "{}") ?: "{}") } catch (e: Exception) { JSONObject() }

    // ---- the alarm ----
    private fun alarmIntent(ctx: Context): PendingIntent =
        PendingIntent.getBroadcast(ctx, 0, Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_FIRE),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun schedule(ctx: Context) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val now = System.currentTimeMillis()
        val done = fired(ctx)
        val next = items(ctx).filter { !done.has(it.id) && it.at > now - GRACE_MS }.minOfOrNull { it.at }
        if (next == null) { am.cancel(alarmIntent(ctx)); return }
        try {
            am.setWindow(AlarmManager.RTC_WAKEUP, maxOf(next, now + 2_000L), WINDOW_MS, alarmIntent(ctx))
        } catch (e: Exception) {
            // nothing to fall back to; the next time the page sends a list it is tried again
        }
    }

    fun fire(ctx: Context) {
        val p = prefs(ctx)
        val now = System.currentTimeMillis()
        val done = fired(ctx)
        val root = list(ctx)
        for (it in items(ctx).sortedBy { x -> x.at }) {
            if (done.has(it.id) || it.at > now + 30_000L) continue
            done.put(it.id, now)
            if (it.id == TEST_ID) { p.edit().putLong("test", 0L).apply(); done.remove(TEST_ID) }
            if (allowed(ctx, it, root, now)) post(ctx, it, root)
        }
        // forget what fired long ago, so the record stays small
        val keys = ArrayList<String>()
        done.keys().forEach { k -> keys.add(k) }
        for (k in keys) if (now - done.optLong(k) > 20 * 86_400_000L) done.remove(k)
        p.edit().putString("fired", done.toString()).apply()
        schedule(ctx)
    }

    private fun allowed(ctx: Context, it: Item, root: JSONObject?, now: Long): Boolean {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return false
        if (it.id == TEST_ID) return true
        val p = prefs(ctx)
        if (now - it.at > GRACE_MS) return false
        if (p.getLong("pausedUntil", 0L) > now) return false
        val quiet = root?.optJSONArray("quiet")
        val from = quiet?.optInt(0, 21) ?: 21
        val to = quiet?.optInt(1, 8) ?: 8
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        if (hour >= from || hour < to) return false
        if (p.getInt("ignored", 0) >= 3) return false
        if (!it.extra && p.getString("lastDay", "") == today()) return false
        if (it.jetlag && now - p.getLong("zoneMovedAt", 0L) < 2 * 86_400_000L) return false
        return true
    }

    private fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun post(ctx: Context, it: Item, root: JSONObject?) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        // One channel per kind of reminder, so Android's own settings can switch a single kind off.
        val channel = "r_" + it.type
        val name = root?.optJSONObject("channels")?.optString(it.type, "")?.ifEmpty { null } ?: (if (it.type == "test") "Test" else "Reminders")
        nm.createNotificationChannel(NotificationChannel(channel, name, NotificationManager.IMPORTANCE_DEFAULT))

        val id = it.id.hashCode()
        val open = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse(LIVE_URL + it.route))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val tap = PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val pause = PendingIntent.getBroadcast(ctx, id,
            Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_PAUSE).putExtra("note", id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

        val b = NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(it.title)
            .setContentText(it.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(it.text))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        if (it.id != TEST_ID) b.addAction(0, "Pause for a week", pause)
        if (it.hide) {
            // Health wording stays off the lock screen: only the app's name shows until the phone is unlocked.
            b.setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            b.setPublicVersion(NotificationCompat.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(APP)
                .setContentText("A reminder")
                .build())
        } else {
            b.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        }
        try {
            nm.notify(id, b.build())
        } catch (e: SecurityException) {
            return
        }
        if (it.id == TEST_ID) return
        val p = prefs(ctx)
        val e = p.edit().putInt("ignored", p.getInt("ignored", 0) + 1)
        if (!it.extra) e.putString("lastDay", today())
        e.apply()
    }

    // A clock that moved three hours or more is a long flight: "jetlag" entries wait two days after it.
    fun noteZone(ctx: Context, changed: Boolean) {
        val p = prefs(ctx)
        val now = System.currentTimeMillis()
        val offset = TimeZone.getDefault().getOffset(now) / 60_000
        val last = p.getInt("zoneOffset", Int.MIN_VALUE)
        val e = p.edit().putInt("zoneOffset", offset)
        if (last != Int.MIN_VALUE && kotlin.math.abs(offset - last) >= 180) e.putLong("zoneMovedAt", now)
        e.apply()
        if (changed) schedule(ctx)
    }
}

// The alarm itself, the "Pause for a week" button, and everything that clears or shifts alarms: a restart, an app
// update, and a change of clock or time zone.
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ctx = context.applicationContext
        when (intent.action) {
            Reminders.ACTION_FIRE -> Reminders.fire(ctx)
            Reminders.ACTION_PAUSE -> {
                Reminders.pause(ctx, 7)
                val id = intent.getIntExtra("note", 0)
                if (id != 0) (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(id)
            }
            Intent.ACTION_TIMEZONE_CHANGED -> Reminders.noteZone(ctx, true)
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED -> Reminders.schedule(ctx)
        }
    }
}

// True where notifications need no runtime permission (before Android 13).
fun notifyNeedsNoAsk(): Boolean = Build.VERSION.SDK_INT < 33
