package com.eltos00.worldphotobook

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.Charset

/**
 * 公開目錄抓取與章節識別的純函式。
 *
 * 這裡不碰 Android API、不保存任何資料，方便單元測試直接覆蓋。
 * 原則：只接受公開 HTTPS、不帶憑證、不繞過登入／付費牆／防盜連，
 * 錯誤與診斷輸出永遠不包含完整 query。
 */
object PublicCatalog {
    /** 原生目錄回應上限（bytes），超過即拒絕，避免記憶體被塞爆。 */
    const val MAX_BYTES = 1_250_000

    /** 章節識別結果；chapterNumber 只放真正的章節數字，原站內部 ID 不冒充章號。 */
    data class ChapterIdentity(
        val chapter: String?,
        val chapterNumber: String?,
        val identified: Boolean,
    )

    // 私有／保留用途的主機尾綴，沿用並擴充 MangaPosition.publicUrl 的規則。
    private val reservedSuffixes = listOf(
        ".localhost", ".local", ".internal", ".intranet", ".home", ".lan",
        ".corp", ".invalid", ".test", ".example", ".onion", ".alt", ".localdomain",
    )

    // 查詢參數鍵名只要「包含」這些字串即視為敏感（例如 access_token、sessionId）。
    private val sensitiveSubstrings = listOf(
        "token", "secret", "password", "passwd", "credential", "signature",
        "session", "cookie", "apikey", "privatekey", "authorization", "bearer", "authcode",
    )

    // 以分隔符切段後完全相符才算敏感，避免誤殺 author、monkey、keyword 等正常參數。
    private val sensitiveSegments = setOf(
        "key", "auth", "sign", "sig", "pwd", "token", "secret", "password",
        "session", "cookie", "signature", "credential", "bearer",
    )

    private fun isReservedHost(host: String): Boolean {
        val normalized = host.lowercase().trimEnd('.')
        if (normalized == "localhost" || normalized.startsWith("metadata.")) return true
        if (reservedSuffixes.any { normalized.endsWith(it) }) return true
        // 純數字／IP 型主機一律拒絕（公開目錄應使用網域名稱）。
        if (normalized.matches(Regex("[0-9.]+")) || normalized.contains(':')) return true
        return false
    }

    /** 查詢字串是否含有敏感參數鍵名（大小寫不敏感，含 URL 編碼後的鍵名）。 */
    fun hasSensitiveQuery(rawQuery: String?): Boolean {
        if (rawQuery.isNullOrEmpty()) return false
        return rawQuery.split('&', ';').any { pair ->
            val rawKey = pair.substringBefore('=')
            val decoded = runCatching { URLDecoder.decode(rawKey, "UTF-8") }.getOrDefault(rawKey)
            val key = decoded.lowercase()
            val compact = key.replace(Regex("[^a-z0-9]"), "")
            val segments = key.split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
            sensitiveSubstrings.any { compact.contains(it) } ||
                segments.any { it in sensitiveSegments }
        }
    }

    /**
     * 驗證可由原生層抓取的公開目錄網址；合格時回傳去除 fragment 的網址，否則 null。
     * 拒絕：非 HTTPS、userInfo、私有／保留 host、非 443 連接埠、敏感查詢參數。
     */
    fun validatedCatalogUrl(value: String?): String? {
        if (value.isNullOrBlank() || value.length > 2048) return null
        if (value.any { it.isWhitespace() || it.isISOControl() }) return null
        val public = MangaPosition.publicUrl(value) ?: return null
        val uri = runCatching { URI(public) }.getOrNull() ?: return null
        val host = uri.host?.lowercase()?.trimEnd('.') ?: return null
        if (isReservedHost(host)) return null
        // 主機標籤需為一般 DNS 形式，頂層網域不可全為數字。
        val labels = host.split('.')
        if (labels.size < 2 || labels.any { !it.matches(Regex("[a-z0-9]([a-z0-9-]*[a-z0-9])?")) }) return null
        if (labels.last().all { it.isDigit() }) return null
        if (hasSensitiveQuery(uri.rawQuery)) return null
        // fragment 不會送到伺服器，直接移除，避免後續診斷輸出夾帶。
        return public.substringBefore('#')
    }

    /**
     * 去敏網址：只保留 origin + path，移除 userInfo、query 與 fragment。
     * [base] 用於解析相對的重新導向位置；私有／保留 host 一律回傳空字串不外洩。
     */
    fun desensitizedUrl(value: String?, base: String? = null): String {
        val raw = value?.trim().orEmpty()
        if (raw.isEmpty()) return ""
        val uri = runCatching {
            val parsed = URI(raw)
            if (parsed.isAbsolute || base == null) parsed else URI(base).resolve(parsed)
        }.getOrNull() ?: return ""
        val scheme = uri.scheme?.lowercase() ?: return ""
        if (scheme != "https" && scheme != "http") return ""
        val host = uri.host?.lowercase()?.trimEnd('.') ?: return ""
        if (isReservedHost(host)) return ""
        val defaultPort = if (scheme == "https") 443 else 80
        val port = if (uri.port != -1 && uri.port != defaultPort) ":${uri.port}" else ""
        val path = uri.rawPath.orEmpty().ifEmpty { "/" }
        return "$scheme://$host$port$path"
    }

    /** 取 Content-Type 的 MIME 部分（小寫、去除參數）。 */
    fun mimeType(contentType: String?): String =
        contentType.orEmpty().substringBefore(';').trim().lowercase()

    /** 只有 HTML／JSON 目錄內容才把 body 交給 JS，其餘型別一律不回傳內容。 */
    fun isCatalogContentType(contentType: String?): Boolean {
        val mime = mimeType(contentType)
        return mime == "text/html" || mime == "application/json" || mime == "text/json" ||
            (mime.startsWith("application/") && mime.endsWith("+json"))
    }

    /** 依 Content-Type 解析 charset；缺省或無法識別時退回 UTF-8。 */
    fun charsetFor(contentType: String?): Charset {
        val name = Regex("""(?i)charset\s*=\s*"?([^";\s]+)""")
            .find(contentType.orEmpty())?.groupValues?.get(1)
        if (name.isNullOrBlank()) return Charsets.UTF_8
        return runCatching { Charset.forName(name) }.getOrDefault(Charsets.UTF_8)
    }

    /** 中文數字轉阿拉伯數字字串（支援十百千萬億與小數點），無法解析回傳 null。 */
    fun chineseNumber(text: String): String? {
        val digits = mapOf(
            '零' to 0, '〇' to 0, '一' to 1, '二' to 2, '兩' to 2, '两' to 2,
            '三' to 3, '四' to 4, '五' to 5, '六' to 6, '七' to 7, '八' to 8, '九' to 9,
        )
        val smallUnits = mapOf('十' to 10, '百' to 100, '千' to 1000)
        val bigUnits = mapOf('萬' to 10_000L, '万' to 10_000L, '億' to 100_000_000L, '亿' to 100_000_000L)
        val parts = text.split('點', '点')
        if (parts.size > 2 || parts[0].isEmpty()) return null
        var result = 0L
        var section = 0L
        var number = 0L
        var seen = false
        for (char in parts[0]) {
            when {
                digits.containsKey(char) -> { number = digits.getValue(char).toLong(); seen = true }
                smallUnits.containsKey(char) -> {
                    section += (if (number == 0L) 1L else number) * smallUnits.getValue(char)
                    number = 0; seen = true
                }
                bigUnits.containsKey(char) -> {
                    section += number
                    result += section * bigUnits.getValue(char)
                    section = 0; number = 0; seen = true
                }
                else -> return null
            }
        }
        if (!seen) return null
        val integer = result + section + number
        if (parts.size == 1) return integer.toString()
        val fraction = parts[1].map { digits[it] ?: return null }.joinToString("")
        if (fraction.isEmpty()) return null
        return "$integer.$fraction"
    }

    private fun normalizeDigits(text: String): String = buildString {
        for (char in text) {
            append(
                when (char) {
                    in '０'..'９' -> '0' + (char - '０')
                    '．' -> '.'
                    else -> char
                },
            )
        }
    }

    private fun normalizeArabicNumber(text: String): String {
        val parts = text.split('.')
        val integer = parts[0].trimStart('0').ifEmpty { "0" }
        if (parts.size == 1) return integer
        val fraction = parts[1].trimEnd('0')
        return if (fraction.isEmpty()) integer else "$integer.$fraction"
    }

    private val titlePattern = Regex(
        """第\s*([0-9]+(?:\.[0-9]+)?|[零〇一二三四五六七八九十百千萬万億亿兩两]+(?:[點点][零〇一二三四五六七八九]+)?)\s*(話|话|章|回|卷|集|節|节)""",
    )
    private val englishTitlePattern = Regex("""(?i)\b(?:chapter|chap|ch)\.?\s*([0-9]+(?:\.[0-9]+)?)""")

    private fun identityFromText(text: String?): ChapterIdentity? {
        if (text.isNullOrBlank()) return null
        val normalized = normalizeDigits(text)
        titlePattern.find(normalized)?.let { match ->
            val raw = match.groupValues[1]
            val number = if (raw.first().isDigit()) normalizeArabicNumber(raw) else chineseNumber(raw)
            if (number != null) {
                return ChapterIdentity(match.value.replace(Regex("""\s+"""), ""), number, true)
            }
        }
        englishTitlePattern.find(normalized)?.let { match ->
            val number = normalizeArabicNumber(match.groupValues[1])
            return ChapterIdentity("Chapter $number", number, true)
        }
        return null
    }

    /**
     * 由頁面標題與網址識別章節。
     * 優先序：標題第X話／章／回／卷（阿拉伯或中文數字）＞ 網址章節數字 ＞ 原站章節 ID。
     * 原站 ID 型網址（manhuaren /m<id>/、manhuagui /comic/<id>/<chapter>.html）只標記已識別，
     * chapter 放原站識別字串，chapterNumber 維持 null，不把內部 ID 冒充章號。
     * 無法確認時 identified=false，呼叫端仍應保存 URL／標題並標記未識別。
     */
    fun identifyChapter(title: String?, url: String?): ChapterIdentity {
        identityFromText(title)?.let { return it }
        val uri = url?.let { runCatching { URI(it) }.getOrNull() }
            ?: return ChapterIdentity(null, null, false)
        val host = uri.host?.lowercase().orEmpty()
        val path = uri.path.orEmpty()

        // 網址路徑本身含「第X話」等文字（已解碼）時同樣可識別。
        identityFromText(path)?.let { return it }

        // 一般型態：/chapter/<n>、/chapters/<n>.html、/chap/<n>、/ch/<n>
        Regex("""(?i)/(?:chapter|chapters|chap|ch)/([0-9]+(?:\.[0-9]+)?)(?:\.html?)?/?$""")
            .find(path)?.let { match ->
                val number = normalizeArabicNumber(match.groupValues[1])
                return ChapterIdentity("第${number}章", number, true)
            }
        // slug 型態：...-chapter-<n>、.../chapter-<n>
        Regex("""(?i)(?:^|[-_/])chapter[-_]([0-9]+(?:\.[0-9]+)?)(?:\.html?)?/?$""")
            .find(path)?.let { match ->
                val number = normalizeArabicNumber(match.groupValues[1])
                return ChapterIdentity("第${number}章", number, true)
            }
        // 查詢參數型態：?chapter=<n>／?ch=<n>（僅數字，不讀取其他參數）
        uri.rawQuery.orEmpty().split('&').forEach { pair ->
            val key = pair.substringBefore('=').lowercase()
            val value = pair.substringAfter('=', "")
            if ((key == "chapter" || key == "ch") && value.matches(Regex("[0-9]+(\\.[0-9]+)?"))) {
                val number = normalizeArabicNumber(value)
                return ChapterIdentity("第${number}章", number, true)
            }
        }
        // manhuaren 章節頁：/m<章節ID>/
        if (host == "manhuaren.com" || host.endsWith(".manhuaren.com")) {
            Regex("""^/m([0-9]+)(?:\.html?)?/?$""").find(path)?.let { match ->
                return ChapterIdentity("m${match.groupValues[1]}", null, true)
            }
        }
        // manhuagui（及其他 /comic/<作品ID>/<章節ID>.html 型態）章節頁
        Regex("""^/comic/[0-9]+/([0-9]+)\.html?$""").find(path)?.let { match ->
            return ChapterIdentity("${match.groupValues[1]}.html", null, true)
        }
        return ChapterIdentity(null, null, false)
    }
}
