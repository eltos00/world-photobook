package com.eltos00.worldphotobook

import android.app.Application
import android.content.ComponentName
import android.content.Intent
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class AndroidSmokeTest {
    @Test fun acceptsImageSharesButRejectsUngrantedFiles() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        for (action in listOf(Intent.ACTION_SEND,Intent.ACTION_SEND_MULTIPLE)) {
            val request=Intent(action).setType("image/webp").setPackage(context.packageName)
            val handlers=context.packageManager.queryIntentActivities(request,android.content.pm.PackageManager.MATCH_DEFAULT_ONLY)
            assertTrue(handlers.any { it.activityInfo.name==MainActivity::class.java.name })
            assertTrue(runCatching { SharedImages.receive(context,request) }.isFailure)
        }
        for (url in listOf("file:///private/image.webp","https://example.org/image.webp","content://ungranted.example/image")) {
            val request=Intent(Intent.ACTION_SEND).setType("image/webp")
                .putExtra(Intent.EXTRA_STREAM,android.net.Uri.parse(url)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            assertTrue(runCatching { SharedImages.receive(context,request) }.isFailure)
        }
    }

    @Test fun photobookPluginRegisteredWithNativeCatalogFetch() {
        // Plugin 以 Photobook 名稱註冊（MainActivity.registerPlugin），且原生目錄方法可用。
        val annotation = PhotobookPlugin::class.java.getAnnotation(CapacitorPlugin::class.java)
        assertEquals("Photobook", annotation?.name)
        val fetch = PhotobookPlugin::class.java.methods.singleOrNull { it.name == "fetchPublicCatalog" }
        assertTrue("fetchPublicCatalog 已宣告", fetch != null)
        assertTrue(fetch!!.isAnnotationPresent(PluginMethod::class.java))
        assertEquals(90107, BuildConfig.VERSION_CODE)
        assertTrue(BuildConfig.VERSION_NAME.startsWith("9.1.7"))
    }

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
    @Test fun photoSiteOpensLinksInIsolatedReader() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val reader = context.packageManager.getActivityInfo(ComponentName(context, PhotoSiteActivity::class.java), 0)
        assertTrue(reader.processName.endsWith(":photos"))
        assertFalse(reader.exported)
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            // 從 Vue 主視窗點擊一般新分頁連結，驗證完整導覽路徑與原生視窗。
            val timeout = System.nanoTime() + TimeUnit.SECONDS.toNanos(30)
            var opened = false
            do {
                val latch = CountDownLatch(1)
                scenario.onActivity { activity ->
                    activity.bridge.webView.evaluateJavascript("""(() => {
                        if (!document.querySelector('.site-bottom') || location.hash !== '#/people') return false;
                        const a = document.createElement('a');
                        a.target = '_blank';
                        a.href = 'https://eltos00.github.io/world-photobook/android-capture-verification/catalog.html';
                        document.body.append(a);
                        a.click();
                        return true;
                    })()""") { opened = it == "true"; latch.countDown() }
                }
                latch.await(3, TimeUnit.SECONDS)
                if (!opened) Thread.sleep(250)
            } while (!opened && System.nanoTime() < timeout)
            assertTrue("已點擊一般來源連結", opened)
            // 目錄有兩個同名連結。等封面排版完成，再按實際可見的第一個連結。
            val catalog = By.desc("已開啟 擷取驗收作品")
            assertTrue("原站載入完成", device.wait(Until.hasObject(catalog), 35_000))
            val first = By.text("第1話")
            val heading = By.text("擷取驗收作品 第1話")
            assertTrue("原站目錄", device.wait(Until.hasObject(first), 35_000))
            device.waitForIdle(5_000)
            for (attempt in 1..3) {
                if (device.hasObject(heading)) break
                val rect = device.findObjects(first).map { it.visibleBounds }
                    .filter { !it.isEmpty }.minByOrNull { it.top }
                if (rect != null) device.click(rect.centerX(), rect.centerY())
                if (device.wait(Until.hasObject(heading), 8_000)) break
            }
            assertTrue("點擊後應顯示章節標題：" + device.findObjects(By.text(java.util.regex.Pattern.compile(".+"))).take(12).map { it.text },
                device.hasObject(heading))
            device.waitForIdle(5_000)
            assertTrue("文章載入完成", device.wait(Until.hasObject(By.desc("已開啟 擷取驗收作品 第1話")), 20_000))
            device.findObject(By.text("上頁")).click()
            assertTrue("返回目錄", device.wait(Until.hasObject(catalog), 25_000))
            assertTrue("目錄文章已離開", device.wait(Until.gone(heading), 10_000))
            device.findObject(By.text("關閉")).click()
            assertTrue("關閉原站", device.wait(Until.gone(By.text("上頁")), 12_000))
        }
    }

    @Test fun remoteReaderShowsNativeToolbarAndReturns() {
        val instrument = InstrumentationRegistry.getInstrumentation()
        val device = UiDevice.getInstance(instrument)
        // 先清除工具列偏好，避免先前執行殘留的收合／隱藏按鈕狀態污染本測試；
        // :reader 程序尚未啟動時清除，主程序寫入的檔案會被閱讀器讀到。
        instrument.targetContext.getSharedPreferences("manga-controls", android.content.Context.MODE_PRIVATE)
            .edit().clear().commit()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            device.waitForIdle(5_000)
            scenario.onActivity { activity ->
                val url = "https://m.manhuagui.com/comic/4841/#chapter"
                activity.startActivity(Intent(activity, MangaBrowserActivity::class.java)
                    .putExtra("work", "instrumented-reader")
                    .putExtra("original", url)
                    .putExtra("url", url))
            }
            // :reader 是獨立程序，冷啟動（含 WebView 初始化）在 CI 模擬器上可能較慢，
            // 先等工具列把手出現作為 Activity 就緒訊號，再檢查工具列按鈕。
            val handle = device.wait(
                Until.findObject(By.desc(java.util.regex.Pattern.compile("拖曳工具列|展開工具列"))),
                30_000
            )
            assertTrue("原站 Activity 顯示隔離的原生工具列", handle != null)
            // 若工具列處於收合狀態，先展開再驗證按鈕，避免狀態殘留造成假失敗。
            device.findObject(By.desc("展開工具列"))?.click()
            val toolbar = device.wait(Until.findObject(By.desc("返回漫畫書架")), 15_000)
            assertTrue("原站 Activity 顯示隔離的原生工具列", toolbar != null)
            assertTrue(device.hasObject(By.desc("記錄閱讀位置")))
            toolbar!!.click()
            assertTrue(device.wait(Until.gone(By.desc("返回漫畫書架")), 12_000))
        }
    }

}
