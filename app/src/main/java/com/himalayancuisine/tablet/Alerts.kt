package com.himalayancuisine.tablet

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator

/** Notification channels, the "new order" sound and pop-up notifications. */
object Alerts {
    const val CH_SERVICE = "service2"
    const val CH_ALERTS = "alerts2"
    const val CH_PROBLEMS = "problems2"
    const val CH_WAITING = "waiting"
    const val CH_STAFF = "staff"
    const val ID_SERVICE = 1
    const val ID_PROBLEM = 2
    const val ID_OFFLINE = 3

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        // Only orders and reservations still waiting count towards the number on the app icon.
        nm.createNotificationChannel(NotificationChannel(CH_SERVICE, "Watching for orders", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shown while the app checks for new orders."
            setShowBadge(false)
        })
        // The app plays its own loud sound, so this channel is silent but pops up on screen.
        nm.createNotificationChannel(NotificationChannel(CH_ALERTS, "New orders and reservations", NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(null, null); enableVibration(true)
        })
        // Staff reminders: shown, but never counted on the app icon.
        nm.createNotificationChannel(NotificationChannel(CH_STAFF, "Staff reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
            setShowBadge(false); setSound(null, null)
        })
        nm.createNotificationChannel(NotificationChannel(CH_WAITING, "Still waiting for you", NotificationManager.IMPORTANCE_LOW))
        nm.createNotificationChannel(NotificationChannel(CH_PROBLEMS, "Printer and connection problems", NotificationManager.IMPORTANCE_HIGH).apply {
            setShowBadge(false)
        })
        // Channels from version 1.1 and earlier, which counted towards the icon number.
        for (old in listOf("service", "problems")) try { nm.deleteNotificationChannel(old) } catch (_: Exception) {}
    }

    fun openApp(ctx: Context): PendingIntent = PendingIntent.getActivity(
        ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun serviceNotification(ctx: Context, text: String): Notification =
        Notification.Builder(ctx, CH_SERVICE).setSmallIcon(R.drawable.ic_stat_print).setContentTitle("Himalayan Orders")
            .setContentText(text).setOngoing(true).setContentIntent(openApp(ctx)).build()

    fun problem(ctx: Context, text: String?) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (text == null) { nm.cancel(ID_PROBLEM); return }
        nm.notify(ID_PROBLEM, Notification.Builder(ctx, CH_PROBLEMS).setSmallIcon(R.drawable.ic_stat_print)
            .setContentTitle("Printing problem").setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
            .setOnlyAlertOnce(true).setContentIntent(openApp(ctx)).build())
    }

    /** A reminder about staff punches. Not an order, so it does not ring and is not counted on the icon. */
    fun staff(ctx: Context, id: String, text: String) {
        ctx.getSystemService(NotificationManager::class.java).notify("staff$id".hashCode(),
            Notification.Builder(ctx, CH_STAFF).setSmallIcon(R.drawable.ic_stat_print)
                .setContentTitle("Missing staff punches").setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(openApp(ctx)).setAutoCancel(true).build())
    }

    /** Stays up while the website cannot be reached; pass null to remove it. */
    fun offline(ctx: Context, text: String?) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (text == null) { nm.cancel(ID_OFFLINE); return }
        nm.notify(ID_OFFLINE, Notification.Builder(ctx, CH_PROBLEMS).setSmallIcon(R.drawable.ic_stat_print)
            .setContentTitle("New orders are not arriving").setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
            .setOnlyAlertOnce(true).setContentIntent(openApp(ctx)).build())
    }

    /** A ticket the printer never confirmed. Stays until someone dismisses it. */
    fun checkTicket(ctx: Context, ticketId: String, label: String) {
        val text = "$label was sent to the printer but not confirmed. Check that it came out; it will not print again by itself."
        ctx.getSystemService(NotificationManager::class.java).notify("check$ticketId".hashCode(),
            Notification.Builder(ctx, CH_PROBLEMS).setSmallIcon(R.drawable.ic_stat_print)
                .setContentTitle("Check this ticket").setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(openApp(ctx)).build())
    }

    /**
     * A loud alert on the alarm volume, so it is heard in a busy kitchen even when notification volume is low.
     * times = how often the sound repeats.
     */
    fun buzz(ctx: Context, times: Int = 3) {
        if (Ringer.ringing) return // already as loud as it gets; a new vibration would cut the ringing one off
        try {
            val v = ctx.getSystemService(Vibrator::class.java)
            @Suppress("DEPRECATION")
            if (v?.hasVibrator() == true) v.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 400, 200, 400, 200, 400), -1), Ringer.alarm)
        } catch (_: Exception) {}
        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        try {
            var left = times
            val mp = MediaPlayer()
            mp.setAudioAttributes(Ringer.alarm)
            mp.setDataSource(ctx, uri)
            mp.setOnCompletionListener { if (--left > 0) it.start() else it.release() }
            mp.setOnErrorListener { p, _, _ -> p.release(); true }
            mp.prepare()
            mp.start()
        } catch (e: Exception) {
            // No ringtone available: simple beeps instead.
            try {
                val tg = ToneGenerator(AudioManager.STREAM_ALARM, 100)
                tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 1500)
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ tg.release() }, 2000)
            } catch (_: Exception) {}
        }
    }

    @Suppress("unused") private val sdk = Build.VERSION.SDK_INT
}
