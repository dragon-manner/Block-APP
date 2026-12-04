package com.blockapp.android.sync

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.blockapp.android.BlockApplication
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * In-app updates from the GitHub releases of this repo. A release whose tag is newer than the
 * installed versionName and that carries an `.apk` asset shows as "Update" in the shared UI
 * (ui/src/components/UpdateBanner.tsx, through [KeelBridge]); one tap downloads it straight into
 * a [PackageInstaller] session and commits it. [UpdateReceiver] carries the result back.
 *
 * Only an APK signed with the same key as the installed app can update it, which is why the
 * release APK is built and attached from the dev machine (deploy/release.sh), never by CI.
 * That same check is what makes this safe: nothing but a build from that machine installs.
 *
 * The confirmation screen is the installer's install flow, which Tier 1 leaves alone (it only
 * matches the installer's *uninstall* classes), and "Install unknown apps" names no tamper
 * route, so neither is bounced. Accessibility and Device Admin both survive an update; the
 * system rebinds the service when the new package lands.
 *
 * State is process-local on purpose: an update in flight dies with the process anyway.
 */
object Updater {

    @Volatile var state = "idle" // idle | checking | available | current | downloading | installing | permission | error
        private set
    @Volatile var progress = 0f
        private set
    @Volatile var error: String? = null
        private set

    fun json(context: Context): String {
        val p = prefs(context)
        return JSONObject()
            .put("state", state)
            .put("current", currentVersion(context))
            .put("latest", p.getString("latest", "") ?: "")
            .put("notes", p.getString("notes", "") ?: "")
            .put("size", p.getLong("size", 0))
            .put("available", isNewer(p.getString("latest", "") ?: "", currentVersion(context)))
            .put("progress", progress.toDouble())
            .put("error", error ?: JSONObject.NULL)
            .put("checkedAt", p.getLong("checkedAt", 0))
            .toString()
    }

    /** Asks GitHub for the latest release. Automatic checks are throttled; a tap is not. */
    fun check(context: Context, force: Boolean) {
        val app = context.applicationContext as BlockApplication
        val p = prefs(context)
        if (state == "checking" || state == "downloading" || state == "installing") return
        if (!force && System.currentTimeMillis() - p.getLong("checkedAt", 0) < AUTO_CHECK_EVERY_MS) return
        state = "checking"
        error = null
        app.applicationScope.launch(Dispatchers.IO) {
            try {
                val conn = open(LATEST_URL)
                conn.setRequestProperty("Accept", "application/vnd.github+json")
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val j = JSONObject(body)
                val assets = j.optJSONArray("assets")
                var url = ""
                var size = 0L
                for (i in 0 until (assets?.length() ?: 0)) {
                    val a = assets!!.getJSONObject(i)
                    if (a.optString("name").endsWith(".apk")) {
                        url = a.optString("browser_download_url")
                        size = a.optLong("size")
                        break
                    }
                }
                val tag = j.optString("tag_name").removePrefix("v")
                // A release without an APK (CI's own, before the dev machine attaches one) is
                // not an update yet: treat it as if the previous one were still the latest.
                p.edit()
                    .putLong("checkedAt", System.currentTimeMillis())
                    .apply {
                        if (url.isNotEmpty()) {
                            putString("latest", tag)
                            putString("notes", j.optString("body").take(NOTES_MAX))
                            putString("url", url)
                            putLong("size", size)
                        }
                    }
                    .apply()
                state = if (url.isNotEmpty() && isNewer(tag, currentVersion(context))) "available" else "current"
            } catch (e: Exception) {
                // Offline, rate-limited or GitHub down: say so, keep whatever was known before.
                error = "Couldn't reach GitHub"
                state = "error"
            }
        }
    }

    /** Downloads the latest APK into an installer session and commits it. */
    fun install(context: Context) {
        val app = context.applicationContext as BlockApplication
        val p = prefs(context)
        val url = p.getString("url", "") ?: ""
        if (url.isEmpty() || state == "downloading" || state == "installing") return
        // Android 8+: each app needs the user's "Install unknown apps" switch once. Send them
        // there; the banner asks them to tap Update again when they're back.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            state = "permission"
            runCatching {
                context.startActivity(
                    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
            return
        }
        state = "downloading"
        progress = 0f
        error = null
        app.applicationScope.launch(Dispatchers.IO) {
            val installer = context.packageManager.packageInstaller
            var sessionId = -1
            try {
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(context.packageName)
                // Android 12+: once Canopy installed itself, later updates it installs need no
                // confirmation tap. The first one still asks, since adb or a file manager was
                // the installer of record until then.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
                val total = p.getLong("size", 0)
                if (total > 0) params.setSize(total)
                sessionId = installer.createSession(params)
                installer.openSession(sessionId).use { session ->
                    val conn = open(url)
                    val length = conn.contentLengthLong.takeIf { it > 0 } ?: total
                    conn.inputStream.use { input ->
                        session.openWrite("keel.apk", 0, length.takeIf { it > 0 } ?: -1).use { out ->
                            val buf = ByteArray(64 * 1024)
                            var done = 0L
                            while (true) {
                                val n = input.read(buf)
                                if (n < 0) break
                                out.write(buf, 0, n)
                                done += n
                                if (length > 0) progress = done.toFloat() / length
                            }
                            session.fsync(out)
                        }
                    }
                    state = "installing"
                    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        // The installer fills in the status extras, so the intent must be mutable.
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                    } else {
                        PendingIntent.FLAG_UPDATE_CURRENT
                    }
                    val pi = PendingIntent.getBroadcast(context, sessionId, Intent(context, UpdateReceiver::class.java), flags)
                    session.commit(pi.intentSender)
                }
            } catch (e: Exception) {
                if (sessionId >= 0) runCatching { installer.abandonSession(sessionId) }
                fail("Download failed: ${e.message ?: e.javaClass.simpleName}")
            }
        }
    }

    internal fun fail(message: String) {
        error = message
        state = "error"
    }

    internal fun waitingForUser() {
        state = "installing"
    }

    fun currentVersion(context: Context): String =
        runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull() ?: ""

    /** "2.10.0" > "2.9" > "2.0" == "2.0.0". Anything unparsable is never newer. */
    fun isNewer(latest: String, current: String): Boolean {
        val a = latest.split('.').map { it.toIntOrNull() ?: return false }
        val b = current.split('.').map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(a.size, b.size)) {
            val x = a.getOrElse(i) { 0 }
            val y = b.getOrElse(i) { 0 }
            if (x != y) return x > y
        }
        return false
    }

    private fun open(url: String): HttpURLConnection {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = TIMEOUT_MS
        conn.readTimeout = TIMEOUT_MS
        // GitHub rejects API requests without a User-Agent. Asset URLs redirect to its CDN,
        // https to https, which HttpURLConnection follows on its own.
        conn.setRequestProperty("User-Agent", "Canopy-Android")
        if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP ${conn.responseCode}")
        return conn
    }

    private fun prefs(context: Context) = context.getSharedPreferences("keel_update", Context.MODE_PRIVATE)

    private const val LATEST_URL = "https://api.github.com/repos/dragon-manner/Block-APP/releases/latest"

    // Unauthenticated GitHub API calls are limited to 60 an hour per IP; a few a day is plenty.
    private const val AUTO_CHECK_EVERY_MS = 6 * 60 * 60 * 1000L
    private const val TIMEOUT_MS = 20_000
    private const val NOTES_MAX = 2000
}
