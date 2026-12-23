package com.eltos00.worldphotobook

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    @Volatile internal var sharedImages:SharedImages?=null
    override fun onNewIntent(intent:android.content.Intent) {
        if(intent.action==android.content.Intent.ACTION_SEND || intent.action==android.content.Intent.ACTION_SEND_MULTIPLE){
            val images=runCatching { SharedImages.receive(this,intent) }.getOrNull()
            if(images==null || sharedImages!=null){
                val message=if(images==null) "請分享圖片檔案，網址無法當作圖片匯入" else "請先處理前一次分享"
                android.widget.Toast.makeText(this,message,android.widget.Toast.LENGTH_LONG).show()
            } else {
                sharedImages=images
                bridge.triggerWindowJSEvent("wp-shared-images")
            }
            setIntent(android.content.Intent(this,MainActivity::class.java))
            return
        }
        super.onNewIntent(intent)
    }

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
