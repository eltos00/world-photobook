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
    private val startedAt=System.currentTimeMillis()
    private var trace=JSONObject()
    private var imageUrl:String?=null
    private var attempts=0
    private var reads=0
    private var firstPage:JSONObject?=null

    // 只採納與正在請求的圖片完全吻合的 WebView 錯誤，忽略廣告及其他資源。
    fun resourceError(url:String,http:Int?=null,network:Int?=null) {
        if(stopped || url!=imageUrl) return
        if(http!=null && http in 400..599) trace.put("webViewHttp",http)
        if(network!=null && network in -20..-1) trace.put("networkCode",network)
    }
    // 瀏覽器可能不報錯，且主頁也能輸出訊息，因此僅作提示，絕不據此推斷 HTTP 狀態。
    fun consoleHint(message:String) {
        val target=imageUrl ?: return
        if(stopped || !message.contains(target))return
        when {
            message.contains("blocked by CORS policy",true) -> trace.put("corsHint",true)
            message.contains("Content Security Policy",true) -> trace.put("cspHint",true)
        }
    }
    // 不讓第三方網頁傳入任意文字、原始網址或回應內容。
    private fun record(raw:JSONObject?) {
        if(raw==null)return
        for(field in listOf("visible","crossOrigin","online","blob","redirected")){
            val value=raw.opt(field)
            if(value is Boolean)trace.put(field,value)
        }
        for(field in listOf("width","height","fetchMs","bytes","http")){
            val n=raw.optInt(field,-1)
            if(n in 0..24000000 && (field!="http" || n in 100..599)) trace.put(field,n)
        }
        for(field in listOf("fetch","canvas","fetchError","canvasError")){
            val value=raw.optString(field)
            if(value in listOf("not_run","request","response","body","ok","drawing","encoding","failed",
                "TypeError","AbortError","SecurityError","NetworkError","TimeoutError","InvalidStateError","Other")) trace.put(field,value)
        }
    }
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
        attempts++
        trace=JSONObject().put("page",current).put("startedAt",System.currentTimeMillis())
        imageUrl=null
        status("辨識第 $current 頁")
        view.evaluateJavascript(inspect) { raw ->
            if (stopped) return@evaluateJavascript
            val row=runCatching { JSONObject(raw) }.getOrNull() ?: return@evaluateJavascript retry("load")
            val state=row.optString("state").takeIf { it in listOf("ready","uncertain","ambiguous","restricted","waiting","unavailable") } ?: "load"
            trace.put("inspection",state)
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
            imageUrl=src
            reads++
            trace.put("http",JSONObject.NULL)
            status("收錄 $current / ${if(total==0) "?" else total.toString()}")
            view.evaluateJavascript("$read($key,${JSONObject.quote(src)});void 0") {
                if (!stopped) handler.postDelayed({ chunk(0) },180)
            }
        }
    }
    private fun chunk(offset:Int) {
        if (stopped) return
        if (!matches()) return finish("navigation")
        val js="(()=>{const s=window[$key];return {state:s?.state,trace:s?.trace,data:s?.data?.slice($offset,$offset+196608)}})()"
        view.evaluateJavascript(js) { raw ->
            if (stopped) return@evaluateJavascript
            val row=runCatching { JSONObject(raw) }.getOrNull() ?: return@evaluateJavascript finish("load")
            val state=row.optString("state")
            if(offset==0)record(row.optJSONObject("trace"))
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
            trace.put("endedAt",System.currentTimeMillis()).put("fileBytes",file.length())
            if(current==1) firstPage=trace
            imageUrl=null
            if (total==0 && next==null) return@evaluateJavascript finish("counter")
            if (current==total) return@evaluateJavascript finish("complete")
            val destination=next ?: return@evaluateJavascript finish("next")
            if (current>=500) return@evaluateJavascript finish("limit")
            handler.postDelayed({
                if (!matches()) return@postDelayed finish("navigation")
                current++
                trace=JSONObject().put("page",current).put("startedAt",System.currentTimeMillis())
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
        if(!trace.has("endedAt"))trace.put("endedAt",System.currentTimeMillis())
        result.put("diagnostic",JSONObject().put("startedAt",startedAt).put("endedAt",System.currentTimeMillis())
            .put("attempts",attempts).put("imageReads",reads).put("files",captured).put("first",firstPage).put("last",trace))
        val keep=captured>0 && reason !in setOf("cancelled","restricted","http-401","http-403")
        if(keep) result.put("batch",id).put("captured",captured) else folder.deleteRecursively()
        done(result)
    }
}
