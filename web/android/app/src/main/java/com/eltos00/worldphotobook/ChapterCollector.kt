package com.eltos00.worldphotobook

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.WebView
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.security.MessageDigest

internal object ChapterFiles {
    fun directory(context: Context, id: String): File {
        require(UUID.fromString(id).toString() == id)
        return File(context.cacheDir, "chapter-$id")
    }
    fun create(context: Context, id: String): File {
        context.cacheDir.listFiles()?.filter { it.name.startsWith("chapter-") &&
            System.currentTimeMillis() - it.lastModified() > 86400000 }?.forEach { it.deleteRecursively() }
        return directory(context,id).also { check(it.mkdir()) }
    }
}

// 不給第三方 WebView 註冊橋接。由原生端輪詢同一份可見文件，每次最多取一小段圖片。
internal class ChapterCollector(
    private val view: WebView, private val start: String,
    private val status: (String) -> Unit, private val done: (JSONObject) -> Unit
) {
    private val handler = Handler(Looper.getMainLooper())
    private val id = UUID.randomUUID().toString()
    private val folder = ChapterFiles.create(view.context,id)
    private val key = JSONObject.quote("wp-$id")
    private fun script(name:String) = view.context.assets.open(name).bufferedReader().use { it.readText().trim() }
    private val inspect = script("chapter-pages.js")
    private val read = script("chapter-bytes.js")
    private var captured = 0
    private var current = 1
    private var total = 0
    private var retries = 0
    private var size = 0L
    private var stopped = false
    private var started = false
    private var lastHash = ""
    private var next: String? = null

    private val timeout = Runnable { finish("timeout") }
    fun start() {
        if (started || stopped) return
        started = true
        schedule()
    }
    private fun schedule() {
        handler.removeCallbacks(timeout)
        handler.postDelayed(timeout,45000)
        handler.postDelayed({ inspectPage() },900)
    }
    private fun matches(): Boolean {
        val url = view.url ?: return false
        return MangaPosition.chapterKey(url)==start && (MangaPosition.pageNumber(url) ?: 1)==current
    }
    private fun retry(reason: String) {
        if (++retries>10) finish(reason)
        else handler.postDelayed({ inspectPage() },950)
    }
    private fun inspectPage() {
        if (stopped) return
        if (!matches()) return retry("navigation")
        status("辨識第 $current 頁")
        view.evaluateJavascript(inspect) { raw ->
            if (stopped) return@evaluateJavascript
            val row=runCatching { JSONObject(raw) }.getOrNull() ?: return@evaluateJavascript retry("load")
            val state=row.optString("state")
            if (state=="restricted") return@evaluateJavascript finish(state)
            if (state!="ready" || row.optString("page")!=view.url || !matches()) return@evaluateJavascript retry(state)
            val count=row.optInt("total")
            if (count>500) return@evaluateJavascript finish("limit")
            if (count>0 && total>0 && count!=total) return@evaluateJavascript retry("counter")
            if (count>0) total=count
            next=MangaPosition.savedUrl(row.optString("next"))?.takeIf {
                MangaPosition.chapterKey(it)==start && MangaPosition.pageNumber(it)==current+1
            }
            val image=row.optString("image")
            val src=MangaPosition.publicUrl(image) ?: image.takeIf {
                it.startsWith("blob:https://") && MangaPosition.publicUrl(it.removePrefix("blob:"))!=null
            } ?: return@evaluateJavascript finish("unavailable")
            status("收錄 $current / ${if(total==0) "?" else total.toString()}")
            view.evaluateJavascript("$read($key,${JSONObject.quote(src)});void 0") {
                if (!stopped) handler.postDelayed({ chunk(0) },180)
            }
        }
    }
    private fun chunk(offset:Int) {
        if (stopped) return
        if (!matches()) return finish("navigation")
        val js="(()=>{const s=window[$key];return {state:s?.state,data:s?.data?.slice($offset,$offset+196608)}})()"
        view.evaluateJavascript(js) { raw ->
            if (stopped) return@evaluateJavascript
            val row=runCatching { JSONObject(raw) }.getOrNull() ?: return@evaluateJavascript finish("load")
            val state=row.optString("state")
            if (state=="pending") {
                handler.postDelayed({chunk(offset)},180)
                return@evaluateJavascript
            }
            if (state=="changed") return@evaluateJavascript retry("changed")
            if (state!="ok") return@evaluateJavascript finish(if(state.matches(Regex("http-[0-9]{3}|restricted|network|size|format|pixel-denied|image-timeout|decode|encode"))) state else "load")
            val data=row.optString("data")
            val file=File(folder,current.toString())
            val bytes=runCatching { Base64.decode(data,Base64.NO_WRAP) }.getOrNull() ?: return@evaluateJavascript finish("format")
            if (size+bytes.size>192L*1024*1024 || file.length()+bytes.size>16L*1024*1024) return@evaluateJavascript finish("size")
            if (runCatching { file.appendBytes(bytes) }.isFailure) return@evaluateJavascript finish("disk")
            size+=bytes.size
            if (data.length==196608) { chunk(offset+data.length);return@evaluateJavascript }
            view.evaluateJavascript("delete window[$key]",null)
            val hash=runCatching {
                val digest=MessageDigest.getInstance("SHA-256")
                file.inputStream().use { input ->
                    val buffer=ByteArray(32768)
                    while(true) {
                        val length=input.read(buffer)
                        if(length<0) break
                        digest.update(buffer,0,length)
                    }
                }
                Base64.encodeToString(digest.digest(),Base64.NO_WRAP)
            }.getOrNull() ?: return@evaluateJavascript finish("disk")
            if (hash==lastHash) {
                size-=file.length()
                if (!file.delete()) return@evaluateJavascript finish("disk")
                return@evaluateJavascript retry("stale")
            }
            if (file.length()==0L) return@evaluateJavascript finish("format")
            lastHash=hash
            if (!matches()) return@evaluateJavascript finish("navigation")
            captured=current
            if (total==0 && next==null) return@evaluateJavascript finish("counter")
            if (current==total) return@evaluateJavascript finish("complete")
            val destination=next ?: return@evaluateJavascript finish("next")
            if (current>=500) return@evaluateJavascript finish("limit")
            handler.postDelayed({
                if (!matches()) return@postDelayed finish("navigation")
                current++
                retries=0
                view.loadUrl(destination)
                schedule()
            },1200)
        }
    }
    fun finish(reason:String) {
        if (stopped) return
        stopped=true
        handler.removeCallbacksAndMessages(null)
        val result=JSONObject().put("mode","pages").put("state",reason).put("number",current).put("total",total)
        val keep=captured>0 && reason !in setOf("cancelled","restricted","http-401","http-403")
        if(keep) result.put("batch",id).put("captured",captured) else folder.deleteRecursively()
        done(result)
    }
}
