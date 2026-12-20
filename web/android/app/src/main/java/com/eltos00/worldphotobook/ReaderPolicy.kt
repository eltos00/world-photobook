package com.eltos00.worldphotobook

import android.webkit.*
import java.io.ByteArrayInputStream
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

// 兩個原站程序共用相同限制，不把新視窗送回主程式或系統瀏覽器。
internal open class ReaderChrome : WebChromeClient() {
    override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, message: android.os.Message) = false
    override fun onJsAlert(view: WebView, url: String, message: String, result: android.webkit.JsResult): Boolean {
        result.cancel()
        return true
    }
    override fun onJsConfirm(view: WebView, url: String, message: String, result: android.webkit.JsResult): Boolean {
        result.cancel()
        return true
    }
    override fun onJsPrompt(view: WebView, url: String, message: String, defaultValue: String?, result: android.webkit.JsPromptResult): Boolean {
        result.cancel()
        return true
    }
    override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
        result.confirm()
        return true
    }
}

internal open class ReaderClient : WebViewClient() {
    private val adHosts = listOf("doubleclick.net","googlesyndication.com","googleadservices.com",
        "popads.net","popcash.net","adsterra.com","exoclick.com","adsterra.net","propellerads.com",
        "trafficjunky.net","juicyads.com","adnxs.com","adservice.google.com","adskeeper.com")
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val host = request.url.host?.lowercase()?.trimEnd('.') ?: return null
        if (adHosts.none { host == it || host.endsWith(".$it") }) return null
        return WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(byteArrayOf()))
    }

    private var protection: String? = null
    fun install(view: WebView) {
        protection = view.context.assets.open("reader-policy.js").bufferedReader().use { it.readText() }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(view, requireNotNull(protection), setOf("*"))
        }
    }
    protected fun protectLinks(view: WebView) {
        val script = protection ?: view.context.assets.open("reader-policy.js").bufferedReader()
            .use { it.readText() }.also { protection = it }
        view.evaluateJavascript(script, null)
    }
}
