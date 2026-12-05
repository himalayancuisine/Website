package com.himalayancuisine.tablet

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

/** Printer settings: website, printing key, printer address, copies, paper, alerts, and a test print. */
@SuppressLint("UseSwitchCompatOrMaterialCode", "SetTextI18n")
class SettingsActivity : Activity() {
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val p = Prefs(this)
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(24), dp(20), dp(24), dp(32)) }
        val scroll = ScrollView(this).apply { addView(col); setBackgroundColor(Color.WHITE) }
        setContentView(scroll)

        fun heading(t: String) = col.addView(TextView(this).apply {
            text = t; textSize = 22f; typeface = Typeface.DEFAULT_BOLD; setTextColor(Color.parseColor("#2B1810")); setPadding(0, dp(18), 0, dp(6))
        })
        fun hint(t: String) = col.addView(TextView(this).apply { text = t; textSize = 14f; setTextColor(Color.DKGRAY); setPadding(0, 0, 0, dp(8)) })
        fun field(label: String, value: String, type: Int = InputType.TYPE_CLASS_TEXT): EditText {
            col.addView(TextView(this).apply { text = label; textSize = 15f; typeface = Typeface.DEFAULT_BOLD; setPadding(0, dp(10), 0, dp(2)) })
            return EditText(this).apply { setText(value); inputType = type; setSingleLine(true); textSize = 17f }.also { col.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
        }
        fun toggle(label: String, on: Boolean) = Switch(this).apply { text = label; isChecked = on; textSize = 16f; setPadding(0, dp(10), 0, dp(10)) }.also { col.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) }
        fun button(label: String, primary: Boolean = false, onClick: () -> Unit) = Button(this).apply {
            text = label; isAllCaps = false; textSize = 16f; typeface = Typeface.DEFAULT_BOLD
            setTextColor(if (primary) Color.WHITE else Color.parseColor("#2B1810"))
            setBackgroundColor(Color.parseColor(if (primary) "#9A4F26" else "#FFD21A"))
            setOnClickListener { onClick() }
        }.also { col.addView(it, LinearLayout.LayoutParams(MATCH_PARENT, dp(52)).apply { topMargin = dp(12) }) }

        col.addView(TextView(this).apply { text = "Printer settings"; textSize = 28f; typeface = Typeface.DEFAULT_BOLD; setTextColor(Color.parseColor("#9A4F26")) })
        val statusLine = TextView(this).apply { text = p.status; textSize = 14f; setTextColor(Color.DKGRAY); setPadding(0, dp(4), 0, 0) }
        col.addView(statusLine)

        heading("Website")
        val site = field("Website address", p.siteUrl, InputType.TYPE_TEXT_VARIATION_URI)
        val key = field("Printing key", p.printKey, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD)
        hint("Find the key on the website: Dashboard > Settings > Tablet printing. Copy it there and paste it here.")

        heading("Printer")
        val ip = field("Printer IP address", p.printerIp, InputType.TYPE_CLASS_TEXT)
        hint("Hold the FEED button while switching the printer on: it prints a page with its IP address. Give the printer a fixed address in your router so it never changes.")
        val port = field("Port", p.printerPort.toString(), InputType.TYPE_CLASS_NUMBER)
        val copies = field("Copies of each order ticket (1 to 5)", p.orderCopies.toString(), InputType.TYPE_CLASS_NUMBER)
        col.addView(TextView(this).apply { text = "Paper width"; textSize = 15f; typeface = Typeface.DEFAULT_BOLD; setPadding(0, dp(10), 0, 0) })
        val paper = RadioGroup(this).apply { orientation = RadioGroup.HORIZONTAL }
        val r80 = RadioButton(this).apply { text = "80 mm"; id = 80; textSize = 16f }
        val r58 = RadioButton(this).apply { text = "58 mm"; id = 58; textSize = 16f }
        paper.addView(r80); paper.addView(r58); paper.check(if (p.paperMm == 58) 58 else 80)
        col.addView(paper)

        heading("What prints and sounds")
        val tOrders = toggle("Print new orders automatically", p.printOrders)
        val tRes = toggle("Print reservations when you confirm them", p.printReservations)
        val tSheets = toggle("Print staff timesheets (15th and end of month)", p.printTimesheets)
        val tSound = toggle("Ring and vibrate for new orders and reservation requests", p.sound)
        val tRemind = toggle("Keep ringing until they are handled, or you tap Silence", p.remind)

        fun save(): Boolean {
            val s = site.text.toString().trim().trimEnd('/')
            if (!s.startsWith("https://")) { Toast.makeText(this, "The website address must start with https://", Toast.LENGTH_LONG).show(); return false }
            p.siteUrl = s; p.printKey = key.text.toString(); p.printerIp = ip.text.toString()
            p.printerPort = port.text.toString().toIntOrNull() ?: 9100
            p.orderCopies = copies.text.toString().toIntOrNull() ?: 1
            p.paperMm = paper.checkedRadioButtonId
            p.printOrders = tOrders.isChecked; p.printReservations = tRes.isChecked; p.printTimesheets = tSheets.isChecked; p.sound = tSound.isChecked; p.remind = tRemind.isChecked
            return true
        }

        button("Save", primary = true) { if (save()) { PrintService.start(this); Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show(); finish() } }
        button("Test print") {
            if (!save()) return@button
            statusLine.text = "Printing a test page..."
            Thread {
                val msg = try {
                    val bmp = TicketRenderer.render(TicketRenderer.testTicket(p.printerIp, p.paperMm), p.printWidth)
                    val printer = "${p.printerIp}:${p.printerPort}"
                    when (StarPrinter.print(p.printerIp, p.printerPort, bmp, 1)) {
                        StarPrinter.Result.CONFIRMED -> { p.statusPrinter = printer; "Test page printed. The paper and cover check is working." }
                        StarPrinter.Result.NO_STATUS -> { p.statusPrinter = ""; "Test page sent. This printer sent no status, so the paper and cover check is OFF." }
                        StarPrinter.Result.UNCONFIRMED -> "Test page sent, but the printer did not confirm it. Check that it came out."
                    }
                } catch (e: StarPrinter.NotReady) { "Not printed: ${e.reason}."
                } catch (e: StarPrinter.Failed) { "The test page may not have printed: ${e.reason}."
                } catch (e: Exception) { "Could not print: ${e.message ?: "printer not reachable"}. Check the IP address and that the tablet is on the same network." }
                runOnUiThread { statusLine.text = msg; Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }
            }.start()
        }
        button("Check website connection") {
            if (!save()) return@button
            statusLine.text = "Checking..."
            Thread {
                val msg = try {
                    val q = Api(p).queue()
                    val a = q.optJSONObject("alerts")
                    "Connected. Tickets to print: ${q.optJSONArray("jobs")?.length() ?: 0}. " +
                        "New orders waiting: ${a?.optJSONArray("orders")?.length() ?: 0}. " +
                        "Reservation requests waiting: ${a?.optJSONArray("reservations")?.length() ?: 0}."
                }
                catch (e: Exception) { "Not connected: ${e.message}" }
                runOnUiThread { statusLine.text = msg }
            }.start()
        }
        button("Keep running in the background (battery setting)") {
            val pm = getSystemService(PowerManager::class.java)
            if (pm.isIgnoringBatteryOptimizations(packageName)) Toast.makeText(this, "Already set. The app keeps running.", Toast.LENGTH_LONG).show()
            else try {
                // Opens this app's page in Android settings; no special permission is needed for that.
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                Toast.makeText(this, "Tap Battery, then choose Unrestricted.", Toast.LENGTH_LONG).show()
            } catch (e: Exception) { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
        }
        button("Back to the dashboard") { finish() }
        col.addView(TextView(this).apply { text = "Himalayan Orders 1.6"; gravity = Gravity.CENTER; setTextColor(Color.GRAY); setPadding(0, dp(18), 0, 0) })
    }
}
