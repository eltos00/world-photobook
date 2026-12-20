package com.eltos00.worldphotobook

import android.app.Application
import android.webkit.WebView

class PhotobookApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        if (getProcessName().endsWith(":reader")) WebView.setDataDirectorySuffix("manga-reader")
        if (getProcessName().endsWith(":photos")) WebView.setDataDirectorySuffix("photo-sites")
    }
}
