package com.eltos00.worldphotobook

import okhttp3.CookieJar
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

internal object MangaCatalog {
    private const val origin = "https://localhost"
    private const val maxBytes = 1_250_000
    // Capacitor 會裝設程序共用的 CookieHandler，目錄查詢必須使用獨立且停用 Cookie 的客戶端。
    private val client = OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(false)
        .connectTimeout(4500, TimeUnit.MILLISECONDS)
        .readTimeout(4500, TimeUnit.MILLISECONDS)
        .callTimeout(8500, TimeUnit.MILLISECONDS)
        .build()

    fun request(value: String?): JSONObject {
        val result = JSONObject().put("http", JSONObject.NULL).put("attempted", false).put("redirect", "unknown")
        val url = MangaPosition.catalogUrl(value) ?: return result.put("code", "SOURCE_URL_INVALID")
        return try {
            val request = Request.Builder().url(url)
                .header("Origin", origin)
                .header("Accept", "application/json, text/html;q=0.8")
                .build()
            result.put("attempted", true)
            client.newCall(request).execute().use { response ->
                val http = response.code
                result.put("http", http)
                result.put("redirect", if (http in 300..399) "blocked" else "none")
                val access = response.header("Access-Control-Allow-Origin")?.trim()
                val type = response.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase().orEmpty()
                when {
                    http in 300..399 -> result.put("code", "REDIRECT_FAILED")
                    !response.isSuccessful -> result.put("code", "HTTP_$http")
                    access != "*" && access != origin -> result.put("code", "SOURCE_ACCESS_NOT_GRANTED")
                    Regex("nosnippet|noarchive", RegexOption.IGNORE_CASE)
                        .containsMatchIn(response.header("X-Robots-Tag").orEmpty()) ->
                        result.put("code", "SOURCE_ACCESS_NOT_GRANTED")
                    type in setOf("application/json", "text/html", "application/xhtml+xml") ||
                        type == "text/plain" && request.url.encodedPath.endsWith(".json") -> {
                        val body = response.body ?: return result.put("code", "SOURCE_NOT_SUPPORTED")
                        val bytes = ByteArrayOutputStream()
                        val buffer = ByteArray(8192)
                        body.byteStream().use { stream ->
                            while (true) {
                                val read = stream.read(buffer)
                                if (read < 0) break
                                if (bytes.size() + read > maxBytes) return result.put("code", "SOURCE_TOO_LARGE")
                                bytes.write(buffer, 0, read)
                            }
                        }
                        result.put("body", bytes.toString(Charsets.UTF_8.name()))
                            .put("type", if (type == "text/plain") "application/json" else type)
                    }
                    else -> result.put("code", "SOURCE_NOT_SUPPORTED")
                }
            }
        } catch (_: InterruptedIOException) {
            result.put("code", "NETWORK_TIMEOUT")
        } catch (_: SSLException) {
            result.put("code", "TLS_ERROR")
        } catch (_: IllegalArgumentException) {
            result.put("code", "SOURCE_URL_INVALID")
        } catch (_: java.io.IOException) {
            result.put("code", "NETWORK_ERROR")
        }
    }
}
