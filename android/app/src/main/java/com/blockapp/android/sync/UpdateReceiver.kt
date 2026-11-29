package com.blockapp.android.sync

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat

/**
 * Where [Updater]'s installer session reports back. The first self-update needs the user's
 * confirmation, which arrives here as STATUS_PENDING_USER_ACTION carrying the installer's own
 * "Update this app?" screen; it has to be started from here or the session waits forever.
 * On success the system kills this process to swap the APK, so there is nothing to do.
 */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                if (confirm == null) {
                    Updater.fail("The installer didn't ask for confirmation")
                    return
                }
                Updater.waitingForUser()
                runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    .onFailure { Updater.fail("Couldn't open the installer") }
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            // A signature mismatch lands here: the APK wasn't built on the machine whose key
            // signed the installed app (see deploy/release.sh).
            else -> Updater.fail(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Install failed")
        }
    }
}
