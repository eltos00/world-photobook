package com.eltos00.worldphotobook

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.SslErrorHandler
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.net.http.SslError
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import android.os.SystemClock
import kotlin.math.abs

class MangaBrowserActivity : AppCompatActivity() {
    private val preferences by lazy { getSharedPreferences("manga-controls", MODE_PRIVATE) }
    private val handler = Handler(Looper.getMainLooper())
    private val gold = 0xffe9c46a.toInt()
    private val names = listOf("返回漫畫書架", "記錄閱讀位置", "原站章節目錄", "網頁返回", "重新整理", "全螢幕", "隱藏工具列", "閱讀設定")
    private lateinit var root: FrameLayout
    private lateinit var browser: WebView
    private lateinit var controls: LinearLayout
    private lateinit var work: String
    private lateinit var original: String
    private var lastUrl: String? = null
    private var completed = false
    private var failed = false
    private var restoring = false
    private var restoreUrl: String? = null
    private var restoreY = 0
    private var generation = 0
    private var navigationAt = 0L
    private var restoreScrollFloor = 0
    private lateinit var target: String
    private var workTitle = ""
    private var knownChapter = ""
    private val events = ArrayDeque<JSONObject>()
    private var positionSignature: List<Any?>? = null
    private var restoreResult = "chapter-only"
    private var requestResult = "loading"
    private var fullscreen = false
    private val savePending = Runnable { save() }
    private val resize = View.OnLayoutChangeListener { _,_,_,_,_,_,_,_,_ -> place() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val requestedWork = intent.getStringExtra("work")
        val originalLink = MangaPosition.publicUrl(intent.getStringExtra("original"))
        val url = MangaPosition.publicUrl(intent.getStringExtra("url"))
        if (!MangaPosition.validWork(requestedWork) || originalLink == null || url == null) {
            finish()
            return
        }
        work = requireNotNull(requestedWork)
        original = originalLink
        target = url
        workTitle = intent.getStringExtra("workTitle").orEmpty()
        knownChapter = intent.getStringExtra("knownChapter").orEmpty()
        if (intent.getBooleanExtra("restore", false)) {
            val previous = MangaPosition.find(MangaPosition.read(this, work), url)
            if (previous != null) {
                restoreUrl = url
                restoreY = previous.optInt("scrollY").coerceAtLeast(0)
            }
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applyBrightness()
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        browser = object : WebView(this) {
            override fun onScrollChanged(left: Int, top: Int, oldLeft: Int, oldTop: Int) {
                super.onScrollChanged(left, top, oldLeft, oldTop)
                if (!restoring && completed) {
                    restoreScrollFloor = 0
                    handler.removeCallbacks(savePending)
                    handler.postDelayed(savePending, 600)
                }
            }
        }
        browser.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            safeBrowsingEnabled = true
        }
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(browser, false)
        browser.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                MangaPosition.publicUrl(request.url.toString()) == null
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                handler.removeCallbacks(savePending)
                generation++
                restoreScrollFloor = 0
                navigationAt = SystemClock.elapsedRealtime()
                event("navigation-start", url)
                completed = false
                failed = false
                restoring = false
                lastUrl = url
                requestResult = "loading"
            }
            override fun onPageFinished(view: WebView, url: String) {
                if (failed || url != view.url || MangaPosition.publicUrl(url) == null) return
                lastUrl = url
                completed = true
                requestResult = "loaded"
                event("navigation-finish", url, requestResult)
                val restoreTarget = restoreUrl
                restoreUrl = null
                if (restoreTarget != null && MangaPosition.key(restoreTarget) == MangaPosition.key(url) && restoreY > 0) {
                    restoring = true
                    restoreScroll(url, generation, 0)
                } else {
                    restoreResult = "chapter-only"
                    save()
                }
            }
            override fun doUpdateVisitedHistory(view: WebView, url: String, reload: Boolean) {
                if (completed && !reload && MangaPosition.publicUrl(url) != null && url == view.url && url != lastUrl) {
                    lastUrl = url
                    navigationAt = SystemClock.elapsedRealtime()
                    restoreScrollFloor = 0
                    event("history-navigation", url)
                    restoreResult = "chapter-only"
                    save()
                }
            }
            override fun onReceivedSslError(view: WebView, request: SslErrorHandler, error: SslError) {
                request.cancel()
                failed = true
                completed = false
                requestResult = "ssl-cancelled"
                event("navigation-error", lastUrl, requestResult)
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) {
                    failed = true
                    completed = false
                    requestResult = "network-error-${error.errorCode}"
                    event("navigation-error", request.url.toString(), requestResult)
                }
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: android.webkit.WebResourceResponse) {
                if (request.isForMainFrame) {
                    failed = true
                    completed = false
                    requestResult = "http-${response.statusCode}"
                    event("navigation-error", request.url.toString(), requestResult)
                }
            }
        }
        root.addView(browser, FrameLayout.LayoutParams(-1, -1))
        controls = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(controls, FrameLayout.LayoutParams(-2, -2))
        root.addOnLayoutChangeListener(resize)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            place()
            insets
        }
        setContentView(root)
        renderTools()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { previousPage() }
        })
        browser.loadUrl(url)
    }

    private fun event(name: String, url: String?, result: String? = null) {
        if (events.size >= 36) events.removeFirst()
        events.addLast(JSONObject().put("event", name).put("at", System.currentTimeMillis())
            .put("ms", if (navigationAt == 0L) 0 else SystemClock.elapsedRealtime() - navigationAt)
            .put("url", MangaPosition.diagnosticUrl(url)).put("result", result))
    }

    private fun restoreScroll(url: String, revision: Int, attempt: Int) {
        handler.postDelayed({
            if (!completed || generation != revision || lastUrl != url) return@postDelayed
            browser.scrollTo(0, restoreY)
            if (abs(browser.scrollY - restoreY) <= 8) {
                restoreResult = "scroll-restored"
            } else if (attempt < 4) {
                restoreScroll(url, revision, attempt + 1)
                return@postDelayed
            } else {
                restoreResult = "chapter-only"
                restoreScrollFloor = restoreY
            }
            restoring = false
            event("position-restore", url, restoreResult)
            save()
        }, if (attempt == 0) 100 else 350)
    }

    private fun save(): Boolean {
        if (!completed || restoring) return false
        val url = MangaPosition.savedUrl(lastUrl)
        if (url == null || !MangaPosition.sameSite(url, original) && MangaPosition.key(url) != MangaPosition.key(target)) {
            event("position-write", lastUrl, "unrelated-or-private-url")
            return false
        }
        val title = browser.title.orEmpty().trim().take(200)
        val label = MangaPosition.chapterLabel(url, original, target, knownChapter, workTitle, title)
        val scroll = maxOf(browser.scrollY, restoreScrollFloor)
        val signature = listOf(url, title, label, scroll, restoreResult)
        if (positionSignature == signature) return true
        val stored = MangaPosition.write(this, work, JSONObject().put("workId", work).put("url", url)
            .put("original", MangaPosition.savedUrl(original)).put("title", title)
            .put("chapter", label).put("chapterNumber", MangaPosition.chapterNumber(label))
            .put("confirmedChapter", label != null)
            .put("page", JSONObject.NULL).put("scrollY", scroll)
            .put("mode", if (scroll > 0) "scroll" else "chapter-only")
            .put("restore", restoreResult).put("at", System.currentTimeMillis()))
        if (stored) positionSignature = signature
        event("chapter-identification", url, if (label == null) "visited-page" else "confirmed")
        event("position-write", url, if (stored) "saved" else "failed")
        return stored
    }

    override fun onConfigurationChanged(config: android.content.res.Configuration) {
        super.onConfigurationChanged(config)
        if (::controls.isInitialized) controls.post { renderTools() }
    }

    override fun onPause() {
        if (::browser.isInitialized) {
            handler.removeCallbacks(savePending)
            if (!leaving) MangaPosition.writeDiagnostic(this, work, diagnostic(false, save()))
            browser.onPause()
        }
        super.onPause()
    }
    override fun onResume() {
        super.onResume()
        if (::browser.isInitialized) browser.onResume()
    }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (::browser.isInitialized) {
            root.removeView(browser)
            browser.destroy()
        }
        super.onDestroy()
    }

    private fun diagnostic(shelf: Boolean, saved: Boolean) = JSONObject().put("shelf", shelf)
        .put("saved", saved).put("load", requestResult).put("restore", restoreResult)
        .put("url", MangaPosition.diagnosticUrl(lastUrl)).put("events", JSONArray(events.toList()))

    private var leaving = false

    private fun leave(shelf: Boolean) {
        val report = diagnostic(shelf, save())
        val stored = MangaPosition.writeDiagnostic(this, work, report)
        leaving = true
        report.put("diagnosticSaved", stored)
        setResult(RESULT_OK, Intent().putExtra("diagnostic", report.toString()))
        finish()
    }

    private fun previousPage() {
        if (browser.canGoBack()) {
            save()
            browser.goBack()
        } else leave(false)
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    private fun order() = preferences.getString("order", "0,1,2,3,4,5,6,7")!!
        .split(',').mapNotNull { it.toIntOrNull()?.takeIf { item -> item in names.indices } }.distinct()
    private fun visible(index: Int) = preferences.getBoolean("tool-$index", true)

    private fun tile(label: String, symbol: String, size: Int, action: () -> Unit): TextView {
        return TextView(this).apply {
            contentDescription = label
            text = symbol
            textSize = 20f
            gravity = Gravity.CENTER
            setTextColor(gold)
            background = GradientDrawable().apply {
                setColor(0xff14100f.toInt())
                cornerRadius = dp(12).toFloat()
                setStroke(dp(1), 0xff80633a.toInt())
            }
            alpha = preferences.getInt("opacity", 84) / 100f
            layoutParams = LinearLayout.LayoutParams(dp(size), dp(size)).also { it.bottomMargin = dp(3) }
            setOnClickListener { action() }
        }
    }

    private fun renderTools() {
        controls.removeAllViews()
        val collapsed = preferences.getBoolean("collapsed", false)
        val size = preferences.getInt("size", 44)
        val handle = tile(if (collapsed) "展開工具列" else "拖曳工具列", if (collapsed) "●" else "⋮", size) {
            if (collapsed) preferences.edit().putBoolean("collapsed", false).apply()
            else settings()
            renderTools()
        }
        var downX = 0f
        var downY = 0f
        var initialY = 0f
        var dragged = false
        handle.setOnTouchListener { view, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = event.rawX; downY = event.rawY; initialY = controls.y; dragged = false; true }
                MotionEvent.ACTION_MOVE -> {
                    if (abs(event.rawX - downX) + abs(event.rawY - downY) > dp(6)) dragged = true
                    if (dragged) {
                        controls.x = (event.rawX - controls.width / 2).coerceIn(0f, (root.width-controls.width).coerceAtLeast(0).toFloat())
                        controls.y = (initialY + event.rawY - downY).coerceIn(0f, (root.height-controls.height).coerceAtLeast(0).toFloat())
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (dragged) {
                        preferences.edit().putBoolean("left", controls.x+controls.width/2 < root.width/2)
                            .putFloat("top", controls.y / (root.height-controls.height).coerceAtLeast(1)).apply()
                        place()
                    } else if (event.actionMasked == MotionEvent.ACTION_UP) view.performClick()
                    true
                }
                else -> false
            }
        }
        controls.addView(handle)
        if (!collapsed) {
            val scroller = android.widget.ScrollView(this).apply { isVerticalScrollBarEnabled = false }
            val buttons = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            val symbols = listOf("⌂", "◇", "☰", "‹", "⟳", "⛶", "−", "⚙")
            for (item in order().filter(::visible)) buttons.addView(tile(names[item], symbols[item], size) { runTool(item) })
            scroller.addView(buttons)
            val maxHeight = (resources.displayMetrics.heightPixels - dp(size + 72)).coerceAtLeast(dp(size * 2))
            scroller.layoutParams = LinearLayout.LayoutParams(dp(size), minOf(maxHeight, dp((size + 3) * buttons.childCount)))
            controls.addView(scroller)
        }
        controls.post { place() }
    }

    private fun place() {
        if (!::controls.isInitialized || root.width == 0) return
        val remaining = (root.height - root.paddingTop - root.paddingBottom - controls.height).coerceAtLeast(0)
        controls.x = if (preferences.getBoolean("left", false)) (root.paddingLeft + dp(6)).toFloat()
            else (root.width - root.paddingRight - controls.width - dp(6)).coerceAtLeast(0).toFloat()
        controls.y = root.paddingTop + remaining * preferences.getFloat("top", .2f).coerceIn(0f, 1f)
    }

    private fun runTool(index: Int) {
        when (index) {
            0 -> leave(true)
            1 -> Toast.makeText(this, if (save()) "已保存原站位置" else "目前頁面尚無可保存的位置", Toast.LENGTH_SHORT).show()
            2 -> { save(); browser.loadUrl(original) }
            3 -> previousPage()
            4 -> { save(); browser.reload() }
            5 -> {
                fullscreen = !fullscreen
                WindowCompat.getInsetsController(window, root).apply {
                    systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    if (fullscreen) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
                }
            }
            6 -> { preferences.edit().putBoolean("collapsed", true).apply(); renderTools() }
            7 -> settings()
        }
    }

    private fun applyBrightness() {
        window.attributes = window.attributes.apply { screenBrightness = preferences.getFloat("brightness", -1f) }
    }
    private fun settings() {
        AlertDialog.Builder(this).setTitle("閱讀工具列").setItems(arrayOf("顯示按鈕", "調整按鈕順序", "按鈕透明度", "按鈕大小", "閱讀亮度", "切換停靠側")) { _, choice ->
            when (choice) {
                0 -> AlertDialog.Builder(this).setTitle("顯示按鈕").setMultiChoiceItems(names.toTypedArray(), BooleanArray(names.size, ::visible)) { _, i, checked ->
                    preferences.edit().putBoolean("tool-$i", checked).apply()
                }.setPositiveButton("完成") { _, _ -> renderTools() }.show()
                1 -> AlertDialog.Builder(this).setTitle("選取要移到最上方的按鈕").setItems(names.toTypedArray()) { _, index ->
                    preferences.edit().putString("order", (listOf(index)+order().filter { it != index }).joinToString(",")).apply(); renderTools()
                }.show()
                2 -> AlertDialog.Builder(this).setTitle("透明度").setItems(arrayOf("50%", "70%", "85%", "100%")) { _, index ->
                    preferences.edit().putInt("opacity", listOf(50,70,85,100)[index]).apply(); renderTools()
                }.show()
                3 -> AlertDialog.Builder(this).setTitle("按鈕大小").setItems(arrayOf("小", "中", "大")) { _, index ->
                    preferences.edit().putInt("size", listOf(40,44,52)[index]).apply(); renderTools()
                }.show()
                4 -> AlertDialog.Builder(this).setTitle("閱讀亮度").setItems(arrayOf("系統預設", "暗", "中", "亮")) { _, index ->
                    preferences.edit().putFloat("brightness", listOf(-1f,.22f,.52f,.85f)[index]).apply(); applyBrightness()
                }.show()
                5 -> { preferences.edit().putBoolean("left", !preferences.getBoolean("left", false)).apply(); place() }
            }
        }.show()
    }
}
