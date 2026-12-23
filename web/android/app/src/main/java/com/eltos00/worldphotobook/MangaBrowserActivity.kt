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
import org.json.JSONObject
import kotlin.math.abs

class MangaBrowserActivity : AppCompatActivity() {
    private val preferences by lazy { getSharedPreferences("manga-controls", MODE_PRIVATE) }
    private val handler = Handler(Looper.getMainLooper())
    private val gold = 0xffe9c46a.toInt()
    private val names = listOf("返回漫畫書架", "記錄閱讀位置", "原站章節目錄", "網頁返回", "重新整理", "全螢幕", "隱藏工具列", "閱讀設定", "擷取章節", "設定封面", "匯入作品", "只看漫畫")
    private lateinit var root: FrameLayout
    private lateinit var browser: WebView
    private lateinit var controls: LinearLayout
    private lateinit var work: String
    private lateinit var original: String
    private var lastUrl: String? = null
    private var currentTitle: String? = null
    private var navigationCount = 0
    // 主框架最後 HTTP 狀態；WebView 只在 HTTP 錯誤時提供確切狀態碼，成功載入維持未知 -1。
    private var httpStatus = -1
    private var saveResult = "not-saved"
    private var completed = false
    private var failed = false
    private var restoring = false
    private var restoreUrl: String? = null
    private var restoreY = 0
    private var restoreGeneration = 0
    private var restoreResult = "chapter-only"
    private var requestResult = "loading"
    private var fullscreen = false
    private val pageSession by lazy { intent.getBooleanExtra("pageSession", false) }
    private val autoPages by lazy { pageSession && intent.getBooleanExtra("autoPages",false) }
    private var collector: ChapterCollector? = null
    private val startPage by lazy { MangaPosition.chapterKey(intent.getStringExtra("url").orEmpty()) }
    private val pageScript by lazy { assets.open("chapter-pages.js").bufferedReader().use { it.readText() } }
    private val pageRows = sortedMapOf<Int,JSONObject>()
    private var scanRetries = 0
    private val scanPage = Runnable { scan(false) }
    private fun queueScan() {
        if (!pageSession || autoPages) return
        scanRetries = 3
        handler.removeCallbacks(scanPage)
        handler.postDelayed(scanPage, 850)
    }
    private fun scan(manual: Boolean) {
        val url = MangaPosition.savedUrl(browser.url) ?: return
        fun tip(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()
        if (!completed || failed || MangaPosition.chapterKey(url) != startPage) {
            if (manual) tip("請回到所選章節，等待頁面載入")
            return
        }
        val number = MangaPosition.pageNumber(url) ?: if (url == startPage) 1 else return
        if (number !in 1..500) return
        fun retry() {
            if (!manual && scanRetries > 0 && hasWindowFocus()) {
                scanRetries--
                handler.removeCallbacks(scanPage)
                handler.postDelayed(scanPage, 1100)
            }
        }
        browser.evaluateJavascript(pageScript) { raw ->
            if (isFinishing || isDestroyed || browser.url != url) return@evaluateJavascript
            val row = runCatching { JSONObject(raw) }.getOrNull()
            val image = MangaPosition.savedUrl(row?.optString("image"))
            if (row == null || row.optString("page") != url || image == null || java.net.URI(image).rawQuery != null) {
                if (row?.optString("state") == "uncertain") retry()
                if (manual) tip("無法確認圖片，請等待載入、手動翻頁或保留原站閱讀")
                return@evaluateJavascript
            }
            if (pageRows.any { it.key != number && it.value.optString("image") == image }) {
                retry()
                if (manual) tip("仍顯示上一張圖片，請稍後再收錄")
                return@evaluateJavascript
            }
            val fresh = !pageRows.containsKey(number)
            pageRows[number] = JSONObject().put("number",number).put("url",url).put("image",image)
            if (manual || fresh) tip("第 $number 頁 · 已整理 ${pageRows.size} 頁")
            val next = MangaPosition.savedUrl(row.optString("next"))
            if (fresh && next != null && number < 500 && MangaPosition.chapterKey(next) == startPage &&
                MangaPosition.pageNumber(next) == number+1) {
                handler.postDelayed({
                    if (!isFinishing && !isDestroyed && browser.url == url && hasWindowFocus()) browser.loadUrl(next)
                }, 1400)
            }
        }
    }
    private val collectScript by lazy { assets.open("manga-collect.js").bufferedReader().use { it.readText() } }
    private val focusScript by lazy { assets.open("manga-focus.js").bufferedReader().use { it.readText() } }
    private var focus = true
    private fun applyFocus(notify: Boolean = false) {
        browser.evaluateJavascript("$focusScript($focus)") { value ->
            if (notify && !isFinishing) {
                val message = when {
                    !focus -> "已恢復原站排版，仍阻擋彈窗"
                    value == "true" -> "只看漫畫已開啟"
                    else -> "已開啟，辨識到漫畫頁面後自動精簡"
                }
                Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private var coverCapture: JSONObject? = null
    private var manualCover = false
    private var collecting = false
    private var queuedImport: (() -> Unit)? = null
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
        focus = preferences.getBoolean("focus-$work",true)
        original = originalLink
        val stored = MangaPosition.read(this, work)
        val history = stored.optJSONArray("history")
        val previous = (0 until (history?.length() ?: 0)).asSequence().mapNotNull { history?.optJSONObject(it) }
            .firstOrNull { it.optString("url") == url } ?: stored.optJSONObject("latest")
        if (intent.getBooleanExtra("restore", false) && previous?.optString("url") == url) {
            restoreUrl = url
            restoreY = previous.optInt("scrollY").coerceAtLeast(0)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applyBrightness()
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        browser = object : WebView(this) {
            override fun onScrollChanged(left: Int, top: Int, oldLeft: Int, oldTop: Int) {
                super.onScrollChanged(left, top, oldLeft, oldTop)
                if (!restoring && completed) {
                    handler.removeCallbacks(savePending)
                    handler.postDelayed(savePending, 600)
                }
            }
        }
        browser.setOnLongClickListener {
            if (!manualCover) return@setOnLongClickListener false
            val image = browser.hitTestResult
            if (image.type !in setOf(WebView.HitTestResult.IMAGE_TYPE, WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)) {
                Toast.makeText(this, "請長按目前已載入的圖片", Toast.LENGTH_SHORT).show()
                return@setOnLongClickListener true
            }
            val url = MangaPosition.savedUrl(image.extra) ?: return@setOnLongClickListener true
            manualCover = false
            AlertDialog.Builder(this).setTitle("設定作品封面")
                .setMessage("確認你有權使用這張公開圖片。儲存後會鎖定手動封面。")
                .setPositiveButton("設為封面") { _, _ -> collect("cover", url) }
                .setNegativeButton("取消", null).show()
            true
        }
        browser.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(true)
            setGeolocationEnabled(false)
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            safeBrowsingEnabled = true
        }
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(browser, false)
        // 使用者主動觸碰時取消捲動恢復，不與使用者操作搶捲動位置。
        browser.setOnTouchListener { _, event ->
            if (restoring && event.actionMasked == MotionEvent.ACTION_DOWN) {
                cancelRestore("scroll-cancelled-by-user")
                handler.removeCallbacks(savePending)
                handler.postDelayed(savePending, 600)
            }
            false
        }
        // 只接收標題通知，不向第三方頁面暴露任何 JS bridge／API key／本機資料。
        browser.webChromeClient = object : ReaderChrome() {
            override fun onConsoleMessage(message: android.webkit.ConsoleMessage): Boolean {
                collector?.consoleHint(message.message().orEmpty())
                return if(autoPages) true else super.onConsoleMessage(message)
            }
            override fun onReceivedTitle(view: WebView, title: String?) {
                val cleaned = title?.trim()?.take(200)?.takeIf { it.isNotEmpty() } ?: return
                if (cleaned == currentTitle) return
                currentTitle = cleaned
                if (completed && !restoring) {
                    handler.removeCallbacks(savePending)
                    handler.postDelayed(savePending, 600)
                }
            }
        }
        browser.webViewClient = object : ReaderClient() {
            init { install(browser) }
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (MangaPosition.publicUrl(request.url.toString()) == null) return true
                if (!request.isForMainFrame) return false
                fun site(address: String) = java.net.URI(address).host.lowercase().removePrefix("www.").removePrefix("m.")
                val destination = site(request.url.toString())
                return destination != site(url) && destination != site(original)
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                handler.removeCallbacks(savePending)
                cancelRestore("scroll-interrupted")
                completed = false
                failed = false
                httpStatus = -1
                currentTitle = null
                navigationCount++
                lastUrl = url
                requestResult = "loading"
            }
            override fun onPageFinished(view: WebView, url: String) {
                // SPA 可能在載入期間已改網址，以 WebView 目前網址為準。
                val effectiveUrl = view.url ?: url
                if (failed || MangaPosition.publicUrl(effectiveUrl) == null) return
                lastUrl = effectiveUrl
                completed = true
                requestResult = "loaded"
                protectLinks(view)
                if (autoPages) collector?.start() else applyFocus()
                queueScan()
                currentTitle = currentTitle ?: view.title?.trim()?.take(200)?.takeIf { it.isNotEmpty() }
                if (intent.getBooleanExtra("autoCover", false) && MangaCapture.sameWork(effectiveUrl, original)) {
                    handler.postDelayed({ if (lastUrl == effectiveUrl && !collecting) collect("auto") }, 750)
                }
                if (restoreUrl == effectiveUrl && restoreY > 0) {
                    restoreUrl = null
                    scheduleRestore(effectiveUrl, restoreY)
                } else {
                    save()
                }
            }
            override fun doUpdateVisitedHistory(view: WebView, url: String, reload: Boolean) {
                // SPA pushState／hash 導覽不會觸發 onPageStarted，在此記錄並保存。
                if (reload || MangaPosition.publicUrl(url) == null || url != view.url || url == lastUrl) return
                navigationCount++
                lastUrl = url
                queueScan()
                if (completed && !restoring) {
                    // 延遲保存，讓 SPA 隨後更新的標題能一併記錄，避免沿用上一章標題。
                    handler.removeCallbacks(savePending)
                    handler.postDelayed(savePending, 600)
                }
            }
            override fun onReceivedSslError(view: WebView, request: SslErrorHandler, error: SslError) {
                request.cancel()
                failed = true
                completed = false
                requestResult = "ssl-cancelled"
                collector?.finish("network")
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) collector?.resourceError(request.url.toString(),network=error.errorCode)
                if (request.isForMainFrame) {
                    failed = true
                    completed = false
                    requestResult = "network-error"
                    collector?.finish("network")
                }
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: android.webkit.WebResourceResponse) {
                if (!request.isForMainFrame) collector?.resourceError(request.url.toString(),http=response.statusCode)
                if (request.isForMainFrame) {
                    failed = true
                    completed = false
                    httpStatus = response.statusCode
                    requestResult = "http-${response.statusCode}"
                    collector?.finish(requestResult)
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
        if (autoPages) {
            val stop=TextView(this).apply {
                text = "載入中 · 點按停止"
                setTextColor(gold)
                setBackgroundColor(0xe6141010.toInt())
                setPadding(dp(14),dp(14),dp(14),dp(14))
                setOnClickListener { collector?.finish("cancelled") }
            }
            root.addView(stop,FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
            collector=runCatching {
                ChapterCollector(browser,startPage,{ stop.text = "$it · 點按停止" },{ leave(false,it) })
            }.getOrNull()
            if (collector==null) { leave(false,JSONObject().put("state","disk"));return }
            handler.postDelayed({ if (!completed) collector?.finish("timeout") },35000)
        } else renderTools()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if(autoPages) collector?.finish("cancelled") else previousPage() }
        })
        browser.loadUrl(url)
    }

    private fun pageTitle(): String =
        (currentTitle ?: browser.title.orEmpty()).trim().take(200)

    private fun currentIdentity(): PublicCatalog.ChapterIdentity =
        PublicCatalog.identifyChapter(pageTitle(), lastUrl)

    private fun cancelRestore(result: String) {
        if (!restoring) return
        restoreGeneration++
        restoring = false
        restoreResult = result
    }

    /**
     * 捲動恢復多次嘗試：圖片陸續載入會撐高頁面，單次 scrollTo 常被夾住，
     * 因此在 onPageFinished 後延遲重試數次，直到接近目標或用完次數。
     */
    private fun scheduleRestore(url: String, targetY: Int) {
        restoring = true
        restoreResult = "scroll-restoring"
        val generation = ++restoreGeneration
        val delays = listOf(400L, 1_200L, 2_500L, 5_000L)
        delays.forEachIndexed { index, delay ->
            handler.postDelayed({
                if (generation == restoreGeneration && restoring) {
                    if (!completed || lastUrl != url) {
                        cancelRestore("scroll-interrupted")
                    } else {
                        browser.scrollTo(0, targetY)
                        when {
                            abs(browser.scrollY - targetY) <= 8 -> {
                                restoring = false
                                restoreResult = "scroll-restored"
                                save()
                            }
                            index == delays.lastIndex -> {
                                restoring = false
                                restoreResult = if (browser.scrollY > 0) "scroll-partial" else "chapter-only"
                                save()
                            }
                            // 其餘情況等下一次重試（圖片載入後頁面高度可能已足夠）。
                        }
                    }
                }
            }, delay)
        }
    }

    /** 使用者主動離開／保存時先結束捲動恢復，確保目前位置能寫入。 */
    private fun saveNow(): Boolean {
        cancelRestore("scroll-interrupted")
        return save()
    }

    private fun save(): Boolean {
        // 收錄期間自動翻頁並不代表已閱讀。
        if (pageSession) return false
        if (!completed || restoring) {
            saveResult = if (restoring) "restoring" else "not-loaded"
            return false
        }
        val url = MangaPosition.savedUrl(lastUrl)
        if (url == null) {
            // 含敏感參數等不可保存的網址不寫入本機記錄。
            saveResult = "url-not-savable"
            return false
        }
        val title = pageTitle()
        // 無法識別章節時仍保存 URL／標題，並以 identified=false 標記未識別。
        val identity = PublicCatalog.identifyChapter(title, url)
        val catalog = MangaCapture.sameWork(url, original)
        val importedChapter = if (MangaPosition.chapterKey(url) == startPage && !catalog)
            intent.getStringExtra("chapterTitle") else null
        val written = MangaPosition.write(this, work, JSONObject().put("workId", work).put("url", url)
            .put("original", MangaPosition.savedUrl(original)).put("title", title)
            .put("chapter", importedChapter ?: identity.chapter)
            .put("chapterNumber", identity.chapterNumber)
            .put("catalog", catalog).put("identified", importedChapter != null || identity.identified)
            .put("navigationCount", navigationCount).put("httpStatus", httpStatus)
            .put("page", MangaPosition.pageNumber(url) ?: JSONObject.NULL).put("scrollY", browser.scrollY.coerceAtLeast(0))
            .put("mode", if (browser.scrollY > 0) "scroll" else "chapter-only")
            .put("restore", restoreResult).put("at", System.currentTimeMillis()))
        saveResult = if (written) "saved" else "write-failed"
        return written
    }

    override fun onConfigurationChanged(config: android.content.res.Configuration) {
        super.onConfigurationChanged(config)
        if (::controls.isInitialized && !autoPages) controls.post { renderTools() }
    }

    override fun onPause() {
        if (::browser.isInitialized) {
            handler.removeCallbacks(savePending)
            saveNow()
            browser.onPause()
        }
        if (!isFinishing) collector?.finish("cancelled")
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

    private fun collect(mode: String, selectedImage: String = "") {
        if (isFinishing || isDestroyed) return
        if (collecting) {
            val current=browser.url
            if (mode!="auto") queuedImport={ if(browser.url==current) collect(mode,selectedImage) }
            return
        }
        val page = MangaPosition.savedUrl(browser.url)
        val started = android.os.SystemClock.elapsedRealtime()
        if (!completed || page == null || !MangaCapture.sameWork(page, original)) {
            if (mode != "auto") {
                val info = JSONObject().put("mode", mode)
                    .put("state", if (!completed) "page-not-loaded" else "open-work-catalog")
                    .put("page", MangaPosition.diagnosticUrl(page)).put("ms", 0)
                if (completed) Toast.makeText(this, "請先開啟這部作品的原站目錄", Toast.LENGTH_SHORT).show()
                coverCapture = info
            }
            return
        }
        collecting = true
        val script = collectScript + "(" + JSONObject.quote(mode) + "," + JSONObject.quote(selectedImage) + ")"
        browser.evaluateJavascript(script) { value ->
            collecting = false
            val pending=queuedImport
            queuedImport=null
            if (mode=="auto" && pending!=null) handler.post { pending() }
            if (isFinishing || isDestroyed || page != browser.url || !completed) return@evaluateJavascript
            val captured = runCatching {
                val raw = JSONObject(value)
                if (raw.optString("page") == page || raw.optString("state") == "restricted-page")
                    MangaCapture.sanitize(raw, page, mode) else null
            }.getOrNull() ?: JSONObject().put("mode", mode).put("state", "unreadable-dom")
            captured.put("ms", android.os.SystemClock.elapsedRealtime() - started)
                .put("loaded", requestResult).put("diagnosticUrl", MangaPosition.diagnosticUrl(page))
            if (mode == "auto") coverCapture = captured
            else {
                if (mode == "chapters" && coverCapture?.optString("mode") == "auto")
                    captured.put("covers", coverCapture?.optJSONArray("covers"))
                leave(false, captured)
            }
        }
    }

    private fun leave(shelf: Boolean, capture: JSONObject? = coverCapture) {
        handler.removeCallbacks(scanPage)
        val returned = if (pageSession && !autoPages) JSONObject().put("mode","pages").put("state","ok")
            .put("pages", org.json.JSONArray(pageRows.values.toList())) else capture
        val saved = saveNow()
        val identity = currentIdentity()
        val title = pageTitle().takeIf { it.isNotEmpty() }
        setResult(RESULT_OK, Intent().putExtra("shelf", shelf).putExtra("saved", saved)
            .putExtra("load", requestResult).putExtra("restore", restoreResult)
            .putExtra("url", MangaPosition.diagnosticUrl(lastUrl))
            .putExtra("navigationCount", navigationCount)
            .putExtra("chapter", identity.chapter)
            .putExtra("chapterNumber", identity.chapterNumber)
            .putExtra("identified", identity.identified)
            .putExtra("saveResult", saveResult)
            .putExtra("restoreResult", restoreResult)
            .putExtra("httpStatus", httpStatus)
            .putExtra("title", title)
            .putExtra("captureId", returned?.let { MangaCapture.store(this, it) })
            .putExtra("captureHandoffFailed", returned != null))
        finish()
    }

    private fun previousPage() {
        if (browser.canGoBack()) {
            saveNow()
            browser.goBack()
        } else leave(false)
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    private fun order(): List<Int> {
        val defaults = listOf(0, 8, 10, 11, 1, 2, 3, 4, 5, 6, 9, 7)
        val order = preferences.getString("order", "")!!.split(',')
            .mapNotNull { it.toIntOrNull()?.takeIf { index -> index in names.indices } }
        return (order + defaults).distinct()
    }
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
            val symbols = listOf("⌂", "◇", "☰", "‹", "⟳", "⛶", "−", "⚙", "☷", "▣", "⇣", "淨")
            if (pageSession) {
                buttons.addView(tile("完成分頁收錄","完",size) { leave(false) })
                buttons.addView(tile("重新辨識本頁","收",size) { scan(true) })
            }
            for (item in order().filter { !pageSession || it in listOf(3,4,5,6,7,11) }.filter(::visible)) buttons.addView(tile(if (item == 11 && focus) "恢復原站排版" else names[item], if (item == 11 && focus) "原" else symbols[item], size) { runTool(item) })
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
            1 -> Toast.makeText(this, if (saveNow()) "已保存原站位置" else "目前頁面尚無可保存的位置", Toast.LENGTH_SHORT).show()
            2 -> { saveNow(); browser.loadUrl(original) }
            3 -> previousPage()
            4 -> { saveNow(); browser.reload() }
            5 -> {
                fullscreen = !fullscreen
                WindowCompat.getInsetsController(window, root).apply {
                    systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    if (fullscreen) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
                }
            }
            6 -> { preferences.edit().putBoolean("collapsed", true).apply(); renderTools() }
            7 -> settings()
            8 -> collect("chapters")
            9 -> {
                manualCover = true
                Toast.makeText(this, "長按作品頁上的封面圖片", Toast.LENGTH_SHORT).show()
            }
            10 -> collect("work")
            11 -> {
                focus = !focus
                preferences.edit().putBoolean("focus-$work",focus).apply()
                applyFocus(true)
                renderTools()
            }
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
