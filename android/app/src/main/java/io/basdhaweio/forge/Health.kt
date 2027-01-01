package io.basdhaweio.forge

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant

// Sleep and workouts from Health Connect, for the page (js/health.js). A ring or watch writes them there; Forge only
// reads, and only these two kinds of record. Nothing read here is stored by the app or sent anywhere: it is handed to
// the page, which keeps it in this WebView's own storage, outside the sync file and backups. Nothing is logged.
object Health {
    private const val PROVIDER = "com.google.android.apps.healthdata"

    val PERMISSIONS: Set<String> = setOf(
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
    )

    /** ok: usable. update: Health Connect has to be installed or updated first. none: not on this phone. */
    fun sdk(context: Context): String = when (HealthConnectClient.getSdkStatus(context, PROVIDER)) {
        HealthConnectClient.SDK_AVAILABLE -> "ok"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "none"
    }

    suspend fun granted(context: Context): Boolean =
        HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions().containsAll(PERMISSIONS)

    suspend fun revoke(context: Context) {
        HealthConnectClient.getOrCreate(context).permissionController.revokeAllPermissions()
    }

    /** What the page gets: { sdk, granted, sleep: [{s, e, st: {awake, light, deep, rem}}], workouts: [{id, s, e, type, title}] }.
     *  Times are epoch milliseconds, stage totals are minutes. */
    suspend fun read(context: Context, days: Int): JSONObject {
        val out = JSONObject().put("sdk", sdk(context))
        if (out.getString("sdk") != "ok") return out.put("granted", false)
        val client = HealthConnectClient.getOrCreate(context)
        val ok = client.permissionController.getGrantedPermissions().containsAll(PERMISSIONS)
        out.put("granted", ok)
        if (!ok) return out

        val end = Instant.now()
        val range = TimeRangeFilter.between(end.minus(Duration.ofDays(days.coerceIn(1, 30).toLong())), end)

        val sleep = JSONArray()
        for (r in client.readRecords(ReadRecordsRequest(recordType = SleepSessionRecord::class, timeRangeFilter = range)).records) {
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

        val workouts = JSONArray()
        for (r in client.readRecords(ReadRecordsRequest(recordType = ExerciseSessionRecord::class, timeRangeFilter = range)).records) {
            workouts.put(JSONObject()
                .put("id", r.metadata.id)
                .put("s", r.startTime.toEpochMilli()).put("e", r.endTime.toEpochMilli())
                .put("type", r.exerciseType).put("title", r.title ?: ""))
        }
        return out.put("workouts", workouts)
    }
}
