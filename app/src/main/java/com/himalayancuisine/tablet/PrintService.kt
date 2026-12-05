package com.himalayancuisine.tablet

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.text.DateFormat
import java.util.Date

/**
 * Runs all day in the background (with a small permanent notification):
 * every few seconds it asks the website for new tickets, prints them on the Star printer,
 * tells the website they printed, and sounds an alert for new orders and reservation requests.
 */
class PrintService : Service() {
    @Volatile private var running = false
    private var worker: Thread? = null
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null

    /** Tickets printed recently whose "printed" message has not reached the website yet: never print these twice. */
    private val printedAt = HashMap<String, Long>()
    /** Orders and reservation requests waiting on the website at the last check. */
    private var waitingIds: Set<String> = emptySet()

    /** How many times each ticket was sent without the printer finishing it. */
    private val failedSends = HashMap<String, Int>()

    /** When the website stopped answering (0 = it is answering), and the last sound about it. */
    private var offlineSince = 0L
    private var lastOfflineSound = 0L

    /** Last sound about a printer problem (0 = no problem). */
    private var lastProblemSound = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Alerts.channels(this)
        if (intent?.action == ACTION_SILENCE) silence()
        val n = Alerts.serviceNotification(this, "Watching for new orders")
        if (Build.VERSION.SDK_INT >= 34) startForeground(Alerts.ID_SERVICE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(Alerts.ID_SERVICE, n)
        if (!running) {
            running = true
            wake = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "himalayan:print").apply { acquire() }
            @Suppress("DEPRECATION")
            wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
                .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "himalayan:print").apply { acquire() }
            worker = Thread({ loop() }, "print-loop").apply { start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        worker?.interrupt()
        Ringer.stop(this)
        try { wake?.release() } catch (_: Exception) {}
        try { wifi?.release() } catch (_: Exception) {}
        super.onDestroy()
    }

    private fun setStatus(text: String) {
        val p = Prefs(this)
        val line = "$text · ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date())}"
        p.status = line
        getSystemService(android.app.NotificationManager::class.java).notify(Alerts.ID_SERVICE, Alerts.serviceNotification(this, line))
        sendBroadcast(Intent(ACTION_STATUS).setPackage(packageName))
    }

    private fun loop() {
        var failures = 0
        while (running) {
            val p = Prefs(this)
            try {
                if (!p.ready) { Ringer.stop(this); Badge.sync(this, emptyList(), emptySet()); setStatus("Add the printing key in Printer settings"); online() }
                else { checkOnce(p); failures = 0 }
            } catch (e: InterruptedException) {
                return
            } catch (e: Exception) {
                failures++
                setStatus("Cannot reach the website: ${e.message ?: "no connection"}")
                offlineAlert(p, e.message ?: "no connection")
            }
            try { Thread.sleep(if (failures > 3) 30_000L else 8_000L) } catch (e: InterruptedException) { return }
        }
    }

    /** Rings while anything is waiting that nobody has silenced. */
    @Synchronized
    private fun ring(p: Prefs, waiting: Set<String>, isNew: Boolean) {
        waitingIds = waiting
        val silenced = p.silenced intersect waiting
        p.silenced = silenced
        val was = Ringer.ringing
        if (p.sound && p.remind && (waiting - silenced).isNotEmpty()) Ringer.start(this)
        else {
            Ringer.stop(this)
            if (p.sound && !p.remind && isNew) Alerts.buzz(this, 3) // "keep ringing" is off: sound once
        }
        if (was != Ringer.ringing) sendBroadcast(Intent(ACTION_STATUS).setPackage(packageName))
    }

    /** Quiet for what is waiting now; anything new rings again. */
    @Synchronized
    private fun silence() {
        val p = Prefs(this)
        p.silenced = p.silenced + waitingIds
        Ringer.stop(this)
        sendBroadcast(Intent(ACTION_STATUS).setPackage(packageName))
    }

    private fun online() {
        if (offlineSince != 0L) { Alerts.offline(this, null); offlineSince = 0L; lastOfflineSound = 0L }
    }

    /** After a minute without the website, sounds once a minute until it answers again. */
    private fun offlineAlert(p: Prefs, why: String, now: Long = System.currentTimeMillis()) {
        if (offlineSince == 0L) offlineSince = now
        if (now - offlineSince < 60_000 || now - lastOfflineSound < 60_000) return
        lastOfflineSound = now
        Alerts.offline(this, "No orders have been received from the website for over a minute ($why). Check the Wi-Fi and internet, and watch for orders on another device.")
        if (p.sound) Alerts.buzz(this, 2)
    }

    private fun checkOnce(p: Prefs) {
        val api = Api(p)
        val q = api.queue()
        online()

        // 1. Alerts: every order and reservation request still waiting gets a notification, and the app rings.
        val alerts = q.optJSONObject("alerts")
        val seen = p.alerted.toMutableSet()
        val waiting = ArrayList<Badge.Item>()
        val fresh = HashSet<String>()
        for ((list, title) in listOf("orders" to "New order", "reservations" to "New reservation request")) {
            val items = alerts?.optJSONArray(list) ?: continue
            for (i in 0 until items.length()) {
                val a = items.getJSONObject(i)
                val id = a.optString("id")
                if (id.isEmpty()) continue
                waiting.add(Badge.Item(id, title, a.optString("label")))
                if (seen.add(id)) fresh.add(id)
            }
        }
        // Staff warnings (missing punches holding back the timesheet): one notification each, one short buzz,
        // no ringing and not counted on the icon.
        val staff = alerts?.optJSONArray("staff")
        var staffNew = false
        if (staff != null) for (i in 0 until staff.length()) {
            val a = staff.getJSONObject(i)
            val id = a.optString("id")
            if (id.isNotEmpty() && seen.add(id)) { Alerts.staff(this, id, a.optString("label")); staffNew = true }
        }
        if (fresh.isNotEmpty() || staffNew) p.alerted = seen
        if (staffNew && fresh.isEmpty() && p.sound) Alerts.buzz(this, 1)
        Badge.sync(this, waiting, fresh)
        ring(p, waiting.map { it.id }.toSet(), fresh.isNotEmpty())

        // 2. Print waiting tickets.
        val jobs = q.optJSONArray("jobs")
        var printed = 0
        var problem: String? = null
        var unchecked = false
        val now = System.currentTimeMillis()
        printedAt.entries.removeAll { now - it.value > 15 * 60_000 }
        if (jobs != null) for (i in 0 until jobs.length()) {
            val job = jobs.getJSONObject(i)
            val type = job.optString("type")
            val id = job.optString("id")
            val wanted = (type == "order" && p.printOrders) || (type == "reservation" && p.printReservations) || (type == "timesheet" && p.printTimesheets)
            if (!wanted) continue
            if (p.printerIp.isBlank()) { problem = "Add the printer address in Printer settings."; break }
            if (!printedAt.containsKey(id)) {
                val label = job.optString("label")
                val printer = "${p.printerIp}:${p.printerPort}"
                var doubtful = false
                try {
                    val bmp = TicketRenderer.render(job.getJSONArray("blocks"), p.printWidth)
                    val result = StarPrinter.print(p.printerIp, p.printerPort, bmp, if (type == "order") p.orderCopies else 1,
                        requireStatus = p.statusPrinter == printer)
                    bmp.recycle()
                    when (result) {
                        StarPrinter.Result.CONFIRMED -> p.statusPrinter = printer
                        StarPrinter.Result.NO_STATUS -> unchecked = true
                        StarPrinter.Result.UNCONFIRMED -> doubtful = true
                    }
                } catch (e: StarPrinter.NotReady) {
                    problem = "Could not print $label: ${e.reason}. It will print once this is fixed."
                    break
                } catch (e: StarPrinter.Failed) {
                    // Try again, but not for ever: after three sends, ask staff to check instead of printing more copies.
                    val sends = (failedSends[id] ?: 0) + 1
                    failedSends[id] = sends
                    if (sends < 3) { problem = "$label may not have printed: ${e.reason}. It will be sent again."; break }
                    doubtful = true
                } catch (e: Exception) {
                    problem = "Could not print $label. Check that the printer is on, has paper and is at ${p.printerIp}."
                    break
                }
                failedSends.remove(id)
                if (doubtful) { Alerts.checkTicket(this, id, label); if (p.sound) Alerts.buzz(this, 3) }
                printedAt[id] = now
                printed++
            }
            try { api.printed(type, id); printedAt.remove(id) } catch (_: Exception) { /* told again on the next check */ }
        }
        Alerts.problem(this, problem)
        // Sound when a problem starts, then only every few minutes: the message stays on screen meanwhile.
        if (problem == null) lastProblemSound = 0L
        else if (p.sound && now - lastProblemSound >= PROBLEM_SOUND_EVERY) { Alerts.buzz(this, 1); lastProblemSound = now }
        setStatus(when {
            problem != null -> "Printer problem: check the printer"
            printed > 0 && unchecked -> "Printed $printed, but the printer sends no status: paper check is off"
            printed > 0 -> "Printed $printed ${if (printed == 1) "ticket" else "tickets"}"
            else -> "Connected, watching for orders"
        })
    }

    companion object {
        private const val PROBLEM_SOUND_EVERY = 5 * 60_000L
        const val ACTION_STATUS = "com.himalayancuisine.tablet.STATUS"
        const val ACTION_SILENCE = "com.himalayancuisine.tablet.SILENCE"
        fun start(ctx: Context) {
            val i = Intent(ctx, PrintService::class.java)
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
        }
    }
}
