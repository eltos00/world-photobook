# 自訂漫畫來源

漫畫來源清單從空白開始。可貼上網站、作品或章節網址。瀏覽器以該網址直接讀取可公開取得的資料，省略登入憑證，也不跟隨重新導向。站方需要提供 CORS 允許的公開回應。

- 模式 A 使用來源明確授權的符合同站來源圖片。作品須提供開放授權連結和明確展示許可，CC BY / CC BY-SA 作品同時提供作者名稱。
- 模式 B 可讀取作品和章節資料，使用章節原站連結。可辨識帶有 ComicSeries、ComicStory、BookSeries 或 Book 結構化資料的 HTML，以及公開 JSON 書目。
- 模式 C 保存網址並提供原站連結，即「原站閱讀模式」：此來源未提供可合法同步的章節目錄，請於原站閱讀；本機閱讀紀錄與繼續閱讀仍可使用。

站方可以提供下列結構的 JSON 檔。圖片陣列使用原始頁序，章節陣列以舊至新提供。所有網址均可使用相同網域下的相對路徑。範例網址是保留給文件用途的示意網域。

```json
{
  "format": "wp-manga-v1",
  "works": [{
    "id": "book-1",
    "title": "測試漫畫",
    "author": "作者",
    "description": "作品簡介",
    "genres": ["冒險"],
    "status": "連載",
    "url": "https://example.org/comics/1",
    "cover": "/covers/1.webp",
    "displayAllowed": true,
    "license": "https://creativecommons.org/licenses/by/4.0/",
    "chapters": [{
      "id": "chapter-1",
      "title": "第一章",
      "date": "2026-12-12",
      "url": "/comics/1/read/1",
      "pages": ["/pages/1/01.webp", "/pages/1/02.webp"]
    }]
  }]
}
```

本機漫畫資料存於獨立的 IndexedDB。漫畫快取只包含明確授權的網路圖片；使用者匯入的漫畫是書架內容，刪除漫畫作品才會移除相應的本機頁面資料。

## Android 原生公開目錄傳輸（9.0.1，versionCode 90001）

Android 版另有原生公開目錄傳輸，用於讀取來源的公開章節目錄：僅公開 HTTPS、不傳送 Cookie 或登入憑證、不偽造 Referer（不送 Referer）、User-Agent 誠實標示本應用程式、不跟隨重新導向、原站回應 401／403／429 時不重試、回應上限 1.25 MB。不得以此繞過登入、付費牆或 DRM。

原生讀取成功不等於內容使用權：取得的僅是公開目錄資料，章節圖片仍須符合模式 A 的明確授權。同步失敗或來源沒有可合法整合的公開目錄（例如無公開章節相容模組的站台）時，該作品標記為原站閱讀模式；本機閱讀紀錄與繼續閱讀不受同步失敗影響。作品頁的「Android 瀏覽診斷」會顯示最近一次原站瀏覽的導覽次數、章節名稱與編號、識別結果、保存與恢復結果及 HTTP 狀態，欄位說明見 `docs/ANDROID.md`。
