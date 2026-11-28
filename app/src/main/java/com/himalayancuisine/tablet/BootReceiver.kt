package com.himalayancuisine.tablet

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Starts the order watcher when the tablet switches on (or after the app is updated). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            try { PrintService.start(context) } catch (_: Exception) {}
        }
    }
}
