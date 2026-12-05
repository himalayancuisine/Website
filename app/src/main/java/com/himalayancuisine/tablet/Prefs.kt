package com.himalayancuisine.tablet

import android.content.Context
import android.content.SharedPreferences

/** Everything the restaurant sets on the Printer settings screen, kept on the tablet. */
class Prefs(context: Context) {
    private val p: SharedPreferences = context.getSharedPreferences("himalayan", Context.MODE_PRIVATE)

    var siteUrl: String
        get() = siteAddress(p.getString("site", DEFAULT_SITE)!!)
        set(v) = p.edit().putString("site", siteAddress(v)).apply()
    var printKey: String
        get() = p.getString("key", "")!!.trim()
        set(v) = p.edit().putString("key", v.trim()).apply()
    var printerIp: String
        get() = p.getString("ip", "")!!.trim()
        set(v) = p.edit().putString("ip", v.trim()).apply()
    var printerPort: Int
        get() = p.getInt("port", 9100)
        set(v) = p.edit().putInt("port", v).apply()
    var orderCopies: Int
        get() = p.getInt("copies", 1).coerceIn(1, 5)
        set(v) = p.edit().putInt("copies", v.coerceIn(1, 5)).apply()
    var paperMm: Int
        get() = p.getInt("paper", 80)
        set(v) = p.edit().putInt("paper", if (v == 58) 58 else 80).apply()
    var printOrders: Boolean
        get() = p.getBoolean("printOrders", true)
        set(v) = p.edit().putBoolean("printOrders", v).apply()
    var printReservations: Boolean
        get() = p.getBoolean("printReservations", true)
        set(v) = p.edit().putBoolean("printReservations", v).apply()
    var printTimesheets: Boolean
        get() = p.getBoolean("printTimesheets", true)
        set(v) = p.edit().putBoolean("printTimesheets", v).apply()
    var sound: Boolean
        get() = p.getBoolean("sound", true)
        set(v) = p.edit().putBoolean("sound", v).apply()
    var remind: Boolean
        get() = p.getBoolean("remind", true)
        set(v) = p.edit().putBoolean("remind", v).apply()

    /** Orders and reservation requests the tablet has already sounded an alert for. */
    var alerted: Set<String>
        get() = p.getStringSet("alerted", emptySet())!!.toSet()
        set(v) = p.edit().putStringSet("alerted", v.toList().takeLast(300).toSet()).apply()

    /** Waiting orders and requests someone tapped "Silence" for. */
    var silenced: Set<String>
        get() = p.getStringSet("silenced", emptySet())!!.toSet()
        set(v) = p.edit().putStringSet("silenced", v.toSet()).apply()

    /** Latest status line shown at the top of the app. */
    var status: String
        get() = p.getString("status", "Starting...")!!
        set(v) = p.edit().putString("status", v).apply()

    /** The printer ("ip:port") that has answered a status check, so silence from it means trouble. */
    var statusPrinter: String
        get() = p.getString("statusPrinter", "")!!
        set(v) = p.edit().putString("statusPrinter", v).apply()

    /** Dots across the paper: 576 for 80 mm rolls, 416 for 58 mm rolls (203 dpi). */
    val printWidth: Int get() = if (paperMm == 58) 416 else 576

    val ready: Boolean get() = printKey.length >= 24 && siteUrl.startsWith("https://")

    companion object {
        const val DEFAULT_SITE = "https://www.himalayancuisinesmtx.com"

        /**
         * The website sends the address without "www" on to the one with it, and Android drops the
         * printing key on such a move. So the old address, also when already saved, means the new one.
         */
        fun siteAddress(typed: String): String {
            val s = typed.trim().trimEnd('/')
            return if (s.equals("https://himalayancuisinesmtx.com", ignoreCase = true)) DEFAULT_SITE else s
        }
    }
}
