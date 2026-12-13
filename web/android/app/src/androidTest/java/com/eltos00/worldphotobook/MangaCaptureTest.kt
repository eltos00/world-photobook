package com.eltos00.worldphotobook

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import android.util.Base64
import android.util.Log
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MangaCaptureTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val root = "https://eltos00.github.io/world-photobook/android-capture-verification"
    private val id = "android-capture-fixture"

    private fun evaluate(scenario: ActivityScenario<MainActivity>, script: String): String {
        val latch = CountDownLatch(1)
        var value = "null"
        scenario.onActivity { activity ->
            activity.bridge.webView.evaluateJavascript(script) {
                value = it ?: "null"
                latch.countDown()
            }
        }
        assertTrue(latch.await(6, TimeUnit.SECONDS))
        return value
    }

    private fun waitFor(message: String, check: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(24)
        do {
            if (check()) return
            Thread.sleep(200)
        } while (System.nanoTime() < deadline)
        throw AssertionError(message)
    }

    private fun press(scenario: ActivityScenario<MainActivity>, label: String) = waitFor("找不到控制項 $label") {
        evaluate(scenario, """(() => {
          const node = [...document.querySelectorAll('button,a')].find(x=>x.textContent.trim() === ${JSONObject.quote(label)});
          if(!node || node.disabled)return false;
          node.click(); return true;
        })()""") == "true"
    }

    private fun record(scenario: ActivityScenario<MainActivity>, role: String) {
        evaluate(scenario, """(() => {
          window.fixtureReports = null;
          const request = indexedDB.open('wp-manga-library', 2);
          request.onsuccess = () => {
            const db = request.result;
            const all = db.transaction('sync-diagnostics').objectStore('sync-diagnostics').getAll();
            all.onsuccess = () => {
              window.fixtureReports = all.result.filter(item=>item.workId==='$id'&&item.finalStatus!=='running');
              db.close();
            };
          };
        })()""")
        var json = "null"
        waitFor("收到已保存的 JSON 診斷") {
            json = evaluate(scenario, "window.fixtureReports")
            json.startsWith("[")
        }
        val entries = JSONArray(json)
        assertTrue(entries.length() > 0)
        val stats = (0 until entries.length()).map { entries.getJSONObject(it).getJSONObject("statistics") }
        stats.forEach { assertEquals(0, it.getInt("apiCalls")) }
        val confirmed = stats.filter { it.optInt("validChapters") == 6 }
        if (role == "initial") assertTrue(confirmed.any { it.getInt("added") == 6 })
        else assertTrue("需要實際更新後的診斷", confirmed.any { it.getInt("added") == 0 && it.getInt("savedChapters") == 6 })
        // 只輸出固定 CC0 驗收作品的去敏診斷。Gradle 測試完成後會卸載測試 APK。
        val encoded = Base64.encodeToString(entries.toString().toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        encoded.chunked(2600).forEachIndexed { index, block ->
            Log.i("WpMangaEvidence", "WP_CAPTURE_$role $index $block")
        }
    }

    @Test fun importVisibleCatalogAndCoverThenReopenWithoutDuplicates() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitFor("Vue 主畫面啟動") { evaluate(scenario, "!!document.querySelector('.site-bottom')") == "true" }
            evaluate(scenario, """(() => {
              const request = indexedDB.open('wp-manga-library', 2);
              request.onupgradeneeded = () => ['books','sources','pages','cache','sync-diagnostics']
                .forEach(name => request.result.createObjectStore(name));
              request.onsuccess = () => {
                const db = request.result, tx = db.transaction('books','readwrite');
                tx.objectStore('books').put({id:'$id',title:'eltos00.github.io',url:'$root/catalog.html',
                  originalUrl:'$root/catalog.html',shelf:true,favorite:false,hidden:false,state:'new',category:'',
                  order:1,created:1,updated:1,chapters:[],read:[],bookmarks:{},positions:{},reader:{}},'$id');
                tx.oncomplete = () => {db.close(); location.hash='/manga/work/$id?collect=1';};
              };
            })()""")
            fun extract(openFromBook: Boolean = true) {
                val openAt = System.currentTimeMillis()
                if (openFromBook) press(scenario, "原站目錄 ↗")
                var reader = device.wait(Until.findObject(By.desc("匯入作品")), 22_000)
                if (reader == null) {
                    device.findObject(By.desc("展開工具列"))?.click()
                    reader = device.wait(Until.findObject(By.desc("匯入作品")), 1_500)
                }
                if (reader == null) {
                    // Activity 回到 Vue 後，封面與診斷仍可能正寫入，等待後重新點選一次。
                    press(scenario, "原站目錄 ↗")
                    reader = device.wait(Until.findObject(By.desc("匯入作品")), 28_000)
                }
                assertTrue("原生工具列可操作（從作品頁開啟：$openFromBook）", reader != null)
                val heading = device.wait(Until.findObject(By.text("擷取驗收作品")), 20_000)
                assertTrue("已實際載入授權 HTTPS 目錄", heading != null)
                waitFor("原站作品已完成載入") {
                    val saved = MangaPosition.read(instrumentation.targetContext, id).optJSONObject("latest")
                    saved?.optString("url") == "$root/catalog.html" && (!openFromBook || saved.optLong("at") >= openAt)
                }
                reader!!.click()
                waitFor("擷取結果顯示六個建議章節及待確認連結") {
                    evaluate(scenario, "document.body.textContent.includes('7 個候選') && document.body.textContent.includes('已選 6')") == "true"
                }
            }
            extract(openFromBook = false)
            evaluate(scenario, """(() => {
              function set(label, value, event){
                const field=[...document.querySelectorAll('label')].find(node=>node.textContent.trim().startsWith(label)).querySelector('input,select');
                field.value=value;field.dispatchEvent(new Event(event,{bubbles:true}));
              }
              set('編號方式','sequence','change');setTimeout(()=>{set('自訂起始章節','800','input');set('預計總章節數','100','input');},0);
            })()""")
            waitFor("已設定實際章節總數之外的預計章數") {
                evaluate(scenario, "document.querySelector('input[aria-label=\"自訂章名 第1話\"]')?.placeholder==='第800話'") == "true"
            }
            press(scenario, "確認匯入 6 章")
            waitFor("可用封面及新章節已呈現") {
                evaluate(scenario, """document.querySelector('h1')?.textContent==='擷取驗收作品'
                  && document.querySelector('.cover img')?.naturalWidth>0
                  && [...document.querySelectorAll('a')].some(link=>link.textContent.trim()==='第800話 ↗')""") == "true"
            }
            record(scenario, "initial")
            extract()
            press(scenario, "確認匯入 6 章")
            waitFor("再次擷取不重複匯入") {
                evaluate(scenario, "document.body.textContent.includes('已新增 0 章')") == "true"
            }
            record(scenario, "repeat")
            press(scenario, "原站目錄 ↗")
            val setCover = device.wait(Until.findObject(By.desc("設定封面")), 35_000)
            assertTrue("原生工具列可手動指定封面", setCover != null)
            val image = device.wait(Until.findObject(By.desc("驗收作品封面")), 15_000)
                ?: device.findObject(By.text("驗收作品封面"))
            assertTrue("原站封面已顯示在 Android WebView", image != null)
            setCover!!.click()
            image!!.longClick()
            val confirm = device.wait(Until.findObject(By.text("設為封面")), 10_000)
            assertTrue("長按載入的圖片會詢問使用權限", confirm != null)
            confirm!!.click()
            waitFor("手動封面經過載入驗證並保存") {
                evaluate(scenario, "document.body.textContent.includes('已更新作品封面。')") == "true"
            }
            evaluate(scenario, """(() => {
              const request = indexedDB.open('wp-manga-library', 2);
              request.onsuccess = () => {
                const db = request.result;
                const book = db.transaction('books').objectStore('books').get('$id');
                book.onsuccess = () => { window.fixtureCoverLocked = book.result?.webCover?.manual; db.close(); };
              };
            })()""")
            waitFor("手動選擇的網頁封面已鎖定") {
                evaluate(scenario, "window.fixtureCoverLocked") == "true"
            }
            press(scenario, "第800話 ↗")
            val reader = device.wait(Until.findObject(By.desc("返回漫畫書架")), 35_000)
            assertTrue(reader != null)
            assertTrue(device.wait(Until.hasObject(By.text("擷取驗收作品 第1話")), 20_000))
            device.swipe(device.displayWidth / 2, device.displayHeight * 3 / 4,
                device.displayWidth / 2, device.displayHeight / 4, 25)
            waitFor("原生閱讀位置已保存") {
                val last = MangaPosition.read(instrumentation.targetContext, id).optJSONObject("latestChapter")
                last?.optString("url") == "$root/chapter.html?chapter=1" && last.optInt("scrollY") > 0
            }
            reader!!.click()
            assertTrue(device.wait(Until.gone(By.desc("返回漫畫書架")), 12_000))
        }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitFor("Vue 已重新啟動") { evaluate(scenario, "!!document.querySelector('.site-bottom')") == "true" }
            waitFor("可重新進入漫畫書架") {
                evaluate(scenario, """(() => {
                  const tab = document.querySelector('.site-bottom a[href="#/manga"]');
                  if (!tab) return false;
                  tab.click(); return true;
                })()""") == "true"
            }
            press(scenario, "擷取驗收作品")
            waitFor("重開後作品、封面及目錄仍可顯示") {
                evaluate(scenario, """document.querySelector('.cover img')?.naturalWidth>0
                  && [...document.querySelectorAll('a')].some(link=>link.textContent.trim()==='第800話 ↗')""") == "true"
            }
            try {
                press(scenario, "繼續閱讀")
            } catch (error: AssertionError) {
                val diagnostic = evaluate(scenario, """JSON.stringify({route:location.hash,labels:[...document.querySelectorAll('main button')].map(x=>x.textContent.trim()).slice(0,12)})""")
                throw AssertionError("找不到繼續閱讀，作品頁診斷 $diagnostic", error)
            }
            val reader = device.wait(Until.findObject(By.desc("返回漫畫書架")), 35_000)
            assertTrue(reader != null)
            waitFor("上次章節及捲動位置已恢復") {
                val last = MangaPosition.read(instrumentation.targetContext, id).optJSONObject("latestChapter")
                last?.optString("url") == "$root/chapter.html?chapter=1" && last.optString("restore") == "scroll-restored"
            }
            reader!!.click()
            assertTrue(device.wait(Until.gone(By.desc("返回漫畫書架")), 12_000))
        }
    }
}
