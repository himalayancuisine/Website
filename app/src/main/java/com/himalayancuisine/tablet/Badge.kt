package com.himalayancuisine.tablet

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/**
 * One notification for each order or reservation request still waiting on the website, and none for anything else.
 * The number on the app icon is the number of these, so it matches what is waiting.
 */
object Badge {
    class Item(val id: String, val title: String, val label: String)

    private const val TAG = "waiting"

    /** [fresh] are ids seen for the first time: they pop up on screen. */
    fun sync(ctx: Context, waiting: List<Item>, fresh: Set<String>) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        val shown = nm.activeNotifications.filter { it.tag == TAG }.map { it.id }.toSet()
        val wanted = waiting.map { it.id.hashCode() }.toSet()
        for (old in shown - wanted) nm.cancel(TAG, old)
        for (item in waiting) {
            val key = item.id.hashCode()
            // One that was swiped away while still waiting comes back quietly, so the number stays right.
            if (item.id in fresh) nm.notify(TAG, key, build(ctx, Alerts.CH_ALERTS, item))
            else if (key !in shown) nm.notify(TAG, key, build(ctx, Alerts.CH_WAITING, item))
        }
    }

    private fun build(ctx: Context, channel: String, item: Item): Notification {
        val silence = PendingIntent.getForegroundService(ctx, 1,
            Intent(ctx, PrintService::class.java).setAction(PrintService.ACTION_SILENCE),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return Notification.Builder(ctx, channel).setSmallIcon(R.drawable.ic_stat_print)
            .setContentTitle(item.title).setContentText(item.label)
            .setCategory(Notification.CATEGORY_ALARM).setOnlyAlertOnce(true).setContentIntent(Alerts.openApp(ctx))
            .addAction(Notification.Action.Builder(null, "Silence", silence).build())
            .build()
    }
}
