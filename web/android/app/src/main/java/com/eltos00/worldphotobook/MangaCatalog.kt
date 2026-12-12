package com.eltos00.worldphotobook

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.SocketTimeoutException
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal object MangaCatalog {
    private const val origin = "https://localhost"
    private const val maxBytes = 1_250_000

    fun request(value: String?): JSONObject {
        val result = JSONObject().put("http", JSONObject.NULL).put("attempted", false).put("redirect", "unknown")
        val url = MangaPosition.catalogUrl(value) ?: return result.put("code", "SOURCE_URL_INVALID")
        val connection = URL(url).openConnection() as HttpsURLConnection
        return try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 4500
            connection.readTimeout = 4500
            connection.useCaches = false
            connection.setRequestProperty("Origin", origin)
            connection.setRequestProperty("Accept", "application/json, text/html;q=0.8")
            result.put("attempted", true)
            val started = android.os.SystemClock.elapsedRealtime()
            val http = connection.responseCode
            result.put("http", http.takeIf { it > 0 } ?: JSONObject.NULL)
            result.put("redirect", if (http in 300..399) "blocked" else "none")
            val access = connection.getHeaderField("Access-Control-Allow-Origin")?.trim()
            val type = connection.contentType?.substringBefore(';')?.trim()?.lowercase().orEmpty()
            when {
                http in 300..399 -> result.put("code", "REDIRECT_FAILED")
                http !in 200..299 -> result.put("code", if (http > 0) "HTTP_$http" else "NETWORK_ERROR")
                access != "*" && access != origin -> result.put("code", "SOURCE_ACCESS_NOT_GRANTED")
                Regex("nosnippet|noarchive", RegexOption.IGNORE_CASE)
                    .containsMatchIn(connection.getHeaderField("X-Robots-Tag").orEmpty()) ->
                    result.put("code", "SOURCE_ACCESS_NOT_GRANTED")
                type !in setOf("application/json", "text/html", "application/xhtml+xml") &&
                    !(type == "text/plain" && URL(url).path.endsWith(".json")) ->
                    result.put("code", "SOURCE_NOT_SUPPORTED")
                else -> {
                    val bytes = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    connection.inputStream.use { stream ->
                        while (true) {
                            if (android.os.SystemClock.elapsedRealtime() - started > 8500) throw SocketTimeoutException()
                            val read = stream.read(buffer)
                            if (read < 0) break
                            if (bytes.size() + read > maxBytes) return result.put("code", "SOURCE_TOO_LARGE")
                            bytes.write(buffer, 0, read)
                        }
                    }
                    result.put("body", bytes.toString(Charsets.UTF_8.name()))
                        .put("type", if (type == "text/plain") "application/json" else type)
                }
            }
        } catch (_: SocketTimeoutException) {
            result.put("code", "NETWORK_TIMEOUT")
        } catch (_: javax.net.ssl.SSLException) {
            result.put("code", "TLS_ERROR")
        } catch (_: java.io.IOException) {
            result.put("code", "NETWORK_ERROR")
        } finally {
            connection.disconnect()
        }
    }
}
