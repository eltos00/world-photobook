# 世界寫真館 Android

預覽版需要 Android 9（API 28）或以上。APK 內包含 Vue 介面、基本人物資料和同站模型資源。雲端功能仍經過既有登入、搜尋閘道與授權檢查。

目前版本為 9.0.1（versionCode 90001）。正式安裝升級沿用相同 applicationId 與正式簽章，可覆蓋安裝既有版本，本機資料不需重新移轉。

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

原站 Activity 使用獨立程序與 WebView 資料區。允許公開 HTTPS 來源，依站方的登入及存取政策顯示網頁。原生工具列可拖曳、收合、切換側邊、調整順序與大小。WebView 在導覽完成時記錄可取得的網址及頂層捲動位置。漫畫頁碼維持未知，除非透過站內合法閱讀器或手動進度得知。本機閱讀紀錄（原站瀏覽位置）與來源章節目錄分開呈現；目錄同步失敗或來源不支援目錄時標記為「原站閱讀模式」，本機閱讀紀錄與繼續閱讀不受影響。

## 原生公開目錄傳輸

Android 版同步來源章節目錄時，可由原生層讀取公開目錄資料，限制如下：

- 僅讀取公開 HTTPS 網址；不傳送 Cookie 或任何登入憑證，不偽造 Referer（不送 Referer），User-Agent 誠實標示本應用程式。
- 不跟隨重新導向；遇到重新導向即停止，請改用最終作品網址。
- 原站回應 401、403 或 429 時不重試，也不以其他方式繞過登入、付費牆或 DRM。
- 回應內容上限 1.25 MB，超出即停止讀取並視為同步失敗。

原生讀取成功僅代表取得公開目錄資料，不等於取得內容使用權；章節圖片仍僅限模式 A 的明確授權來源。無法合法整合的來源（例如沒有公開章節相容模組的站台）一律為原站閱讀模式：保存網址與本機閱讀紀錄，閱讀回到原站進行。

## Android 瀏覽診斷

作品頁的「Android 瀏覽診斷」顯示最近一次原站瀏覽的回傳結果，可複製、匯出 JSON 或以系統分享送出。欄位如下，未取得的欄位顯示「—」：

- `navigationCount`：本次原站瀏覽的導覽次數。
- `chapter`／`chapterNumber`／`title`：識別出的章節名稱、章節編號與頁面標題。
- `identified`：是否成功識別目前章節（已識別／未識別）。
- `saveResult`／`restoreResult`：本機閱讀位置的保存結果與恢復結果。
- `httpStatus`：原站回應的 HTTP 狀態碼（如有）。
- 既有欄位 `shelf`、`saved`、`load`、`restore`、`url`：是否返回書架、是否已保存位置、載入與恢復狀態、目前網址。

診斷內容可能包含原站網址與章節名稱，分享前請自行確認。
