package com.eltos00.worldphotobook

import android.graphics.Bitmap
import android.graphics.Color
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.widget.FrameLayout
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ChapterCollectorTest {
    @Test fun automaticallyReadTwoDisplayedPages() {
        val latch=CountDownLatch(1)
        val url="https://reader.example/volume.html"
        val html="""<!doctype html><meta name="viewport" content="width=device-width">
            <title>測試 第01卷</title><div id="num">1/2P</div>
            <img id="pic" style="width:99%" src="one.png?v=1">
            <a href="#p=2">下一頁</a>
            <script>onhashchange=()=>{if(location.hash==='#p=2'){
              document.querySelector('#num').textContent='2/2P'
              setTimeout(()=>document.querySelector('#pic').src='two.png?v=2',150)
            }}</script>"""
        fun page(color:Int):ByteArray {
            val bitmap=Bitmap.createBitmap(420,560,Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(color)
            val output=ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG,100,output)
            bitmap.recycle()
            return output.toByteArray()
        }
        val first=page(Color.RED)
        val second=page(Color.BLUE)
        var result=JSONObject()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                val view=WebView(activity)
                view.settings.javaScriptEnabled=true
                activity.addContentView(view,FrameLayout.LayoutParams(-1,-1))
                val collector=ChapterCollector(view,url,{}, { result=it;latch.countDown() })
                view.webViewClient=object: WebViewClient(){
                    override fun shouldInterceptRequest(web:WebView,request:WebResourceRequest):WebResourceResponse {
                        val path=request.url.path
                        if(path=="/volume.html")return WebResourceResponse("text/html","utf-8",html.byteInputStream())
                        return WebResourceResponse("image/png",null,(if(path=="/one.png") first else second).inputStream())
                    }
                    override fun onPageFinished(web:WebView,address:String) { collector.start() }
                }
                view.loadUrl(url)
            }
            assertTrue("等候頁面收錄",latch.await(40,TimeUnit.SECONDS))
            assertEquals(result.toString(),"complete",result.optString("state"))
            assertEquals(2,result.getInt("total"))
            val diagnostic=result.getJSONObject("diagnostic")
            assertEquals(2,diagnostic.getInt("files"))
            assertEquals(1,diagnostic.getJSONObject("first").getInt("page"))
            assertEquals(2,diagnostic.getJSONObject("last").getInt("page"))
            assertTrue(diagnostic.getJSONObject("last").getBoolean("visible"))
            assertFalse(diagnostic.toString().contains("one.png"))
            assertFalse(diagnostic.toString().contains("two.png"))
            scenario.onActivity {
                val directory=ChapterFiles.directory(it,result.getString("batch"))
                assertArrayEquals(first,File(directory,"1").readBytes())
                assertArrayEquals(second,File(directory,"2").readBytes())
                directory.deleteRecursively()
            }
        }
    }
}
