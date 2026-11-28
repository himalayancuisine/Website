package com.himalayancuisine.tablet

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.VibrationEffect
import android.os.Vibrator

/**
 * The delivery-app style call: sound and vibration that go on until stop() is called.
 * Both use the alarm setting, so they work with the screen off and with the ringer on silent.
 */
object Ringer {
    @Volatile var ringing = false
        private set
    private var player: MediaPlayer? = null
    private val pattern = longArrayOf(0, 500, 250, 500, 950) // two buzzes with each of the chime's phrases

    val alarm: AudioAttributes by lazy {
        AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    }

    /** Safe to call again while ringing. */
    @Synchronized
    fun start(ctx: Context) {
        ringing = true
        if (player == null) {
            val mp = MediaPlayer()
            try {
                mp.setAudioAttributes(alarm)
                ctx.resources.openRawResourceFd(R.raw.order_ring).use { mp.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                mp.isLooping = true
                mp.setOnErrorListener { p, _, _ -> synchronized(this) { p.release(); if (player === p) player = null }; true }
                mp.prepare()
                mp.start()
                player = mp
            } catch (e: Exception) {
                mp.release() // tried again on the next check; vibration still runs
            }
        }
        // Restarted on every check, because another vibration (such as a notification's) would end it.
        try {
            @Suppress("DEPRECATION")
            ctx.getSystemService(Vibrator::class.java)?.vibrate(VibrationEffect.createWaveform(pattern, 0), alarm)
        } catch (_: Exception) {}
    }

    @Synchronized
    fun stop(ctx: Context) {
        if (!ringing && player == null) return
        ringing = false
        try { player?.stop() } catch (_: Exception) {}
        player?.release()
        player = null
        try { ctx.getSystemService(Vibrator::class.java)?.cancel() } catch (_: Exception) {}
    }
}
