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

    fun chapterKey(url: String) = url.replace(Regex("#p=[1-9][0-9]{0,4}$"), "")
    fun pageNumber(url: String): Int? {
        val fragment = url.substringAfter('#', "")
        if (fragment.isEmpty() && Regex("""https://(?:m|www)\.manhuagui\.com/comic/\d+/\d+\.html""").matches(url)) return 1
        return Regex("p=([1-9][0-9]{0,4})").matchEntire(fragment)?.groupValues?.get(1)?.toInt()
    }

    fun diagnosticUrl(value: String?): String? {
        val uri = publicUrl(value)?.let(::URI) ?: return null
        val path = uri.path.orEmpty().split('/').joinToString("/") {
            if (sensitive.containsMatchIn(it) || Regex("[A-Za-z0-9_+-]{24,}").containsMatchIn(it)) "[隱藏]" else it
        }
        return "${uri.scheme}://${uri.host}$path"
    }

    private fun file(context: Context, work: String): AtomicFile {
        require(validWork(work))
        val directory = File(context.filesDir, "manga-browser")
        check(directory.isDirectory || directory.mkdirs())
        return AtomicFile(File(directory, "$work.json"))
    }

    fun read(context: Context, work: String): JSONObject =
        runCatching { JSONObject(String(file(context, work).readFully(), Charsets.UTF_8)) }.getOrElse { JSONObject() }

    fun write(context: Context, work: String, position: JSONObject): Boolean = runCatching {
        val storage = file(context, work)
        val stored = read(context, work)
        val previous = stored.optJSONArray("history") ?: JSONArray()
        val history = JSONArray().put(position)
        for (index in 0 until minOf(previous.length(), 39)) {
            val item = previous.optJSONObject(index) ?: continue
            if (chapterKey(item.optString("url")) != chapterKey(position.optString("url"))) history.put(item)
        }
        val output = storage.startWrite()
        try {
            val chapter = if (position.optBoolean("identified") && !position.optBoolean("catalog")) position
                else stored.optJSONObject("latestChapter")
            output.write(JSONObject().put("latest", position).put("latestChapter", chapter).put("history", history).toString().toByteArray(Charsets.UTF_8))
            storage.finishWrite(output)
        } catch (failure: Exception) {
            storage.failWrite(output)
            throw failure
        }
        true
    }.getOrDefault(false)
}
