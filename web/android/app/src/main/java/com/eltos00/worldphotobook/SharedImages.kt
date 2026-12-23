package com.eltos00.worldphotobook

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import java.io.File
import java.util.UUID

// URI 只存在目前 Activity 的記憶體。只接受其他應用程式明確授予讀取權的內容。
internal class SharedImages private constructor(val uris: List<Uri>) {
    val id=UUID.randomUUID().toString()

    companion object {
        @Suppress("DEPRECATION")
        fun receive(context:Context, intent:Intent):SharedImages {
            val multiple=intent.action==Intent.ACTION_SEND_MULTIPLE
            require(multiple || intent.action==Intent.ACTION_SEND)
            require(intent.type?.startsWith("image/")==true)
            val read=Intent.FLAG_GRANT_READ_URI_PERMISSION
            require(intent.flags and read != 0)
            val items=if (multiple) intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
                else listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            val clip=intent.clipData
            require(items.size<=500 && (clip?.itemCount ?: 0)<=500)
            val images=items.ifEmpty { (0 until (clip?.itemCount ?: 0)).mapNotNull { clip?.getItemAt(it)?.uri } }.distinct()
            require(images.size in 1..500)
            for (uri in images) {
                require(uri.scheme=="content" && !uri.authority.isNullOrBlank() && uri.userInfo==null)
                require(uri.authority!=context.packageName+".fileprovider")
                require(context.checkUriPermission(uri,Process.myPid(),Process.myUid(),read)==PackageManager.PERMISSION_GRANTED)
            }
            return SharedImages(images)
        }
    }

    fun names(context: Context) = uris.mapIndexed { index, uri ->
        runCatching {
            context.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use {
                if(it.moveToFirst()) it.getString(0)?.take(150) else null
            }
        }.getOrNull() ?: "圖片 ${index+1}"
    }

    fun stage(context: Context):String {
        val batch=UUID.randomUUID().toString()
        val dir=ChapterFiles.create(context,batch)
        try {
            val buffer=ByteArray(65536)
            var total=0L
            uris.forEachIndexed { i,uri ->
                val file=File(dir,(i+1).toString())
                var size=0
                requireNotNull(context.contentResolver.openInputStream(uri)).use { input ->
                    file.outputStream().use { output ->
                        while(true){
                            val n=input.read(buffer)
                            if(n<0) break
                            size+=n
                            total+=n
                            require(size<=16*1024*1024 && total<=192L*1024*1024)
                            output.write(buffer,0,n)
                        }
                    }
                }
                val bounds=android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds=true }
                android.graphics.BitmapFactory.decodeFile(file.path,bounds)
                require(bounds.outMimeType in listOf("image/webp","image/jpeg","image/png"))
                require(bounds.outWidth>0 && bounds.outHeight>0 && bounds.outWidth.toLong()*bounds.outHeight<=24000000)
            }
            return batch
        } catch(e:Exception) {
            dir.deleteRecursively()
            throw e
        }
    }
}
