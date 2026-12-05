package com.himalayancuisine.tablet

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

/**
 * The website's dashboard in full screen (orders, reservations, menu...), with a status bar on top
 * showing whether printing works, and a button to the printer settings. The screen stays on.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var status: TextView
    private lateinit var silenceButton: Button
    private lateinit var reloadButton: Button
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) { showStatus() }
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#2B1810")
        Alerts.channels(this)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#2B1810"))
            setPadding(dp(14), dp(4), dp(8), dp(4))
        }
        status = TextView(this).apply { setTextColor(Color.WHITE); textSize = 14f; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }
        bar.addView(status, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        fun barButton(label: String, onClick: () -> Unit) = Button(this).apply {
            text = label; isAllCaps = false; setTextColor(Color.parseColor("#2B1810")); typeface = Typeface.DEFAULT_BOLD
            setBackgroundColor(Color.parseColor("#FFD21A")); setPadding(dp(14), 0, dp(14), 0)
            setOnClickListener { onClick() }
        }
        bar.addView(barButton("Punch") { web.loadUrl("${Prefs(this).siteUrl}/admin/punch") }, LinearLayout.LayoutParams(WRAP_CONTENT, dp(40)).apply { marginEnd = dp(8) })
        bar.addView(barButton("Dashboard") { web.loadUrl("${Prefs(this).siteUrl}/admin") }, LinearLayout.LayoutParams(WRAP_CONTENT, dp(40)).apply { marginEnd = dp(8) })
        // Only shown while ringing. It takes the place of Reload, so the bar also fits a phone.
        silenceButton = barButton("Silence") { startService(Intent(this, PrintService::class.java).setAction(PrintService.ACTION_SILENCE)) }
        silenceButton.visibility = View.GONE
        bar.addView(silenceButton, LinearLayout.LayoutParams(WRAP_CONTENT, dp(40)).apply { marginEnd = dp(8) })
        reloadButton = barButton("Reload") { web.reload() }
        bar.addView(reloadButton, LinearLayout.LayoutParams(WRAP_CONTENT, dp(40)).apply { marginEnd = dp(8) })
        bar.addView(barButton("Printer settings") { startActivity(Intent(this, SettingsActivity::class.java)) }, LinearLayout.LayoutParams(WRAP_CONTENT, dp(40)))
        root.addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, dp(52)))

        web = WebView(this)
        root.addView(web, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        setContentView(root)
        setupWeb()

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        PrintService.start(this)
        if (savedInstanceState == null) {
            web.loadUrl("${Prefs(this).siteUrl}/admin")
            val p = Prefs(this)
            // A phone used only for alerts (both print switches off) needs no printer address.
            if (!p.ready || (p.printerIp.isBlank() && (p.printOrders || p.printReservations))) startActivity(Intent(this, SettingsActivity::class.java))
        } else web.restoreState(savedInstanceState)
    }

    private fun setupWeb() {
        CookieManager.getInstance().setAcceptCookie(true)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setSupportZoom(false)
            userAgentString = "$userAgentString HimalayanOrders/1.0"
        }
        val host = Uri.parse(Prefs(this).siteUrl).host
        web.webViewClient = object : WebViewClient() {
            // Pages of our website open here; phone numbers, emails, maps and other sites open in their own apps.
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                val ours = (u.scheme == "https") && (u.host == host || u.host == "www.$host" || "www.${u.host}" == host)
                if (ours) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: Exception) {}
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            // Photo and video uploads in the dashboard.
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                return try { startActivityForResult(params.createIntent(), REQ_FILE); true } catch (e: Exception) { fileCallback = null; false }
            }
        }
        // "Download CSV" and other downloads go to the Downloads folder.
        web.setDownloadListener { url, ua, cd, mime, _ ->
            try {
                val name = URLUtil.guessFileName(url, cd, mime)
                val r = DownloadManager.Request(Uri.parse(url))
                    .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                    .addRequestHeader("User-Agent", ua)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                getSystemService(DownloadManager::class.java).enqueue(r)
                Toast.makeText(this, "Downloading $name", Toast.LENGTH_SHORT).show()
            } catch (e: Exception) { Toast.makeText(this, "Could not download", Toast.LENGTH_SHORT).show() }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_FILE) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
            return
        }
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
    }

    private fun showStatus() {
        status.text = Prefs(this).status
        silenceButton.visibility = if (Ringer.ringing) View.VISIBLE else View.GONE
        reloadButton.visibility = if (Ringer.ringing) View.GONE else View.VISIBLE
    }

    override fun onResume() {
        super.onResume()
        showStatus()
        val f = IntentFilter(PrintService.ACTION_STATUS)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(statusReceiver, f, Context.RECEIVER_NOT_EXPORTED) else registerReceiver(statusReceiver, f)
        PrintService.start(this)
        CookieManager.getInstance().flush()
    }

    override fun onPause() {
        try { unregisterReceiver(statusReceiver) } catch (_: Exception) {}
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else @Suppress("DEPRECATION") super.onBackPressed()
    }

    companion object { private const val REQ_FILE = 7 }
}
