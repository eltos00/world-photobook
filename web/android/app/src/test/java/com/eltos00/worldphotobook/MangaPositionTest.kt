package com.eltos00.worldphotobook

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class MangaPositionTest {
    @Test fun pagesRemainInOneChapter() {
        val start = "https://m.manhuagui.com/comic/4841/45331.html"
        assertEquals(1, MangaPosition.pageNumber(start))
        assertEquals(2, MangaPosition.pageNumber("$start#p=2"))
        assertEquals(start, MangaPosition.chapterKey("$start#p=2"))
        assertEquals("$start#chapter", MangaPosition.chapterKey("$start#chapter"))
        assertNull(MangaPosition.pageNumber("$start#p=0"))
    }

    @Test fun navigationOnlyAcceptsPublicHttpsOrigins() {
        assertEquals("https://m.manhuagui.com/comic/4841/#chapter", MangaPosition.publicUrl("https://m.manhuagui.com/comic/4841/#chapter"))
        listOf("file:///data/local/tmp/file", "content://android/files", "http://example.org/", "https://localhost/",
            "https://127.0.0.1/", "https://[::1]/", "https://model.local/", "https://example.org:4433/",
            "https://login:password@example.org/", "intent://example.org/").forEach { assertNull(it, MangaPosition.publicUrl(it)) }
        assertFalse(MangaPosition.validWork("../../other"))
    }

    @Test fun diagnosticExcludesPrivateUrlData() {
        val url = "https://example.org/manga/example?token=private#chapter"
        assertNull(MangaPosition.savedUrl(url))
        assertEquals("https://example.org/manga/example", MangaPosition.diagnosticUrl(url))
        assertEquals("https://example.org/[隱藏]/[隱藏]", MangaPosition.diagnosticUrl("https://example.org/token/abcdefghijklmnopqrstuvwxyz"))
    }
}
