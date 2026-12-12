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
import java.io.OutputStream
import java.security.KeyStore
import java.util.UUID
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

    override fun shouldOverrideLoad(url: android.net.Uri): Boolean? {
        if (url.scheme == "https" && url.host == "localhost" && url.port == -1 && url.userInfo == null) return false
        val safe = MangaPosition.publicUrl(url.toString())
        if (safe != null) runCatching { activity.startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(safe))) }
        return true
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
            .putExtra("workTitle", call.getString("workTitle").orEmpty().take(160))
            .putExtra("knownChapter", call.getString("knownChapter").orEmpty().take(160))
        startActivityForResult(call, intent, "readerResult")
    }

    @ActivityCallback
    private fun readerResult(call: PluginCall?, result: ActivityResult) {
        val values = result.data
        call?.resolve(JSObject().put("shelf", values?.getBooleanExtra("shelf", false) ?: false)
            .put("saved", values?.getBooleanExtra("saved", false) ?: false)
            .put("load", values?.getStringExtra("load") ?: "closed")
            .put("restore", values?.getStringExtra("restore") ?: "unknown")
            .put("url", values?.getStringExtra("url"))
            .put("events", org.json.JSONArray(values?.getStringExtra("events") ?: "[]")))
    }

    @PluginMethod
    fun positions(call: PluginCall) {
        val work = call.getString("work")
        if (!MangaPosition.validWork(work)) { call.reject("作品 ID 無效"); return }
        call.resolve(JSObject(MangaPosition.read(context, requireNotNull(work)).toString()))
    }

    @PluginMethod
    fun requestMangaCatalog(call: PluginCall) {
        catalogExecutor.execute {
            call.resolve(JSObject(MangaCatalog.request(call.getString("url")).toString()))
        }
    }

    private val catalogExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()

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
            .put("mangaCatalog", true).put("commit", BuildConfig.BUILD_COMMIT).put("debug", BuildConfig.DEBUG))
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
        activity.startActivity(Intent.createChooser(intent, "分享照片"))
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
        catalogExecutor.shutdown()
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
