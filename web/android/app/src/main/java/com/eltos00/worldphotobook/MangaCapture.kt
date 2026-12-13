package com.eltos00.worldphotobook

import android.content.Context
import java.io.File
import java.net.URI
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal object MangaCapture {
    private const val maxPayload = 1_600_000

    fun sameWork(page: String?, original: String): Boolean {
        val current = MangaPosition.savedUrl(page)?.let(::URI) ?: return false
        val source = MangaPosition.savedUrl(original)?.let(::URI) ?: return false
        fun host(uri: URI) = uri.host.lowercase().removePrefix("www.").removePrefix("m.").trimEnd('.')
        return host(current) == host(source) && current.path.trimEnd('/') == source.path.trimEnd('/')
    }

    fun sanitize(raw: JSONObject, page: String, mode: String): JSONObject {
        val pageUri = URI(page)
        val output = JSONObject().put("mode", mode).put("state", raw.optString("state"))
            .put("title", raw.optString("title").take(150)).put("page", page)
            .put("total", raw.optInt("total").coerceAtLeast(0))
        val excluded = JSONObject()
        for (reason in listOf("outside-visible-catalog", "invalid-or-navigation", "same-page", "other-work",
            "unrecognized-label", "restricted-link", "duplicate", "limit", "cover-permission-unconfirmed")) {
            val count = raw.optJSONObject("excluded")?.optInt(reason) ?: 0
            if (count > 0) excluded.put(reason, count)
        }
        output.put("excluded", excluded)
        val links = JSONArray()
        val rows = raw.optJSONArray("links") ?: JSONArray()
        for (index in 0 until minOf(rows.length(), 1500)) {
            val row = rows.optJSONObject(index) ?: continue
            val url = MangaPosition.savedUrl(row.optString("url")) ?: continue
            if (URI(url).host != pageUri.host) continue
            val title = row.optString("title").trim().take(120)
            if (title.isNotEmpty()) links.put(JSONObject().put("url", url).put("title", title)
                .put("suggested", row.optBoolean("suggested")))
        }
        val covers = JSONArray()
        val images = raw.optJSONArray("covers") ?: JSONArray()
        for (index in 0 until minOf(images.length(), 8)) {
            val row = images.optJSONObject(index) ?: continue
            val url = MangaPosition.savedUrl(row.optString("url")) ?: continue
            val kind = row.optString("kind").takeIf { it in setOf("original", "thumbnail", "preview") } ?: continue
            val license = row.optString("license").takeIf { it.startsWith("https://creativecommons.org/") }?.take(150)
            covers.put(JSONObject().put("url", url).put("kind", kind).put("license", license)
                .put("credit", row.optString("credit").take(120)))
        }
        return output.put("links", links).put("covers", covers)
    }

    private fun directory(context: Context) = File(context.cacheDir, "manga-capture")

    fun store(context: Context, value: JSONObject): String? = runCatching {
        val directory = directory(context)
        check(directory.isDirectory || directory.mkdirs())
        directory.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86_400_000 }?.forEach { it.delete() }
        val id = UUID.randomUUID().toString()
        val bytes = value.toString().toByteArray(Charsets.UTF_8)
        check(bytes.size <= maxPayload)
        File(directory, id).writeBytes(bytes)
        id
    }.getOrNull()

    fun consume(context: Context, id: String?): JSONObject? {
        if (id == null || !Regex("[0-9a-f-]{36}").matches(id)) return null
        val file = File(directory(context), id)
        return runCatching {
            check(file.length() in 1..maxPayload.toLong())
            JSONObject(file.readText())
        }.getOrNull().also { file.delete() }
    }
}
