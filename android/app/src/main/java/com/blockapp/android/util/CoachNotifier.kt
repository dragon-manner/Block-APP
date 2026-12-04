package com.blockapp.android.util

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.blockapp.android.MainActivity
import com.blockapp.android.R
import org.json.JSONObject

/**
 * Shows the coach's reminders (`Enforce.nudge`, server coach.go): "you need to focus", and,
 * with auto-focus on, the session the coach is about to start or has started. Each nudge id is
 * shown once, remembered in prefs, so the 30s sync and a process restart don't repeat it.
 *
 * Called by Policy.update for every Enforce. It must never throw into the sync path: a missing
 * notification permission or a bad payload just means no notification (invariant 9).
 */
object CoachNotifier {
    fun maybeNotify(context: Context, enforce: JSONObject) {
        try {
            val n = enforce.optJSONObject("nudge") ?: return
            val id = n.optString("id")
            if (id.isEmpty()) return
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (prefs.getString(KEY_LAST, null) == id) return
            prefs.edit().putString(KEY_LAST, id).apply()
            // Android 13 made posting a runtime permission; without it the reminder stays in
            // the app's own coach card.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return
            ensureChannel(context)
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE,
            )
            val body = n.optString("body")
            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle(n.optString("title"))
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
        } catch (e: Exception) {
            Log.w(TAG, "coach notification failed", e)
        }
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, context.getString(R.string.coach_channel_name), NotificationManager.IMPORTANCE_HIGH),
        )
    }

    private const val TAG = "CoachNotifier"
    private const val PREFS = "keel_coach"
    private const val KEY_LAST = "last_nudge"
    private const val CHANNEL_ID = "keel_coach"
    // One slot: a newer reminder replaces the older one instead of stacking up.
    private const val NOTIFICATION_ID = 42
}
