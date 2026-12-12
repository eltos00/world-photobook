package com.eltos00.worldphotobook

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class MangaPositionTest {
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
    @Test fun chapterIdentityHonorsWorkAndDeduplicatesTrackingLinks() {
        val work = "https://m.manhuagui.com/comic/4841/#chapter"
        val url = "https://m.manhuagui.com/comic/4841/900.html"
        assertEquals(MangaPosition.key(url), MangaPosition.key("$url?utm_source=test"))
        assertEquals("第12話", MangaPosition.chapterLabel(url, work, work, "", "王者天下", "王者天下 第１２話"))
        assertNull(MangaPosition.chapterLabel(url, work, work, "", "王者天下", "另一部作品 第12話"))
        assertNull(MangaPosition.chapterLabel(work, work, work, "", "王者天下", "王者天下 第12話"))
        assertNull(MangaPosition.catalogUrl("$url?session=ignored"))
        assertEquals("12", MangaPosition.chapterNumber("第12話"))
    }
}
