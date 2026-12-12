package com.eltos00.worldphotobook

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.Charset

class PublicCatalogTest {
    @Test fun validatedCatalogUrlAcceptsPublicHttpsOnly() {
        assertEquals(
            "https://example.org/comic/4841/?page=2",
            PublicCatalog.validatedCatalogUrl("https://example.org/comic/4841/?page=2#chapter"),
        )
        assertEquals(
            "https://example.org:443/comic/",
            PublicCatalog.validatedCatalogUrl("https://example.org:443/comic/"),
        )
        listOf(
            "http://example.org/comic/",
            "https://user:pass@example.org/comic/",
            "https://localhost/comic/",
            "https://127.0.0.1/comic/",
            "https://[::1]/comic/",
            "https://nas.home/comic/",
            "https://server.lan/comic/",
            "https://metadata.google.internal/comic/",
            "https://example.org:8443/comic/",
            "https://example/comic/",
            "file:///data/local/tmp/file",
            "",
        ).forEach { assertNull(it, PublicCatalog.validatedCatalogUrl(it)) }
        assertNull(PublicCatalog.validatedCatalogUrl(null))
    }

    @Test fun sensitiveQueryKeysAreRejected() {
        listOf(
            "token=abc", "access_token=abc", "api_key=abc", "apiKey=abc", "x-api-key=abc",
            "key=abc", "secret=abc", "password=abc", "AUTH=abc", "sessionId=abc",
            "cookie=abc", "signature=abc", "sign=abc", "%74oken=abc", "page=2&token=abc",
        ).forEach { query ->
            assertTrue(query, PublicCatalog.hasSensitiveQuery(query))
            assertNull(query, PublicCatalog.validatedCatalogUrl("https://example.org/comic/?$query"))
        }
        // 一般參數不可誤殺。
        listOf("page=2", "author=someone", "monkey=1", "keyword=hero", "sortkey=asc", "chapter=12")
            .forEach { query -> assertFalse(query, PublicCatalog.hasSensitiveQuery(query)) }
        assertFalse(PublicCatalog.hasSensitiveQuery(null))
        assertFalse(PublicCatalog.hasSensitiveQuery(""))
    }

    @Test fun desensitizedUrlKeepsOnlyOriginAndPath() {
        assertEquals(
            "https://example.org/comic/4841/",
            PublicCatalog.desensitizedUrl("https://example.org/comic/4841/?token=private#chapter"),
        )
        assertEquals(
            "https://example.org/comic/4841/",
            PublicCatalog.desensitizedUrl("https://user:pass@example.org/comic/4841/?page=2"),
        )
        // 相對重新導向以原網址解析，仍去除 query。
        assertEquals(
            "https://example.org/login",
            PublicCatalog.desensitizedUrl("/login?next=/comic/", "https://example.org/comic/"),
        )
        // 私有／保留 host 不外洩。
        assertEquals("", PublicCatalog.desensitizedUrl("https://nas.lan/admin?token=private"))
        assertEquals("", PublicCatalog.desensitizedUrl("javascript:alert(1)"))
        assertEquals("", PublicCatalog.desensitizedUrl(null))
        assertEquals("", PublicCatalog.desensitizedUrl(""))
    }

    @Test fun charsetParsingFallsBackToUtf8() {
        assertEquals(Charsets.UTF_8, PublicCatalog.charsetFor(null))
        assertEquals(Charsets.UTF_8, PublicCatalog.charsetFor("text/html"))
        assertEquals(Charsets.UTF_8, PublicCatalog.charsetFor("text/html; charset=not-a-charset"))
        assertEquals(Charset.forName("GBK"), PublicCatalog.charsetFor("text/html; charset=GBK"))
        assertEquals(
            Charset.forName("Shift_JIS"),
            PublicCatalog.charsetFor("text/html; charset=\"Shift_JIS\""),
        )
    }

    @Test fun catalogContentTypesAreLimitedToHtmlAndJson() {
        assertTrue(PublicCatalog.isCatalogContentType("text/html; charset=UTF-8"))
        assertTrue(PublicCatalog.isCatalogContentType("application/json"))
        assertTrue(PublicCatalog.isCatalogContentType("application/ld+json"))
        assertFalse(PublicCatalog.isCatalogContentType("image/png"))
        assertFalse(PublicCatalog.isCatalogContentType("application/octet-stream"))
        assertFalse(PublicCatalog.isCatalogContentType(null))
        assertEquals("text/html", PublicCatalog.mimeType("Text/HTML; charset=UTF-8"))
    }

    @Test fun chapterFromTitleArabicAndChineseNumbers() {
        assertEquals(
            PublicCatalog.ChapterIdentity("第12話", "12", true),
            PublicCatalog.identifyChapter("作品 第12話 標題", "https://example.org/comic/1/"),
        )
        assertEquals("12.5", PublicCatalog.identifyChapter("第12.5話", null).chapterNumber)
        assertEquals("12", PublicCatalog.identifyChapter("第１２話", null).chapterNumber)
        assertEquals("12", PublicCatalog.identifyChapter("第十二話", null).chapterNumber)
        assertEquals("23", PublicCatalog.identifyChapter("第二十三章", null).chapterNumber)
        assertEquals("105", PublicCatalog.identifyChapter("第一百零五回", null).chapterNumber)
        assertEquals("3", PublicCatalog.identifyChapter("第三卷", null).chapterNumber)
        assertEquals("7", PublicCatalog.identifyChapter("Chapter 7", null).chapterNumber)
        assertEquals("12", PublicCatalog.chineseNumber("十二"))
        assertEquals("10000", PublicCatalog.chineseNumber("一萬"))
        assertNull(PublicCatalog.chineseNumber("abc"))
    }

    @Test fun chapterFromUrlPatterns() {
        // manhuaren：/m<章節ID>/ 已識別，但 ID 不是章號。
        val manhuaren = PublicCatalog.identifyChapter("作品標題", "https://www.manhuaren.com/m123456/")
        assertTrue(manhuaren.identified)
        assertEquals("m123456", manhuaren.chapter)
        assertNull(manhuaren.chapterNumber)

        // manhuagui：/comic/<作品ID>/<章節ID>.html 已識別，但 ID 不是章號。
        val manhuagui = PublicCatalog.identifyChapter(null, "https://m.manhuagui.com/comic/4841/98765.html")
        assertTrue(manhuagui.identified)
        assertEquals("98765.html", manhuagui.chapter)
        assertNull(manhuagui.chapterNumber)

        // 一般章節數字型態可得章號。
        assertEquals("34", PublicCatalog.identifyChapter(null, "https://example.org/chapter/34").chapterNumber)
        assertEquals("34.5", PublicCatalog.identifyChapter(null, "https://example.org/chapters/34.5.html").chapterNumber)
        assertEquals("7", PublicCatalog.identifyChapter(null, "https://example.org/hero-chapter-7").chapterNumber)
        assertEquals("9", PublicCatalog.identifyChapter(null, "https://example.org/read?chapter=9").chapterNumber)

        // 標題章號優先於原站 ID。
        val titled = PublicCatalog.identifyChapter("第5話", "https://www.manhuaren.com/m123456/")
        assertEquals("5", titled.chapterNumber)
    }

    @Test fun unidentifiedChapterIsMarkedAsSuch() {
        val work = PublicCatalog.identifyChapter("作品目錄", "https://m.manhuagui.com/comic/4841/")
        assertFalse(work.identified)
        assertNull(work.chapter)
        assertNull(work.chapterNumber)
        assertFalse(PublicCatalog.identifyChapter(null, null).identified)
        assertFalse(PublicCatalog.identifyChapter("首頁", "https://example.org/").identified)
    }
}
