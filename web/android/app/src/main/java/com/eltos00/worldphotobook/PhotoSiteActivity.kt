package com.eltos00.worldphotobook

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.webkit.*
import android.widget.*
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.net.URI

// 獨立程序直接顯示原站，沒有 Capacitor 橋接、網頁注入或圖片代理。
class PhotoSiteActivity : AppCompatActivity() {
    private lateinit var page: WebView
    private fun site(url: String) = URI(url).host.lowercase().removePrefix("www.").removePrefix("m.")
    private fun previous() {
        if (page.canGoBack()) page.goBack() else finish()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val home = MangaPosition.publicUrl(intent.getStringExtra("url")) ?: return finish()
        val host = site(home)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        val bar = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        fun action(label: String, run: () -> Unit) {
            bar.addView(Button(this).apply {
                text = label
                minWidth = 0
                minimumWidth = 0
                setTextColor(Color.rgb(236,198,125))
                setBackgroundColor(Color.BLACK)
                setOnClickListener { run() }
            })
        }
        action("關閉") { finish() }
        action("上頁") { previous() }
        val status = TextView(this).apply { text = host; maxLines = 2; setTextColor(Color.WHITE) }
        bar.addView(status, LinearLayout.LayoutParams(0,-2,1f))
        action("首頁") { page.loadUrl(home) }
        action("重整") { page.reload() }
        root.addView(bar)
        page = WebView(this).apply {
            settings.apply {
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                javaScriptEnabled = true
                domStorageEnabled = true
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(true)
                setGeolocationEnabled(false)
                safeBrowsingEnabled = true
                setSupportZoom(true)
                builtInZoomControls = true
                displayZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
            webChromeClient = ReaderChrome()
            webViewClient = object : ReaderClient() {
                init { install(this@apply) }
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = MangaPosition.publicUrl(request.url.toString())
                    if (!request.isForMainFrame) return url == null
                    if (url != null && site(url) == host) return false
                    Toast.makeText(this@PhotoSiteActivity,"僅開啟本站 HTTPS 連結",Toast.LENGTH_SHORT).show()
                    return true
                }
                override fun onPageStarted(view: WebView, url: String, icon: android.graphics.Bitmap?) {
                    status.contentDescription = null
                    status.text = android.net.Uri.parse(url).host ?: "載入中"
                }
                override fun onPageFinished(view: WebView, url: String) {
                    if (view.url != url) return
                    protectLinks(view)
                    status.contentDescription = "已開啟 " + view.title.orEmpty().take(100)
                }
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) status.text = "載入失敗，請重整"
                }
            }
        }
        root.addView(page, LinearLayout.LayoutParams(-1,0,1f))
        setContentView(root)
        onBackPressedDispatcher.addCallback(this,object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = previous()
        })
        page.loadUrl(home)
    }

    override fun onPause() { if (::page.isInitialized) page.onPause(); super.onPause() }
    override fun onResume() { super.onResume(); if (::page.isInitialized) page.onResume() }
    override fun onDestroy() {
        if (::page.isInitialized) {
            page.stopLoading()
            (page.parent as? LinearLayout)?.removeView(page)
            page.destroy()
        }
        super.onDestroy()
    }
}
