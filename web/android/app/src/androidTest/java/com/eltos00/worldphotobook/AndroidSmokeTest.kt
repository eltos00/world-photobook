package com.eltos00.worldphotobook

import android.app.Application
import android.content.ComponentName
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.json.JSONObject
import java.io.File
import java.util.regex.Pattern
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class AndroidSmokeTest {
    @Test fun bundledAppOpensWithSixTabsAndReaderIsIsolated() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val reader = context.packageManager.getActivityInfo(ComponentName(context, MangaBrowserActivity::class.java), 0)
        assertTrue(reader.processName.endsWith(":reader"))
        assertFalse(reader.exported)
        assertFalse(Application.getProcessName().endsWith(":reader"))
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val timeout = System.nanoTime() + TimeUnit.SECONDS.toNanos(25)
            do {
                val latch = CountDownLatch(1)
                var state: String? = null
                scenario.onActivity { activity ->
                    val value = activity.bridge.webView
                    assertFalse(value.settings.allowFileAccess)
                    value.evaluateJavascript("JSON.stringify({origin:location.origin,tabs:[...document.querySelectorAll('.site-bottom .tab')].map(a=>a.textContent.trim())})") {
                        state = it
                        latch.countDown()
                    }
                }
                latch.await(3, TimeUnit.SECONDS)
                if (state?.contains("收藏") == true) {
                    assertTrue(state!!.contains("https://localhost"))
                    listOf("首頁","探索","人物","相簿","漫畫","收藏").forEach { assertTrue(state!!.contains(it)) }
                    return
                }
                Thread.sleep(250)
            } while (System.nanoTime() < timeout)
            assertEquals("bundled Vue app with six tabs", "app did not render")
        }
    }
    private fun js(scenario: ActivityScenario<MainActivity>, script: String): String {
        val latch = CountDownLatch(1)
        var value = "null"
        scenario.onActivity { activity ->
            activity.bridge.webView.evaluateJavascript(script) {
                value = it ?: "null"
                latch.countDown()
            }
        }
        assertTrue("WebView 回應逾時", latch.await(8, TimeUnit.SECONDS))
        return value
    }

    private fun until(message: String, seconds: Long = 20, check: () -> Boolean) {
        val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
        do {
            if (check()) return
            Thread.sleep(250)
        } while (System.nanoTime() < end)
        throw AssertionError(message)
    }

    private fun work(scenario: ActivityScenario<MainActivity>, id: String, title: String, url: String) {
        until("Vue 主畫面啟動") { js(scenario, "!!document.querySelector('.site-bottom')") == "true" }
        js(scenario, """
            (() => {
              window.wpTestReady = false;
              const request = indexedDB.open('wp-manga-library', 2);
              request.onupgradeneeded = () => ['books','sources','pages','cache','sync-diagnostics']
                .forEach(name => request.result.createObjectStore(name));
              request.onsuccess = () => {
                const db = request.result, tx = db.transaction('books', 'readwrite');
                tx.objectStore('books').put({
                  id: '$id', title: ${JSONObject.quote(title)}, url: '$url', originalUrl: '$url',
                  shelf: true, chapters: [], read: [], bookmarks: {}, positions: {}, reader: {}, updated: Date.now()
                }, '$id');
                tx.oncomplete = () => { db.close(); location.hash = '/manga/work/$id'; window.wpTestReady = true; };
              };
            })()
        """.trimIndent())
        until("作品頁已載入") { js(scenario, "!!window.wpTestReady && !!document.querySelector('#chapters-heading')") == "true" }
    }

    private fun click(scenario: ActivityScenario<MainActivity>, name: String) =
        assertEquals("true", js(scenario, """
            (() => {
              const node = [...document.querySelectorAll('button,a')].find(x=>x.textContent.trim() === ${JSONObject.quote(name)});
              if (!node || node.disabled) return false;
              node.click(); return true;
            })()
        """.trimIndent()))

    private fun report(scenario: ActivityScenario<MainActivity>, id: String): JSONObject {
        click(scenario, "同步章節")
        js(scenario, """
            (() => {
              window.wpTestReport = null;
              const check = () => {
                const request = indexedDB.open('wp-manga-library', 2);
                request.onsuccess = () => {
                  const db = request.result;
                  const all = db.transaction('sync-diagnostics').objectStore('sync-diagnostics').getAll();
                  all.onsuccess = () => {
                    db.close();
                    const report = all.result.filter(item=>item.workId === '$id').at(-1);
                    if (report && report.finalStatus !== 'running') window.wpTestReport = report;
                    else setTimeout(check, 200);
                  };
                };
              };
              check();
            })()
        """.trimIndent())
        var serialized = "null"
        until("同步診斷須寫入 IndexedDB", 25) {
            serialized = js(scenario, "window.wpTestReport")
            serialized.startsWith("{")
        }
        return JSONObject(serialized)
    }

    private fun saveReport(name: String, report: JSONObject) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        File(context.filesDir, "$name.json").writeText(report.toString(2))
    }

    @Test fun authorizedCatalogAndNativeProgressSurviveActivityRecreation() {
        val instrument = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrument)
        val ref = InstrumentationRegistry.getArguments().getString("fixtureRef") ?: "main"
        require(ref.matches(Regex("[a-zA-Z0-9]+")))
        val root = "https://raw.githubusercontent.com/eltos00/world-photobook/$ref"
        val chapter = "$root/docs/PROJECT_ARCHITECTURE.md"
        val id = "authorized-android-test"
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            work(scenario, id, "測試作品", "$root/web/android/app/src/androidTest/fixtures/catalog.json")
            val result = report(scenario, id)
            saveReport("android-authorized-sync", result)
            val request = result.getJSONArray("requests").getJSONObject(0)
            assertEquals("resolved", request.getString("nativeCall"))
            assertEquals(200, request.getInt("http"))
            assertEquals(2, result.getJSONObject("statistics").getInt("savedChapters"))
            assertTrue(result.getJSONObject("statistics").getBoolean("indexedDbWritten"))
            click(scenario, "第1話 ↗")
            val toolbar = device.wait(Until.findObject(By.desc("返回漫畫書架")), 12_000)
            assertTrue("顯示隔離的原生工具列", toolbar != null)
            assertTrue(device.hasObject(By.desc("記錄閱讀位置")))
            until("已確認章節網址") {
                MangaPosition.read(instrument.targetContext, id).optJSONObject("latestChapter")?.optString("url") == chapter
            }
            device.swipe(device.displayWidth / 2, device.displayHeight * 3 / 4,
                device.displayWidth / 2, device.displayHeight / 4, 24)
            until("已記錄非零捲動位置") {
                (MangaPosition.read(instrument.targetContext, id).optJSONObject("latestChapter")?.optInt("scrollY") ?: 0) > 0
            }
            toolbar!!.click()
            assertTrue(device.wait(Until.gone(By.desc("返回漫畫書架")), 8_000))
        }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            until("Vue 主畫面重新載入") { js(scenario, "!!document.querySelector('.site-bottom')") == "true" }
            js(scenario, "location.hash='/manga/work/$id'")
            until("作品頁顯示繼續閱讀") {
                js(scenario, "[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='繼續閱讀')") == "true"
            }
            click(scenario, "繼續閱讀")
            val toolbar = device.wait(Until.findObject(By.desc("返回漫畫書架")), 12_000)
            assertTrue(toolbar != null)
            until("原生 WebView 恢復章節捲動位置") {
                MangaPosition.read(instrument.targetContext, id).optJSONObject("latestChapter")?.optString("restore") == "scroll-restored"
            }
            val stored = MangaPosition.read(instrument.targetContext, id)
            assertEquals(chapter, stored.getJSONObject("latestChapter").getString("url"))
            assertEquals(1, stored.getJSONArray("history").length())
            toolbar!!.click()
            assertTrue(device.wait(Until.gone(By.desc("返回漫畫書架")), 8_000))
            saveReport("android-native-position", stored)
        }
    }

    @Test fun suppliedSourcesRecordActualAndroidResults() {
        val instrument = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrument)
        val sources = listOf("manhuaren" to "https://www.manhuaren.com/manhua-wangzhetianxia/",
            "manhuagui" to "https://m.manhuagui.com/comic/4841/#chapter")
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            for ((id, url) in sources) {
                work(scenario, id, "王者天下", url)
                val sync = report(scenario, id)
                assertEquals("resolved", sync.getJSONArray("requests").getJSONObject(0).getString("nativeCall"))
                click(scenario, "開啟原站 ↗")
                val toolbar = device.wait(Until.findObject(By.desc("返回漫畫書架")), 12_000)
                assertTrue(toolbar != null)
                // 原站可依當時網路或存取條件回傳不同結果，輸出真實導覽事件供驗收。
                val chapter = device.wait(Until.findObject(By.text(Pattern.compile("第\\s*[0-9]+\\s*[話话回章]"))), 8_000)
                chapter?.click()
                if (chapter != null) Thread.sleep(3_000)
                repeat(4) {
                    if (device.hasObject(By.desc("返回漫畫書架"))) {
                        device.pressBack()
                        device.wait(Until.gone(By.desc("返回漫畫書架")), 1_500)
                    }
                }
                assertTrue(device.wait(Until.gone(By.desc("返回漫畫書架")), 8_000))
                click(scenario, "Android 瀏覽診斷")
                var browser = "null"
                until("Vue 已收到原生導覽診斷") {
                    browser = js(scenario, """
                       (()=>{const field=document.querySelector('textarea[readonly]');return field ? JSON.parse(field.value):null})()
                    """.trimIndent())
                    browser.startsWith("{")
                }
                saveReport("android-$id", JSONObject().put("sync",sync).put("browser",JSONObject(browser)).put("visibleChapterLink", chapter != null))
                device.pressBack()
            }
        }
    }
}
