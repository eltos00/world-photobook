package com.eltos00.worldphotobook

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URI

object MangaPosition {
    private val idPattern = Regex("[A-Za-z0-9_-]{1,128}")
    private val sensitive = Regex("token|secret|password|credential|signature|session|auth|api.?key|cookie", RegexOption.IGNORE_CASE)

    fun validWork(id: String?) = id != null && idPattern.matches(id)

    fun publicUrl(value: String?): String? {
        if (value == null || value.length > 2048 || value.contains('\\')) return null
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        val host = uri.host?.lowercase()?.trimEnd('.') ?: return null
        if (uri.scheme != "https" || uri.rawUserInfo != null || !host.contains('.') ||
            host.matches(Regex("[0-9.]+")) || host.endsWith(".localhost") || host.endsWith(".local") ||
            host.endsWith(".internal") || uri.port !in listOf(-1, 443)) return null
        return uri.toASCIIString()
    }

    fun savedUrl(value: String?): String? {
        val valid = publicUrl(value) ?: return null
        val uri = URI(valid)
        if (sensitive.containsMatchIn(uri.path.orEmpty()) || sensitive.containsMatchIn(uri.query.orEmpty()) ||
            sensitive.containsMatchIn(uri.fragment.orEmpty())) return null
        return valid
    }

    fun catalogUrl(value: String?): String? {
        val safe = savedUrl(value) ?: return null
        val uri = URI(safe)
        // 公開目錄請求僅接受標準網址。查詢與片段可能含使用者憑證。
        return safe.takeIf { uri.rawQuery == null && uri.rawFragment == null }
    }

    fun key(value: String?): String? {
        val uri = savedUrl(value)?.let(::URI) ?: return null
        val query = uri.rawQuery.orEmpty().split('&').filter {
            it.isNotEmpty() && !it.startsWith("utm_", true) && !it.startsWith("fbclid=", true)
        }.joinToString("&")
        return "https://${uri.host.lowercase().trimEnd('.')}${uri.rawPath.trimEnd('/')}" +
            (if (query.isEmpty()) "" else "?$query") +
            (if (uri.rawFragment.isNullOrEmpty()) "" else "#${uri.rawFragment}")
    }

    fun sameSite(first: String?, second: String?): Boolean {
        fun host(value: String?) = publicUrl(value)?.let(::URI)?.host?.lowercase()
            ?.trimEnd('.')?.removePrefix("www.")?.removePrefix("m.")
        return host(first)?.let { it == host(second) } == true
    }

    fun find(stored: JSONObject, url: String): JSONObject? {
        val history = stored.optJSONArray("history") ?: return null
        return (0 until history.length()).asSequence().mapNotNull { history.optJSONObject(it) }
            .firstOrNull { key(it.optString("url")) == key(url) }
    }

    private val chapterPattern = Regex("(?:第\\s*)?([0-9]{1,5}(?:\\.[0-9]+)?)\\s*[話话章卷集回]")
    private fun normalized(value: String) = java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFKC)
    fun chapterNumber(label: String?): String? = label?.let { chapterPattern.find(normalized(it))?.groupValues?.get(1) }

    fun chapterLabel(url: String, original: String, target: String, known: String, workTitle: String, title: String): String? {
        val current = key(url)
        if (current != null && current == key(target) && known.isNotBlank()) return known
        if (!sameSite(url, original) || current?.substringBefore('#') == key(original)?.substringBefore('#')) return null
        val normalizedTitle = normalized(title).lowercase()
        val normalizedWork = normalized(workTitle).trim().lowercase()
        return if (normalizedWork.isNotEmpty() && normalizedTitle.contains(normalizedWork))
            chapterPattern.find(normalizedTitle)?.value else null
    }

    fun diagnosticUrl(value: String?): String? {
        val uri = publicUrl(value)?.let(::URI) ?: return null
        val path = uri.path.orEmpty().split('/').joinToString("/") {
            if (sensitive.containsMatchIn(it) || Regex("[A-Za-z0-9_+-]{24,}").containsMatchIn(it)) "[隱藏]" else it
        }
        return "${uri.scheme}://${uri.host}$path"
    }

    private fun file(context: Context, work: String, report: Boolean = false): AtomicFile {
        require(validWork(work))
        val directory = File(context.filesDir, if (report) "manga-browser-diagnostics" else "manga-browser")
        check(directory.isDirectory || directory.mkdirs())
        return AtomicFile(File(directory, "$work.json"))
    }

    fun read(context: Context, work: String): JSONObject =
        runCatching { JSONObject(String(file(context, work).readFully(), Charsets.UTF_8)) }.getOrElse { JSONObject() }

    fun write(context: Context, work: String, position: JSONObject): Boolean = runCatching {
        val stored = read(context, work)
        val previous = stored.optJSONArray("history") ?: JSONArray()
        val history = JSONArray().put(position)
        for (index in 0 until previous.length()) {
            if (history.length() >= 40) break
            val item = previous.optJSONObject(index) ?: continue
            if (key(item.optString("url")) != key(position.optString("url"))) history.put(item)
        }
        val latestChapter = if (position.optBoolean("confirmedChapter")) position
            else stored.optJSONObject("latestChapter")
        writeFile(file(context, work), JSONObject().put("latest", position).put("latestChapter", latestChapter).put("history", history))
    }.getOrDefault(false)

    fun readDiagnostic(context: Context, work: String): JSONObject? =
        runCatching { JSONObject(String(file(context, work, report = true).readFully(), Charsets.UTF_8)) }.getOrNull()

    fun writeDiagnostic(context: Context, work: String, value: JSONObject): Boolean =
        runCatching { writeFile(file(context, work, report = true), value) }.getOrDefault(false)

    private fun writeFile(storage: AtomicFile, value: JSONObject): Boolean {
        val output = storage.startWrite()
        try {
            output.write(value.toString().toByteArray(Charsets.UTF_8))
            storage.finishWrite(output)
        } catch (failure: Exception) {
            storage.failWrite(output)
            throw failure
        }
        return true
    }
}
