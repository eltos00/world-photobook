package com.eltos00.worldphotobook

import android.app.Activity
import android.content.ClipData
import androidx.core.content.FileProvider
import java.io.File
import android.content.Intent
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import org.json.JSONObject
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@CapacitorPlugin(name = "Photobook")
class PhotobookPlugin : Plugin() {
    private val preference by lazy { context.getSharedPreferences("secured-session", 0) }
    private val alias = "world-photobook-session"
    private var export: Pair<String, OutputStream>? = null
    private var exportedBytes = 0L
    private var sharedFile: Pair<File,String>? = null
    // 公開目錄抓取固定在背景執行緒，避免阻塞 UI 與 Capacitor 橋接執行緒。
    private val catalogExecutor = Executors.newFixedThreadPool(2)

    override fun shouldOverrideLoad(url: android.net.Uri): Boolean? {
        if (url.scheme == "https" && url.host == "localhost" && url.port == -1 && url.userInfo == null) return false
        val safe = MangaPosition.publicUrl(url.toString())
        if (safe != null) {
            // 僅使用者主動下載正式 APK 時才交給系統下載處理。
            val update = Regex("""https://github\.com/eltos00/world-photobook/releases/download/android-v(\d+\.\d+\.\d+)/world-photobook-\1\.apk""")
            val destination = if (update.matches(safe)) Intent(Intent.ACTION_VIEW, url)
                else Intent(context, PhotoSiteActivity::class.java).putExtra("url", safe)
            activity.runOnUiThread { runCatching { activity.startActivity(destination) } }
        }
        return true
    }

    @PluginMethod
    fun openPhotoSite(call: PluginCall) {
        val url = MangaPosition.publicUrl(call.getString("url")) ?: return call.reject("請使用公開 HTTPS 網址")
        activity.runOnUiThread {
            runCatching { activity.startActivity(Intent(activity, PhotoSiteActivity::class.java).putExtra("url", url)) }
                .onSuccess { call.resolve() }.onFailure { call.reject("無法開啟網站") }
        }
    }

    @PluginMethod
    fun openManga(call: PluginCall) {
        val id = call.getString("work")
        val original = MangaPosition.publicUrl(call.getString("original"))
        val url = MangaPosition.publicUrl(call.getString("url"))
        if (!MangaPosition.validWork(id) || original == null || url == null) {
            call.reject("請使用公開 HTTPS 漫畫網址")
            return
        }
        val intent = Intent(context, MangaBrowserActivity::class.java)
            .putExtra("work", id).putExtra("original", original).putExtra("url", url)
            .putExtra("restore", call.getBoolean("restore", false))
            .putExtra("pageSession", call.getBoolean("pageSession", false))
            .putExtra("autoPages", call.getBoolean("autoPages", false))
            .putExtra("autoCover", call.getBoolean("autoCover", false))
            .putExtra("chapterTitle", call.getString("chapterTitle")?.take(120))
        startActivityForResult(call, intent, "readerResult")
    }

    @PluginMethod
    fun incomingImages(call: PluginCall) {
        val main=activity as MainActivity
        val images=main.sharedImages ?: return call.resolve(JSObject())
        val action=call.getString("action")
        if(action!="list" && images.id!=call.getString("id")) return call.reject("分享已變更")
        if(action=="clear"){
            main.sharedImages=null
            call.resolve(JSObject())
            return
        }
        catalogExecutor.execute {
            try{
                val value=JSObject().put("id",images.id)
                if(action=="list") value.put("names",org.json.JSONArray(images.names(context)))
                else if(action=="stage") value.put("batch",images.stage(context))
                else throw IllegalArgumentException()
                call.resolve(value)
            }catch(_:Exception){call.reject("無法讀取分享，請確認圖片格式、大小及檔案權限")}
        }
    }

    @PluginMethod
    fun chapterPart(call: PluginCall) {
        catalogExecutor.execute {
            try {
                val dir=ChapterFiles.directory(context,requireNotNull(call.getString("batch")))
                if (call.getBoolean("clear",false)==true) {
                    check(dir.deleteRecursively())
                    call.resolve()
                } else {
                    val page=requireNotNull(call.getInt("page"))
                    val offset=requireNotNull(call.getInt("offset"))
                    require(page in 1..500 && offset in 0..16777216)
                    java.io.RandomAccessFile(File(dir,page.toString()),"r").use { input ->
                        input.seek(offset.toLong())
                        val part=ByteArray(196608)
                        val length=input.read(part)
                        require(length>0)
                        call.resolve(JSObject().put("bytes",Base64.encodeToString(part,0,length,Base64.NO_WRAP))
                            .put("last",input.filePointer==input.length()))
                    }
                }
            } catch (_:Exception) { call.reject("無法讀取本機分頁暫存") }
        }
    }

    @ActivityCallback
    private fun readerResult(call: PluginCall?, result: ActivityResult) {
        val values = result.data
        val capture = MangaCapture.consume(context, values?.getStringExtra("captureId"))
            ?: if (values?.getBooleanExtra("captureHandoffFailed", false) == true)
                JSONObject().put("state", "handoff-write-failed") else null
        // 透傳原站閱讀器的診斷欄位（同名），缺值時以 null／預設值明確回報。
        call?.resolve(JSObject().put("shelf", values?.getBooleanExtra("shelf", false) ?: false)
            .put("saved", values?.getBooleanExtra("saved", false) ?: false)
            .put("load", values?.getStringExtra("load") ?: "closed")
            .put("restore", values?.getStringExtra("restore") ?: "unknown")
            .put("url", values?.getStringExtra("url") ?: JSONObject.NULL)
            .put("navigationCount", values?.getIntExtra("navigationCount", 0) ?: 0)
            .put("chapter", values?.getStringExtra("chapter") ?: JSONObject.NULL)
            .put("chapterNumber", values?.getStringExtra("chapterNumber") ?: JSONObject.NULL)
            .put("identified", values?.getBooleanExtra("identified", false) ?: false)
            .put("saveResult", values?.getStringExtra("saveResult") ?: "unknown")
            .put("restoreResult", values?.getStringExtra("restoreResult")
                ?: values?.getStringExtra("restore") ?: "unknown")
            .put("httpStatus", values?.getIntExtra("httpStatus", -1) ?: -1)
            .put("title", values?.getStringExtra("title") ?: JSONObject.NULL)
            .put("capture", capture))
    }

    /**
     * 原生抓取公開目錄（解決 APK 內跨網域限制）。
     *
     * 安全邊界：僅公開 HTTPS、拒絕敏感查詢參數、不送 Cookie／憑證、不偽造 Referer、
     * 不跟隨任何重新導向（3xx 直接回報）、401/403/429 不重試、不繞過登入或付費牆。
     * HTTP 任何狀態都 resolve；僅 invalid-url／timeout／network／too-large 才 reject，
     * 且錯誤訊息不包含完整網址或 query。
     */
    @PluginMethod
    fun fetchPublicCatalog(call: PluginCall) {
        val url = PublicCatalog.validatedCatalogUrl(call.getString("url"))
        if (url == null) {
            call.reject("網址無效，或不屬於可公開讀取的 HTTPS 目錄", "invalid-url")
            return
        }
        try {
            catalogExecutor.execute { fetchCatalog(call, url) }
        } catch (failure: RejectedExecutionException) {
            call.reject("原生目錄抓取目前無法執行，請稍後再試", "network")
        }
    }

    private fun fetchCatalog(call: PluginCall, url: String) {
        val startedAt = System.nanoTime()
        fun elapsedMs() = (System.nanoTime() - startedAt) / 1_000_000
        var connection: HttpURLConnection? = null
        try {
            connection = URL(url).openConnection() as HttpURLConnection
            connection.apply {
                requestMethod = "GET"
                connectTimeout = 8_000
                readTimeout = 8_000
                // 手動處理重新導向：一律不跟隨，尤其不跨來源。
                instanceFollowRedirects = false
                useCaches = false
                doInput = true
                setRequestProperty("User-Agent", "WorldPhotobook/${BuildConfig.VERSION_NAME} (Android)")
                setRequestProperty("Accept", "text/html, application/json")
            }
            val status = connection.responseCode
            if (status <= 0) throw IOException("invalid response")
            val contentType = connection.contentType ?: ""
            val result = JSObject()
                .put("status", status)
                .put("contentType", contentType)
                .put("finalUrl", PublicCatalog.desensitizedUrl(url))
                .put("transport", "android-native")
            when {
                status in 300..399 -> {
                    // 不跟隨導向；只回報去敏後的目標（origin + path）。
                    val redirectUrl = PublicCatalog.desensitizedUrl(
                        connection.getHeaderField("Location"), url,
                    )
                    result.put("body", "").put("bytes", 0)
                        .put("redirect", "blocked").put("ms", elapsedMs())
                    if (redirectUrl.isNotEmpty()) result.put("redirectUrl", redirectUrl)
                    call.resolve(result)
                }
                status !in 200..299 || !PublicCatalog.isCatalogContentType(contentType) -> {
                    // 401/403/429/5xx 與非 HTML/JSON 一律直接回報狀態，不重試、不帶 body。
                    result.put("body", "").put("bytes", 0)
                        .put("redirect", "none").put("ms", elapsedMs())
                    call.resolve(result)
                }
                else -> {
                    if (connection.contentLengthLong > PublicCatalog.MAX_BYTES) {
                        call.reject("目錄回應過大，已停止讀取", "too-large")
                        return
                    }
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    connection.inputStream.use { input ->
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            output.write(buffer, 0, read)
                            if (output.size() > PublicCatalog.MAX_BYTES) {
                                call.reject("目錄回應過大，已停止讀取", "too-large")
                                return
                            }
                        }
                    }
                    val bytes = output.toByteArray()
                    result.put("body", String(bytes, PublicCatalog.charsetFor(contentType)))
                        .put("bytes", bytes.size)
                        .put("redirect", "none").put("ms", elapsedMs())
                    call.resolve(result)
                }
            }
        } catch (failure: SocketTimeoutException) {
            call.reject("連線逾時，請確認網路後再試", "timeout")
        } catch (failure: IOException) {
            // 不把例外訊息（含網址）外洩給 JS，只回報分類。
            call.reject("網路連線失敗，請確認網路後再試", "network")
        } catch (failure: Exception) {
            call.reject("網路連線失敗，請確認網路後再試", "network")
        } finally {
            connection?.disconnect()
        }
    }

    @PluginMethod
    fun positions(call: PluginCall) {
        val work = call.getString("work")
        if (!MangaPosition.validWork(work)) { call.reject("作品 ID 無效"); return }
        call.resolve(JSObject(MangaPosition.read(context, requireNotNull(work)).toString()))
    }

    @PluginMethod
    fun immersive(call: PluginCall) {
        activity.runOnUiThread {
            val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (call.getBoolean("enabled") == true) controller.hide(WindowInsetsCompat.Type.systemBars())
            else controller.show(WindowInsetsCompat.Type.systemBars())
            call.resolve()
        }
    }

    @PluginMethod
    fun mangaControls(call: PluginCall) {
        activity.runOnUiThread {
            (activity as? MainActivity)?.mangaVolumeKeys = call.getBoolean("volumeKeys") == true
            if (call.getBoolean("wake") == true) activity.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            call.resolve()
        }
    }

    @PluginMethod
    fun info(call: PluginCall) {
        call.resolve(JSObject().put("version", BuildConfig.VERSION_NAME).put("versionCode", BuildConfig.VERSION_CODE)
            .put("android", android.os.Build.VERSION.RELEASE).put("webView", WebView.getCurrentWebViewPackage()?.versionName)
            .put("commit", BuildConfig.BUILD_COMMIT).put("debug", BuildConfig.DEBUG))
    }

    @PluginMethod
    fun shareText(call: PluginCall) {
        val text = call.getString("text")
        if (text.isNullOrBlank() || text.length > 250_000) { call.reject("分享文字無效"); return }
        activity.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text),
            call.getString("title")?.take(100) ?: "世界寫真館"))
        call.resolve()
    }

    @PluginMethod
    @Synchronized
    fun beginShare(call: PluginCall) {
        if (export != null) { call.reject("已有匯出工作"); return }
        val type = call.getString("mime")
        val extension = when (type) {
            "image/jpeg" -> "jpg"
            "image/png" -> "png"
            "image/webp" -> "webp"
            "application/json" -> "json"
            else -> { call.reject("不支援的圖片格式"); return }
        }
        runCatching {
            val directory = File(context.cacheDir, "share")
            check(directory.isDirectory || directory.mkdirs())
            directory.listFiles()?.filter { System.currentTimeMillis()-it.lastModified() > 86_400_000 }?.forEach { it.delete() }
            val id = UUID.randomUUID().toString()
            val file = File(directory, "photobook-$id.$extension")
            export = id to file.outputStream()
            sharedFile = file to requireNotNull(type)
            exportedBytes = 0
            call.resolve(JSObject().put("id", id))
        }.onFailure { call.reject("無法準備圖片分享") }
    }

    private fun showShare(file: File, type: String) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri("世界寫真館", uri)
        activity.startActivity(Intent.createChooser(intent, if(type=="application/json") "分享診斷" else "分享照片"))
    }

    @PluginMethod
    fun beginExport(call: PluginCall) {
        if (export != null) { call.reject("已有匯出工作"); return }
        val suggested = call.getString("name")?.replace(Regex("[/\\\\\\p{Cntrl}]"), "_")?.take(120) ?: "world-photobook-backup.zip"
        val type = call.getString("mime").takeIf { it in listOf("application/zip", "application/json", "image/jpeg", "image/png", "image/webp") }
            ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type)
            .putExtra(Intent.EXTRA_TITLE, suggested)
        startActivityForResult(call, intent, "pickedExport")
    }

    @ActivityCallback
    private fun pickedExport(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) { call.reject("已取消匯出"); return }
        runCatching {
            val output = requireNotNull(context.contentResolver.openOutputStream(uri, "wt"))
            val id = UUID.randomUUID().toString()
            export = id to output
            exportedBytes = 0
            call.resolve(JSObject().put("id", id))
        }.onFailure { call.reject("無法開啟選取的檔案") }
    }

    @PluginMethod
    @Synchronized
    fun exportChunk(call: PluginCall) {
        val file = export
        val data = call.getString("data", "") ?: ""
        if (file == null || file.first != call.getString("id") || data.length > 400_000) {
            call.reject("匯出工作無效"); return
        }
        runCatching {
            val bytes = Base64.decode(data, Base64.NO_WRAP)
            exportedBytes += bytes.size
            require(exportedBytes <= 2_000_000_000L)
            file.second.write(bytes)
            if (call.getBoolean("last") == true) {
                val share = sharedFile
                closeExport(keepShare = share != null)
                if (share != null) activity.runOnUiThread { showShare(share.first, share.second) }
            }
            call.resolve()
        }.onFailure { closeExport(); call.reject("寫入檔案失敗") }
    }

    @PluginMethod
    @Synchronized
    fun cancelExport(call: PluginCall) {
        if (export?.first == call.getString("id")) closeExport()
        call.resolve()
    }

    private fun closeExport(keepShare: Boolean = false) {
        val stream = export?.second
        export = null
        if (!keepShare) sharedFile?.first?.delete()
        sharedFile = null
        runCatching { stream?.close() }
    }

    override fun handleOnDestroy() {
        catalogExecutor.shutdownNow()
        closeExport()
    }

    private fun sessionKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val previous = store.getKey(alias, null) as? SecretKey
        if (previous != null) return previous
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    @PluginMethod
    @Synchronized
    fun session(call: PluginCall) {
        val name = call.getString("key")
        if (name !in listOf("wp-auth", "wp-auth-code-verifier")) { call.reject("不支援的登入設定"); return }
        runCatching {
            when (call.getString("action")) {
                "get" -> {
                    val value = preference.getString(name, null)?.let {
                        val bytes = Base64.decode(it, Base64.NO_WRAP)
                        require(bytes.size > 12)
                        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                        cipher.init(Cipher.DECRYPT_MODE, sessionKey(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
                        String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
                    }
                    call.resolve(JSObject().put("value", value))
                }
                "set" -> {
                    val value = call.getString("value") ?: ""
                    require(value.length < 200_000)
                    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                    cipher.init(Cipher.ENCRYPT_MODE, sessionKey())
                    val payload = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
                    check(preference.edit().putString(name, Base64.encodeToString(payload, Base64.NO_WRAP)).commit())
                    call.resolve()
                }
                "remove" -> { check(preference.edit().remove(name).commit()); call.resolve() }
                else -> call.reject("不支援的登入操作")
            }
        }.onFailure { call.reject("Android 安全儲存作業失敗") }
    }
}
