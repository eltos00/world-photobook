package com.eltos00.worldphotobook

import android.app.Application
import android.content.ComponentName
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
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
}
