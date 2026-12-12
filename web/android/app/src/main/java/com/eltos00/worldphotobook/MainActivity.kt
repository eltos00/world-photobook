package com.eltos00.worldphotobook

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    var mangaVolumeKeys = false
    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
        val direction = when(event.keyCode) {
            android.view.KeyEvent.KEYCODE_VOLUME_DOWN -> 1
            android.view.KeyEvent.KEYCODE_VOLUME_UP -> -1
            else -> 0
        }
        if (!mangaVolumeKeys || direction == 0) return super.dispatchKeyEvent(event)
        if (event.action == android.view.KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
            bridge.triggerWindowJSEvent("wp-manga-volume", "{\"direction\":$direction}")
        }
        return true
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(PhotobookPlugin::class.java)
        super.onCreate(savedInstanceState)
        bridge.webView.settings.apply {
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
    }
}
