# 世界寫真館 Android

預覽版需要 Android 9（API 28）或以上。APK 內包含 Vue 介面、基本人物資料和同站模型資源。雲端功能仍經過既有登入、搜尋閘道與授權檢查。

## 建置與簽章

使用 JDK 21、Node 22 或以上、Android SDK 35。

```sh
cd web
npm ci
npm run android:sync
cd android
WP_BUILD_COMMIT="$(git rev-parse HEAD)" ./gradlew :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
```

測試包採用 `com.eltos00.worldphotobook.preview`。正式版方案採用 `com.eltos00.worldphotobook`。正式發布工作流程讀取 GitHub Actions 的 `WP_ANDROID_KEY_B64`、`WP_ANDROID_STORE_PASSWORD`、`WP_ANDROID_KEY_ALIAS` 與 `WP_ANDROID_KEY_PASSWORD`。正式安裝升級沿用相同 applicationId 與簽章。發布工作流程接受 `android-v版本號` 標籤，並核對 Gradle 版本號。

## 移轉本機資料

1. 在支援此功能的網頁版，以原先使用的瀏覽器和帳號開啟「設定」→「備份與移轉」，匯出 ZIP。
2. 在 Android 開啟「備份」，選取 ZIP，確認格式、筆數及合併規則後執行。
3. 合併完成後重新載入，登入相同帳號即可讀取依帳號分類的人物資料。現有記錄保留優先。

備份涵蓋指定的本機 IndexedDB 物件庫、圖片檔及介面偏好。密碼、登入狀態、API 金鑰及可重建的快取各自管理。Android 原站瀏覽器的捲動紀錄儲存在裝置的應用程式專屬資料夾。

## 原站漫畫

原站 Activity 使用獨立程序與 WebView 資料區。允許公開 HTTPS 來源，依站方的登入及存取政策顯示網頁。原生工具列可拖曳、收合、切換側邊、調整順序與大小。WebView 在導覽完成時記錄可取得的網址及頂層捲動位置。漫畫頁碼維持未知，除非透過站內合法閱讀器或手動進度得知。瀏覽歷史與同步目錄分開呈現。
