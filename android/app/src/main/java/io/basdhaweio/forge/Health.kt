package io.basdhaweio.forge

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import kotlin.reflect.KClass

// Sleep, workouts, heart rate variability and steps from Health Connect, for the page (js/health.js). A ring or watch
// writes them there; Forge only reads, and only these four kinds of record. Nothing read here is stored by the app or
// sent anywhere: it is handed to the page, which keeps it in this WebView's own storage, outside the sync file and
// backups. Nothing is logged.
object Health {
    private const val PROVIDER = "com.google.android.apps.healthdata"

    private val P_SLEEP = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private val P_EXERCISE = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    private val P_HRV = HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class)
    private val P_STEPS = HealthPermission.getReadPermission(StepsRecord::class)

    val PERMISSIONS: Set<String> = setOf(P_SLEEP, P_EXERCISE, P_HRV, P_STEPS)

    /** ok: usable. update: Health Connect has to be installed or updated first. none: not on this phone. */
    fun sdk(context: Context): String = when (HealthConnectClient.getSdkStatus(context, PROVIDER)) {
        HealthConnectClient.SDK_AVAILABLE -> "ok"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "none"
    }

    /** True when all four kinds are allowed: nothing left to ask for. */
    suspend fun granted(context: Context): Boolean =
        HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions().containsAll(PERMISSIONS)

    suspend fun revoke(context: Context) {
        HealthConnectClient.getOrCreate(context).permissionController.revokeAllPermissions()
    }

    // Every page of a read: a fortnight of overnight heart rate variability is more than one page.
    private suspend fun <T : Record> all(client: HealthConnectClient, type: KClass<T>, range: TimeRangeFilter): List<T> {
        val out = ArrayList<T>()
        var token: String? = null
        do {
            val page = client.readRecords(ReadRecordsRequest(recordType = type, timeRangeFilter = range, pageToken = token))
            out.addAll(page.records)
            token = page.pageToken
        } while (!token.isNullOrEmpty() && out.size < 20000)
        return out
    }

    /** What the page gets: { sdk, granted, has: {sleep, exercise, hrv, steps},
     *  sleep: [{s, e, st: {awake, light, deep, rem}}], workouts: [{id, s, e, type, title}],
     *  hrv: [{t, v}], steps: [{d, n}] }.
     *  Each kind is read only if it is allowed. Times are epoch milliseconds, stage totals minutes, v milliseconds
     *  (RMSSD), d a local date and n that day's steps. */
    suspend fun read(context: Context, days: Int): JSONObject {
        val out = JSONObject().put("sdk", sdk(context))
        if (out.getString("sdk") != "ok") return out.put("granted", false)
        val client = HealthConnectClient.getOrCreate(context)
        val got = client.permissionController.getGrantedPermissions()
        val has = JSONObject()
            .put("sleep", got.contains(P_SLEEP)).put("exercise", got.contains(P_EXERCISE))
            .put("hrv", got.contains(P_HRV)).put("steps", got.contains(P_STEPS))
        out.put("has", has).put("granted", PERMISSIONS.any { got.contains(it) })
        if (!out.getBoolean("granted")) return out

        val n = days.coerceIn(1, 30)
        val end = Instant.now()
        val range = TimeRangeFilter.between(end.minus(Duration.ofDays(n.toLong())), end)
        val errors = ArrayList<String>()

        if (got.contains(P_SLEEP)) try {
            val sleep = JSONArray()
            for (r in all(client, SleepSessionRecord::class, range)) {
                var awake = 0L; var light = 0L; var deep = 0L; var rem = 0L
                for (st in r.stages) {
                    val min = Duration.between(st.startTime, st.endTime).toMinutes()
                    when (st.stage) {
                        SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> awake += min
                        SleepSessionRecord.STAGE_TYPE_LIGHT -> light += min
                        SleepSessionRecord.STAGE_TYPE_DEEP -> deep += min
                        SleepSessionRecord.STAGE_TYPE_REM -> rem += min
                    }
                }
                sleep.put(JSONObject()
                    .put("s", r.startTime.toEpochMilli()).put("e", r.endTime.toEpochMilli())
                    .put("st", JSONObject().put("awake", awake).put("light", light).put("deep", deep).put("rem", rem)))
            }
            out.put("sleep", sleep)
        } catch (e: Exception) { errors.add("sleep " + e.javaClass.simpleName) }

        if (got.contains(P_EXERCISE)) try {
            val workouts = JSONArray()
            for (r in all(client, ExerciseSessionRecord::class, range)) {
                workouts.put(JSONObject()
                    .put("id", r.metadata.id)
                    .put("s", r.startTime.toEpochMilli()).put("e", r.endTime.toEpochMilli())
                    .put("type", r.exerciseType).put("title", r.title ?: ""))
            }
            out.put("workouts", workouts)
        } catch (e: Exception) { errors.add("workouts " + e.javaClass.simpleName) }

        if (got.contains(P_HRV)) try {
            val hrv = JSONArray()
            for (r in all(client, HeartRateVariabilityRmssdRecord::class, range)) {
                hrv.put(JSONObject().put("t", r.time.toEpochMilli()).put("v", Math.round(r.heartRateVariabilityMillis * 10.0) / 10.0))
            }
            out.put("hrv", hrv)
        } catch (e: Exception) { errors.add("hrv " + e.javaClass.simpleName) }

        // Steps come as Health Connect's own daily totals, not as raw records: the ring, the phone and any other app
        // may each write steps for the same walk, and the total counts each stretch of time once.
        if (got.contains(P_STEPS)) try {
            val steps = JSONArray()
            val first = LocalDate.now().minusDays((n - 1).toLong()).atStartOfDay()
            val groups = client.aggregateGroupByPeriod(AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(first, LocalDateTime.now()),
                timeRangeSlicer = Period.ofDays(1),
            ))
            for (g in groups) {
                val count = g.result[StepsRecord.COUNT_TOTAL] ?: continue
                steps.put(JSONObject().put("d", g.startTime.toLocalDate().toString()).put("n", count))
            }
            out.put("steps", steps)
        } catch (e: Exception) { errors.add("steps " + e.javaClass.simpleName) }

        if (errors.isNotEmpty()) out.put("error", errors.joinToString(", "))
        return out
    }
}
