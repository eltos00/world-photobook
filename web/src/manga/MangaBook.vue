<template>
  <div class="page">
    <div class="row">
      <router-link to="/manga" class="gold">← 漫畫書架</router-link>
      <span class="spacer" />
      <button class="icon-btn" aria-label="作品同步紀錄" :title="androidNative?'擷取及同步紀錄':'作品同步紀錄'" @click="historyOpen=true"><Icon name="history" /></button>
      <button v-if="androidNative&&originalLink" class="icon-btn" aria-label="開啟原站擷取章節" title="開啟原站擷取章節" @click="openNative(originalLink)"><Icon name="refresh" /></button>
      <button v-if="canSync&&!androidNative" class="icon-btn" aria-label="全部同步" title="全部同步" :disabled="checking" @click="check()"><Icon name="refresh" /></button>
    </div>
    <p v-if="notice" class="muted" role="status">{{ notice }}</p>
    <section v-if="book">
      <AutoChapters v-if="automatic" :book="book" :chapter="automatic===true?undefined:automatic" @close="automatic=false"/>
      <ChapterPages v-if="cacheChapter" :key="cacheChapter.id" :book="book" :chapter="cacheChapter"
        @auto="automatic=cacheChapter;cacheChapter=undefined" @close="cacheChapter=undefined;refreshNativeReading(id)" @saved="message=>{notice=message;cacheChapter=undefined;refreshNativeReading(id)}"/>
      <header class="profile">
        <div class="cover"><img v-if="cover||book.coverUrl&&!coverFailed" :src="cover||book.coverUrl" :alt="book.title+' 封面'" referrerpolicy="no-referrer" @error="coverFailed=true"><Icon v-else name="book" :size="42" /></div>
        <div>
          <h1 class="page-title">{{ book.title }}</h1>
          <p v-if="!androidNative&&book.sourceTitle&&book.sourceTitle!==book.title" class="muted">{{ book.sourceTitle }}</p>
          <p v-if="!androidNative&&book.originalTitle&&book.originalTitle!==book.title" class="muted">{{ book.originalTitle }}</p>
          <p v-if="book.author">{{ book.author }}</p>
          <p v-if="book.genres?.length" class="muted">{{ book.genres.join('、') }}</p>
          <p v-if="book.publication" class="muted">{{ book.publication }}</p>
          <p v-if="source" class="muted">來源 {{ source.name }}</p>
          <p v-if="!androidNative&&latest">最新章節 {{ latest.title }} · 已讀 {{ book.read.length }} 章</p>
          <p v-else-if="!androidNative&&book.latestTitle">最新章節 {{ book.latestTitle }}</p>
          <p v-if="book.sourceUpdated" class="muted">來源更新 {{ book.sourceUpdated }}</p>
          <p v-if="!androidNative&&book.progress">上次閱讀 {{ current?.title }}<template v-if="book.progress.page>=0"> · 第 {{ book.progress.page+1 }} 頁<template v-if="book.progress.total">／{{ book.progress.total }} 頁 · {{ book.progress.percent }}%</template><template v-else> · 總頁數未知</template></template><template v-else> · 原站頁數未知</template></p>
          <div class="row">
            <button v-if="nativeLatest||current||book.chapters.length" class="btn primary" @click="continueReading">{{ nativeLatest||book.progress ? '繼續閱讀' : '開始閱讀' }}</button>
            <button v-if="!androidNative&&(originalLink||book.progress?.externalUrl)" class="btn" @click="openProgressEditor">記錄原站閱讀進度</button>
            <button v-if="originalLink&&!androidNative" class="btn" @click="shortcutOpen=true;shortcutNotice=''">返回捷徑</button>
            <button v-if="androidNative && originalLink" class="btn" @click="openNative(originalLink)">原站目錄</button>
            <a v-else-if="originalLink" :href="originalLink" class="btn" target="_blank" rel="noopener noreferrer">開啟原站 ↗</a>
            <button v-if="!androidNative" class="btn" @click="toggleShelf">{{ book.shelf?'移出書架':'加入書架' }}</button>
          </div>
        </div>
      </header>
      <p v-if="!androidNative&&book.description" class="description">{{ book.description }}</p>
      <div v-if="!androidNative&&book.metadataSources?.length" class="row metadata-sources">
        <small>作品資料來源</small><a v-for="url in book.metadataSources" :key="url" :href="sourceUrl(url)||undefined" class="gold" target="_blank" rel="noopener noreferrer">{{ hostOf(url) }} ↗</a>
      </div>
      <a v-if="book.metadataSources?.some(url=>hostOf(url)==='zh.wikipedia.org')" class="muted" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer"><small>維基百科摘要授權 CC BY-SA 4.0 ↗</small></a>
      <p v-if="book.coverCredit&&!cover&&!coverFailed" class="muted"><small>{{ book.coverCredit }} · <a :href="book.coverLicense" target="_blank" rel="noopener noreferrer">封面授權 ↗</a></small></p>
      <p v-if="!androidNative&&book.syncNote&&!cover" class="muted">{{ book.syncNote }}</p>
      <p v-if="coverFailed&&!cover" class="muted">來源封面無法載入，可自訂封面。</p>
      <details v-if="androidNative" class="catalog">
        <summary class="gold">更多</summary>
        <div class="row tools">
          <button class="btn small" @click="toggleShelf">{{ book.shelf?'移出書架':'加入書架' }}</button>
          <button class="btn small" @click="openProgressEditor">手動記錄閱讀進度</button>
          <button class="btn small" @click="openExternalEditor">手動加入章節</button>
          <button class="btn small" @click="batchOpen=true;batchText='';batchStatus=''">批次貼上章節</button>
          <button class="btn small" @click="optionsOpen=true">閱讀設定</button>
          <button class="btn small" @click="addOpen=true">匯入本機章節</button>
          <label class="btn small picker">自訂封面<input type="file" :accept="acceptedPhotoFiles" aria-label="自訂漫畫封面" @change="customCover"></label>
          <button v-if="book.url" class="btn small" @click="openManual">補充作品資料</button>
          <button v-if="nativeResult" class="btn small" @click="showNativeDiagnostics">Android 瀏覽診斷</button>
        </div>
      </details>
      <div v-else class="row tools">
        <button v-if="canSync" class="btn small" :disabled="checking" @click="check(undefined,'metadata')">同步作品資訊</button>
        <button v-if="canSync" class="btn small" :disabled="checking" @click="check(undefined,'cover')">更新漫畫封面</button>
        <button v-if="coverChoices.length" class="btn small" @click="coverOpen=true">查看封面候選</button>
        <button class="btn small" @click="optionsOpen=true">閱讀設定</button>
        <button class="btn small" @click="addOpen=true">匯入本機章節</button>
        <label class="btn small picker">自訂封面<input type="file" :accept="acceptedPhotoFiles" aria-label="自訂漫畫封面" @change="customCover"></label>
        <button v-if="book.url" class="btn small" @click="openManual">補充作品資料</button>
        <small v-if="book.checked" class="muted">檢查時間 {{ new Date(book.checked).toLocaleString() }}</small>
      </div>
      <details v-if="nativeHistory.length" class="catalog">
        <summary class="gold">本機閱讀紀錄（{{ nativeHistory.length }}）</summary>
        <p class="muted">本機保存的原站瀏覽位置，不受來源章節目錄同步成敗影響。最近位置 {{ nativeLatest?.title||'原站頁面' }} · {{ nativeLatest?.mode==='scroll'?'可嘗試恢復捲動位置':'可回到頁面網址' }}</p>
        <div v-for="entry in nativeHistory" :key="entry.url" class="row bookmark-row">
          <button class="btn small" @click="openNative(entry.url,true)">{{ entry.chapter||entry.title||'原站頁面' }}{{ entry.page?' · 第 '+entry.page+' 頁':'' }}</button>
          <small class="muted">{{ new Date(entry.at).toLocaleString() }}</small>
        </div>
      </details>
      <div v-if="nativeResult&&!androidNative" class="row">
        <button class="btn small" @click="showNativeDiagnostics">Android 瀏覽診斷</button>
      </div>
      <details v-if="externalBookmarks.length" class="catalog">
        <summary class="gold">原站書籤（{{ externalBookmarks.length }}）</summary>
        <div v-for="entry in externalBookmarks" :key="entry.chapter.id" class="row bookmark-row">
          <a :href="entry.progress.externalUrl" target="_blank" rel="noopener noreferrer" class="gold" @click="androidNative?nativeLink($event,entry.progress.externalUrl||''):resumeBookmark(entry.chapter,entry.progress)">
            {{ entry.chapter.title }}<template v-if="entry.progress.page>=0"> · 第 {{ entry.progress.page+1 }} 頁</template> ↗
          </a>
          <button class="btn small" :aria-label="'移除書籤 '+entry.chapter.title" @click="removeExternalBookmark(entry.chapter.id)">移除書籤</button>
        </div>
      </details>
      <section class="catalog" aria-labelledby="chapters-heading">
        <div class="row tools">
          <h2 id="chapters-heading" class="serif">{{ androidNative?'本機章節目錄':'來源章節目錄' }}</h2>
          <span class="spacer" />
          <button v-if="androidNative&&book.chapters.some(c=>c.url||c.remotes?.length)" class="btn small" @click="automatic=true">一鍵更新所有章節圖片</button>
          <template v-if="!androidNative">
          <button v-if="canSync" class="btn small" :disabled="checking" @click="check(undefined,'chapters')">同步章節</button>
          <button v-if="canSync&&recentChapterProbe" class="btn small" :disabled="checking" @click="check(undefined,'chapters',true)">重新檢查原站</button>
          <a v-if="originalLink" class="btn small" :href="originalLink" target="_blank" rel="noopener noreferrer" @click="nativeLink($event,originalLink)">查看原站章節 ↗</a>
          <button class="btn small" @click="openExternalEditor">手動加入章節</button>
          <button class="btn small" @click="batchOpen=true;batchText='';batchStatus=''">批次貼上章節</button>
          </template>
        </div>
        <p v-if="originalSiteReading&&!androidNative" class="origin-only" role="status"><strong class="gold">原站閱讀模式</strong>：此來源目前未提供可合法同步的章節目錄，請於原站閱讀；本機閱讀紀錄與繼續閱讀仍可使用，已收錄章節不受影響，亦可手動加入章節連結。</p>
        <div v-if="book.chapters.length" class="row tools">
          <button v-for="item in kinds" :key="item.value" class="chip" :class="{active:kind===item.value}" :aria-pressed="kind===item.value" @click="kind=item.value">{{ item.label }}</button>
          <span class="spacer" />
          <select class="select order" aria-label="章節排序" :value="order" @change="setOrder">
            <option value="asc">舊至新</option><option value="desc">新至舊</option>
          </select>
        </div>
        <div v-if="book.chapters.length" class="chapter-filters">
          <label>搜尋話數或章名<input v-model.trim="query" class="input" type="search" placeholder="例如 897"></label>
          <details class="ranges">
            <summary>話數區間</summary>
            <div class="range-inputs">
              <label>起始話數<input v-model="from" class="input" type="number" inputmode="decimal" min="0" step="any"></label>
              <label>結束話數<input v-model="to" class="input" type="number" inputmode="decimal" min="0" step="any"></label>
            </div>
          </details>
          <div class="row">
            <label><input v-model="unread" type="checkbox"> 僅顯示未讀</label>
            <button v-if="current" class="btn small" @click="locate">最近閱讀</button>
            <button class="btn small" @click="selecting=!selecting;selected=[]">{{ selecting?'取消批次':'批次標記' }}</button>
          </div>
        </div>
        <div v-if="selecting" class="row tools">
          <button class="btn small" @click="selected=filtered.map(c=>c.id)">全選篩選結果</button>
          <button class="btn small" :disabled="!selected.length" @click="mark(selected,true)">標記已讀</button>
          <button class="btn small" :disabled="!selected.length" @click="mark(selected,false)">標記未讀</button>
        </div>
        <p v-if="!book.chapters.length&&(androidNative||!originalSiteReading)" class="muted">{{ androidNative?'開啟原站目錄後，使用「擷取章節」整理連結。':'尚未取得章節。可查看原站章節或手動加入章節連結。' }}</p>
        <p v-else-if="!filtered.length" class="muted">沒有符合篩選條件的章節。</p>
        <p v-else class="muted"><small>已收錄 {{ book.chapters.length }} 章<template v-if="androidNative&&book.expectedChapterCount!=null"> · 預計 {{ book.expectedChapterCount }} 章</template> · 顯示 {{ start+1 }}–{{ start+visible.length }}／{{ filtered.length }} 章</small></p>
        <div ref="grid" class="chapter-grid">
          <article v-for="chapter in visible" :key="chapter.id" class="chapter" :class="{read:readIds.has(chapter.id),current:chapter.id===current?.id}" :data-chapter="chapter.id">
            <label v-if="selecting"><input type="checkbox" :value="chapter.id" v-model="selected"> {{ chapter.title }}</label>
            <template v-else>
              <router-link v-if="canRead(chapter)" :to="readerTo(chapter)">{{ chapter.title }}</router-link>
              <button v-else-if="androidNative && chapter.url" class="chapter-open" @click="openNative(lastPage(chapter.url),true)">{{ chapter.title }}</button>
              <a v-else-if="chapter.url" :href="chapter.url" target="_blank" rel="noopener noreferrer" @click="external(chapter)">{{ chapter.title }} ↗</a>
              <span v-else>{{ chapter.title }}</span>
              <small v-if="chapter.added&&!readIds.has(chapter.id)" class="gold">新章</small>
              <small v-if="canRead(chapter)" class="muted">{{ activeCache(chapter)?.partial?'部分 · ':activeCache(chapter)?'私人 · ':'' }}{{ activeCache(chapter)?.count||chapter.local?.length||chapter.linkCount||chapter.remotes?.length }} 頁</small>
              <button v-if="!chapter.local?.length" class="chapter-mark gold" @click="cacheChapter=chapter">{{ chapter.cloud?'管理暫存':chapter.linkCount?'圖片管理':'收錄圖片' }}</button>
              <small v-if="book.bookmarks[chapter.id]!==undefined" class="muted">書籤 {{ book.bookmarks[chapter.id]+1 }}</small>
              <small v-if="chapter.date" class="muted">{{ chapter.date.slice(0,10) }}</small>
              <button class="chapter-mark" :aria-label="chapter.title+' '+(readIds.has(chapter.id)?'標記未讀':'標記已讀')" @click="mark([chapter.id],!readIds.has(chapter.id))">{{ readIds.has(chapter.id)?'已讀':'標記已讀' }}</button>
            </template>
          </article>
        </div>
        <button v-if="!expanded&&filtered.length>18" class="btn expand" @click="expanded=true">展開全部章節 ﹀</button>
        <div v-else-if="expanded&&pageCount>1" class="row chapter-pages">
          <button class="btn small" :disabled="segment===0" @click="changePage(segment-1)">上一段</button>
          <label>章節分段
            <select :value="segment" class="select" @change="changePage(Number(($event.target as HTMLSelectElement).value))">
              <option v-for="index in pageCount" :key="index" :value="index-1">{{ (index-1)*60+1 }}–{{ Math.min(index*60,filtered.length) }}</option>
            </select>
          </label>
          <button class="btn small" :disabled="segment===pageCount-1" @click="changePage(segment+1)">下一段</button>
        </div>
      </section>
    </section>
    <MangaCaptureReview :capture="pendingCapture" :busy="captureBusy" @close="pendingCapture=undefined" @save="confirmCapture" />
    <Modal :open="addOpen" title="匯入本機章節" @close="closeImport">
      <label>章節名稱<input v-model.trim="title" class="input" maxlength="120"></label>
      <label>漫畫檔案<input type="file" multiple :accept="mangaFileAccept" :disabled="busy" @change="pick"></label>
      <label>漫畫資料夾<input type="file" webkitdirectory multiple :disabled="busy" @change="pick"></label>
      <p v-if="importStatus" role="status">{{ importStatus }}</p>
      <button class="btn primary" :disabled="!files.length||!title||busy" @click="save">匯入章節</button>
    </Modal>
    <Modal :open="manualOpen" title="補充作品資料" @close="manualOpen=false">
      <label>作品名稱<input v-model.trim="manual.title" class="input" maxlength="150"></label>
      <label>作者<input v-model.trim="manual.author" class="input" maxlength="150"></label>
      <label>分類（用逗號分隔）<input v-model.trim="manual.genres" class="input" maxlength="200"></label>
      <label>簡介<textarea v-model.trim="manual.description" class="input" maxlength="4000" rows="4" /></label>
      <button class="btn primary" :disabled="!manual.title" @click="saveManual">儲存基本資料</button>
      <label>原站作品或章節目錄網址<input v-model.trim="manual.url" class="input" type="url" maxlength="2048" placeholder="可包含 #chapter"></label>
      <label>從已儲存的作品網頁同步（HTML）<input type="file" accept=".html,.htm,text/html" :disabled="checking" @change="syncFile"></label>
      <p v-if="checking||notice" class="muted" role="status">{{ notice }}</p>
    </Modal>
    <MangaSyncHistory :open="historyOpen" :work-id="id" :busy="checking" @close="historyOpen=false" @retry="check()" />
    <Modal :open="externalOpen" title="手動加入章節" @close="externalOpen=false">
      <form class="external-form" @submit.prevent="saveExternal">
        <label>章節名稱<input v-model.trim="externalDraft.title" class="input" maxlength="150" required></label>
        <label>原站章節網址<input v-model.trim="externalDraft.url" class="input" type="url" maxlength="2048" required></label>
        <label>分類<select v-model="externalDraft.kind" class="select"><option value="serial">連載</option><option value="extra">番外</option></select></label>
        <p v-if="externalError" role="alert">{{ externalError }}</p>
        <button class="btn primary" :disabled="externalSaving">儲存章節</button>
      </form>
    </Modal>
    <Modal :open="nativeDiag" title="Android 瀏覽診斷" @close="nativeDiag=false">
      <dl class="diag-grid">
        <div><dt>導覽次數</dt><dd>{{ nativeDiagFields.navigationCount }}</dd></div>
        <div><dt>章節名稱</dt><dd>{{ nativeDiagFields.chapter }}</dd></div>
        <div><dt>章節編號</dt><dd>{{ nativeDiagFields.chapterNumber }}</dd></div>
        <div><dt>章節識別</dt><dd>{{ nativeDiagFields.identified }}</dd></div>
        <div><dt>保存結果</dt><dd>{{ nativeDiagFields.saveResult }}</dd></div>
        <div><dt>恢復結果</dt><dd>{{ nativeDiagFields.restoreResult }}</dd></div>
        <div><dt>HTTP 狀態</dt><dd>{{ nativeDiagFields.httpStatus }}</dd></div>
      </dl>
      <textarea class="input" readonly rows="9" :value="nativeDiagnostics"></textarea>
      <p v-if="nativeDiagStatus" role="status">{{ nativeDiagStatus }}</p>
      <div class="row">
        <button class="btn small" @click="copyNativeDiagnostics">複製診斷</button>
        <button class="btn small" @click="exportNativeDiagnostics">匯出 JSON</button>
        <button class="btn small" @click="shareNativeDiagnostics">系統分享</button>
      </div>
    </Modal>
    <Modal :open="shortcutOpen" title="返回世界寫真館" @close="shortcutOpen=false">
      <p>原站在獨立分頁開啟。關閉原站分頁，即可回到目前作品。</p>
      <p>也可把下方作品連結存到瀏覽器書籤，日後一鍵回到書架裡的這部作品。</p>
      <a class="gold" :href="returnUrl">回到《{{ book?.title }}》</a>
      <label>作品捷徑<input ref="shortcutField" class="input" :value="returnUrl" readonly @focus="shortcutField?.select()"></label>
      <button class="btn primary" @click="copyReturnUrl">複製作品捷徑</button>
      <p v-if="shortcutNotice" role="status">{{ shortcutNotice }}</p>
    </Modal>
    <Modal :open="progressOpen" title="記錄原站閱讀進度" @close="progressOpen=false">
      <form class="external-form" @submit.prevent="saveExternalProgress">
        <p class="muted">從原站複製正在閱讀的章節網址。儲存後可從書架回到該章，頁數由你填寫。</p>
        <label>章節網址<input v-model.trim="progressDraft.url" type="url" class="input" maxlength="2048" required></label>
        <button class="btn small" type="button" @click="pasteProgressLink">讀取剪貼簿</button>
        <label>章節名稱<input v-model.trim="progressDraft.title" class="input" maxlength="150" required></label>
        <div class="row">
          <label>目前第幾頁（選填）<input v-model="progressDraft.page" type="number" min="1" step="1" class="input"></label>
          <label>總頁數（選填）<input v-model="progressDraft.total" type="number" min="1" step="1" class="input"></label>
        </div>
        <label><input v-model="progressDraft.bookmark" type="checkbox"> 加入原站書籤</label>
        <label><input v-model="progressDraft.read" type="checkbox"> 同時標記這章為已讀</label>
        <p v-if="progressNotice" role="status">{{ progressNotice }}</p>
        <button class="btn primary" :disabled="externalSaving">儲存閱讀進度</button>
      </form>
    </Modal>
    <Modal :open="batchOpen" title="批次貼上章節" @close="batchOpen=false">
      <form class="external-form" @submit.prevent="saveBatch">
        <label>章節名稱與網址，每行一筆
          <textarea v-model.trim="batchText" class="input" rows="8" maxlength="250000" placeholder="第 1 話 https://example.org/read/1" required />
        </label>
        <label>分類<select v-model="batchKind" class="select"><option value="serial">連載</option><option value="extra">番外</option></select></label>
        <p v-if="batchStatus" role="status">{{ batchStatus }}</p>
        <button class="btn primary" :disabled="externalSaving">匯入章節連結</button>
      </form>
    </Modal>
    <Modal :open="coverOpen" title="漫畫封面候選" @close="coverOpen=false">
      <label class="btn small picker">上傳自訂封面<input type="file" :accept="acceptedPhotoFiles" aria-label="上傳自訂漫畫封面" @change="customCover"></label>
      <p v-if="coverChoiceStatus" role="status">{{ coverChoiceStatus }}</p>
      <p v-if="!coverChoices.length" class="muted">目前沒有封面候選。</p>
      <article v-for="(choice,index) in coverChoices" :key="index" class="cover-choice">
        <img v-if="choice.thumbnail" :src="choice.thumbnail" alt="授權封面候選" referrerpolicy="no-referrer" loading="lazy">
        <div>
          <strong>{{ choice.title }}</strong>
          <p class="muted">{{ choice.source }}<template v-if="choice.width&&choice.height"> · {{ choice.width }} × {{ choice.height }}</template><template v-else> · 尺寸未知</template></p>
          <p><template v-if="choice.matchesWork">作品相符 · </template>{{ choice.reason }}<template v-if="choice.duplicateCount"> · 合併 {{ choice.duplicateCount }} 筆重複來源</template></p>
          <div class="row">
            <a v-if="choice.url" :href="choice.url" target="_blank" rel="noopener noreferrer" class="gold">前往原始來源 ↗</a>
            <a v-if="choice.coverLicense" :href="choice.coverLicense" target="_blank" rel="noopener noreferrer" class="gold">授權條款 ↗</a>
            <button v-if="choice.coverUrl" class="btn small" :disabled="selectingCover" @click="applyCover(choice)">使用此封面</button>
          </div>
        </div>
      </article>
    </Modal>
    <Modal :open="optionsOpen" title="漫畫閱讀設定" @close="optionsOpen=false">
      <ReaderOptions v-model="settings" />
      <button class="btn primary" @click="saveOptions">保存閱讀設定</button>
    </Modal>
  </div>
</template>

<script setup lang="ts">
import { androidNative, nativePhotobook, saveFile, type MangaCaptureResult, type NativePosition } from '../android/platform'
import { androidMangaHistory, launchManga } from '../android/manga'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import AutoChapters from './AutoChapters.vue'
import ChapterPages from './ChapterPages.vue'
import { activeCache } from './chapter-cache'
import MangaCaptureReview from './MangaCaptureReview.vue'
import { saveWebCapture, type CaptureOptions } from './web-capture'
import MangaSyncHistory from './MangaSyncHistory.vue'
import { addExternalChapter, addExternalChapters, chooseMangaCover, recordExternalProgress, type CoverChoice } from './sync-work'
import type { SyncTask } from './sync-diagnostics'
import ReaderOptions from './ReaderOptions.vue'
import { acceptedPhotoFiles, previewDevicePhoto } from '../photo-browsing/device-albums'
import { bookSources, changes, editBook, getBook, importChapter, listSources, mangaFileAccept, readerDefaults, openExternalChapter, type Book, type Chapter, type Progress, type Source } from './library'
import { adapterHint, chapterLink, chapterNumber, chapterSourceEnabled, MangaSourceService, sourceUrl, workUrl } from './sources'
const props=defineProps<{id:string}>()
const route=useRoute(),router=useRouter(), book=shallowRef<Book>(),source=shallowRef<Source>(),sources=shallowRef<Source[]>([]),cover=ref('')
const notice=ref(''),checking=ref(false), addOpen=ref(false),optionsOpen=ref(false),busy=ref(false),title=ref(''),importStatus=ref('')
const files=shallowRef<File[]>([]),settings=ref({...readerDefaults}),selecting=ref(false),selected=ref<string[]>([])
const coverFailed=ref(false),manualOpen=ref(false),historyOpen=ref(false),externalOpen=ref(false),externalSaving=ref(false),externalError=ref('')
const coverChoices=shallowRef<CoverChoice[]>([]),coverOpen=ref(false),coverChoiceStatus=ref(''),selectingCover=ref(false)
const batchOpen=ref(false),batchText=ref(''),batchStatus=ref(''),batchKind=ref<'serial'|'extra'>('serial')
const hostOf=(url:string)=>{const safe=sourceUrl(url);return safe?new URL(safe).hostname:''}
const automatic=shallowRef<Chapter|boolean>()
const cacheChapter=shallowRef<Chapter>()
const nativeLatest=shallowRef<NativePosition>(),nativeHistory=shallowRef<NativePosition[]>([])
const nativeResult=shallowRef<Awaited<ReturnType<typeof launchManga>>>()
const nativeDiag=ref(false),nativeDiagnostics=ref(''),nativeDiagStatus=ref('')
const pendingCapture=shallowRef<MangaCaptureResult>()
const captureBusy=ref(false)
let nativeOpening=false
async function confirmCapture(options:CaptureOptions){
  if(!book.value||!pendingCapture.value||captureBusy.value)return
  captureBusy.value=true
  try {
    const stats=await saveWebCapture(book.value,pendingCapture.value,options)
    notice.value=stats.indexedDbWritten
      ?'已新增 '+stats.added+' 章 · 更新 '+stats.updated+' 章 · 已有 '+stats.existing+' 章'
      :'無法保存章節，可查看擷取紀錄。'
    if(stats.indexedDbWritten)pendingCapture.value=undefined
  } catch {notice.value='無法保存章節，可查看擷取紀錄。'}
  finally {captureBusy.value=false}
}
async function refreshNativeReading(id:string){
  if(!androidNative)return
  const current=await androidMangaHistory(id).catch(()=>undefined)
  if(current&&id===props.id){nativeLatest.value=current.latest;nativeHistory.value=current.history}
}
async function showNativeDiagnostics(){
  nativeDiagStatus.value=''
  const info=await nativePhotobook.info().catch(()=>undefined)
  const result=nativeResult.value
  const browser=result?{load:result.load,restore:result.restore,saveResult:result.saveResult,saved:result.saved,
    navigationCount:result.navigationCount,httpStatus:result.httpStatus,identified:result.identified}:undefined
  nativeDiagnostics.value=JSON.stringify({schemaVersion:1,environment:info,browser},null,2)
  nativeDiag.value=true
}
async function copyNativeDiagnostics(){
  try {await navigator.clipboard.writeText(nativeDiagnostics.value);nativeDiagStatus.value='已複製診斷'}
  catch {nativeDiagStatus.value='請長按診斷文字並複製'}
}
async function exportNativeDiagnostics(){
  try {await saveFile(new Blob([nativeDiagnostics.value],{type:'application/json'}),'manga-android-diagnostics.json');nativeDiagStatus.value='已儲存診斷'}
  catch {nativeDiagStatus.value='未儲存診斷檔案'}
}
async function shareNativeDiagnostics(){
  await nativePhotobook.shareText({text:nativeDiagnostics.value,title:'漫畫瀏覽診斷'}).catch(()=>{nativeDiagStatus.value='無法啟動系統分享'})
}
async function openNative(url:string,restore=false){
  if(!book.value||nativeOpening)return
  const id=book.value.id
  nativeOpening=true
  try {
    const current=book.value
    nativeResult.value=await launchManga(current,url,restore)
    const capture=nativeResult.value?.capture
    if(capture&&id===props.id) {
      if(capture.state==='ok'&&capture.links?.length)pendingCapture.value=capture
      const stats=await saveWebCapture(current,capture)
      if(capture.state!=='ok')notice.value='未取得目錄，請回原站作品頁或手動貼上章節。'
      else if(!capture.links?.length)notice.value=stats.coverUpdated?'已更新作品封面。':capture.mode==='auto'?'':'沒有取得可匯入的章節連結或封面。'
    }
    await refreshNativeReading(id)
    if(nativeResult.value?.shelf)await router.push('/manga')
  } catch(error) {notice.value=error instanceof Error?error.message:'無法開啟原站閱讀器'}
  finally {nativeOpening=false}
}
function nativeLink(event:MouseEvent,url:string,restore=false){
  if(!androidNative)return
  event.preventDefault()
  void openNative(url,restore)
}
const shortcutOpen=ref(false),shortcutNotice=ref(''),shortcutField=ref<HTMLInputElement>()
const returnUrl=computed(()=>{
  const url=new URL(window.location.href)
  url.search='';url.hash=router.resolve({name:'manga-book',params:{id:props.id}}).href.split('#')[1]||''
  return url.href
})
const progressOpen=ref(false),progressNotice=ref('')
const progressDraft=ref<{url:string;title:string;page:number|'';total:number|'';read:boolean;bookmark:boolean}>({url:'',title:'',page:'',total:'',read:false,bookmark:false})
const externalDraft=ref<{title:string;url:string;kind:'serial'|'extra'}>({title:'',url:'',kind:'serial'})
const originalLink=computed(()=>sourceUrl(book.value?.originalUrl||book.value?.url))
const manual=ref({title:'',author:'',genres:'',description:'',url:''})
const canSync=computed(()=>!!book.value&&(!!book.value.url||bookSources(book.value).length>0))
const externalBookmarks=computed(()=>{
  const work=book.value
  if(!work)return []
  return Object.values(work.externalBookmarks||{}).sort((a,b)=>b.at-a.at).flatMap(progress=>{
    const chapter=work.chapters.find(item=>item.id===progress.chapterId)
    return chapter&&sourceUrl(progress.externalUrl)?[{chapter,progress}]:[]
  })
})
const recentChapterProbe=computed(()=>!!book.value?.chapterProbe&&book.value.chapterProbe.url===workUrl(book.value.url||originalLink.value)&&book.value.chapterProbe.retryAfter>Date.now())
// 原站閱讀模式：來源 mode C、無公開章節 adapter（如 manhuagui），或最近章節同步未取得公開索引（chapterProbe，成功同步後清除）。
const originalSiteReading=computed(()=>{
  const work=book.value
  if(!work||!originalLink.value)return false
  if(source.value?.mode==='C')return true
  const linked=bookSources(work).flatMap(ref=>sources.value.filter(item=>item.id===ref.sourceId))
  if(linked.length&&linked.every(item=>item.mode==='C'))return true
  if(adapterHint(originalLink.value).includes('無公開章節相容模組'))return true
  if(work.chapterProbe)return true
  return !linked.length&&!work.sourceId&&!!work.checked&&!work.chapters.length
})
const diagText=(value:string|number|boolean|undefined)=>value===undefined||value===''?'—':typeof value==='boolean'?(value?'成功':'未成功'):String(value)
const nativeDiagFields=computed(()=>{
  const extra=nativeResult.value
  return {
    navigationCount:diagText(extra?.navigationCount),
    chapter:extra?.chapter||extra?.title||'—',
    chapterNumber:diagText(extra?.chapterNumber),
    identified:extra?.identified===undefined?'—':extra.identified?'已識別':'未識別',
    saveResult:diagText(extra?.saveResult),
    restoreResult:diagText(extra?.restoreResult),
    httpStatus:diagText(extra?.httpStatus),
  }
})
const current=computed(()=>book.value?.chapters.find(chapter=>chapter.id===book.value?.progress?.chapterId))
const readIds=computed(()=>new Set(book.value?.read))
const order=computed(()=>book.value?.chapterOrder||(book.value?.url?'desc':'asc'))
const kinds=[{value:'all',label:'全部'},{value:'serial',label:'連載'},{value:'extra',label:'番外'}] as const
const kind=ref<typeof kinds[number]['value']>('all')
const query=ref(''),from=ref<number|''>(''),to=ref<number|''>(''),unread=ref(false)
const expanded=ref(false),segment=ref(0),grid=ref<HTMLElement>()
const chapters=computed(()=>{
  const entries=book.value?.chapters||[]
  if(!book.value?.url)return order.value==='desc'?[...entries].reverse():entries
  return [...entries].sort((a,b)=>{
    if((a.kind==='extra')!==(b.kind==='extra')) return a.kind==='extra'?1:-1
    const aNumber=a.number??chapterNumber(a.title),bNumber=b.number??chapterNumber(b.title)
    const diff=aNumber!==undefined&&bNumber!==undefined?aNumber-bNumber:
      (a.date||'').localeCompare(b.date||'')||a.title.localeCompare(b.title,undefined,{numeric:true})
    return order.value==='desc'?-diff:diff
  })
})
const latest=computed(()=>{
  const work=book.value
  const explicit=work?.chapters.find(chapter=>chapter.title===work.latestTitle)
  if(explicit||!work?.chapters.length||work.latestTitle) return explicit
  return work.url?work.chapters.reduce((top,chapter)=>{
    if(top.kind!=='extra'&&chapter.kind==='extra') return top
    if(top.kind==='extra'&&chapter.kind!=='extra') return chapter
    const number=chapter.number??chapterNumber(chapter.title)
    return number!==undefined&&number>=(top.number??chapterNumber(top.title)??-1)?chapter:top
  }):work.chapters[work.chapters.length-1]
})
const filtered=computed(()=>chapters.value.filter(chapter=>{
  if(kind.value!=='all'&&(chapter.kind||'serial')!==kind.value)return false
  if(unread.value&&readIds.value.has(chapter.id))return false
  const number=chapter.number??chapterNumber(chapter.title)
  if(from.value!==''&&(number===undefined||number<from.value))return false
  if(to.value!==''&&(number===undefined||number>to.value))return false
  const term=query.value.normalize('NFKC')
  return !term||(/^\d+(?:\.\d+)?$/.test(term)?number===Number(term):chapter.title.normalize('NFKC').toLowerCase().includes(term.toLowerCase()))
}))
const pageCount=computed(()=>Math.ceil(filtered.value.length/60))
const start=computed(()=>expanded.value?segment.value*60:0)
const visible=computed(()=>filtered.value.slice(start.value,start.value+(expanded.value?60:18)))
watch([kind,query,from,to,unread,order],()=>{segment.value=0})
watch(pageCount,count=>{segment.value=Math.min(segment.value,Math.max(0,count-1))})
watch(()=>props.id,()=>{kind.value='all';query.value=from.value=to.value='';unread.value=false;expanded.value=false;segment.value=0;selected.value=[];selecting.value=false})
watch(()=>book.value?.coverUrl,()=>{coverFailed.value=false})
function changePage(page:number){segment.value=page;grid.value?.scrollIntoView({block:'start'})}
async function locate(){
  kind.value='all';query.value=from.value=to.value='';unread.value=false
  await nextTick()
  const index=filtered.value.findIndex(chapter=>chapter.id===current.value?.id)
  if(index<0)return
  if(index>=18||expanded.value){expanded.value=true;segment.value=Math.floor(index/60)}
  await nextTick()
  const tile=Array.from(grid.value?.children||[]).find(element=>element.getAttribute('data-chapter')===current.value?.id)
  tile?.scrollIntoView({block:'center'})
}
let revision=0
function release(){if(cover.value)URL.revokeObjectURL(cover.value);cover.value=''}
async function load(){
  const n=++revision
  try{
    const [work,available]=await Promise.all([getBook(props.id),listSources()])
    if(n!==revision)return
    if(!work){notice.value='找不到漫畫作品';return}
    if(work.cover!==book.value?.cover){release();if(work.cover)cover.value=URL.createObjectURL(work.cover)}
    book.value=work;sources.value=available;source.value=available.find(s=>s.id===work.sourceId)
    if(!optionsOpen.value) settings.value={...readerDefaults,...work.reader}
  }catch{notice.value='無法讀取漫畫'}
}
watch([changes,()=>props.id],load,{immediate:true})
watch([book,()=>route.query.collect],async([current,collect])=>{
  if(!androidNative||collect!=='1'||!(current?.originalUrl||current?.url)||current.id!==props.id)return
  await router.replace({name:'manga-book',params:{id:current.id}})
  void openNative((current.originalUrl||current.url)!)
})
watch(()=>props.id,id=>{nativeLatest.value=undefined;nativeHistory.value=[];nativeResult.value=undefined;void refreshNativeReading(id)},{immediate:true})
onBeforeUnmount(()=>{revision++;release()})
function canRead(chapter:Chapter) {return !!(activeCache(chapter)||chapter.linkPages?.length||chapter.local?.length || chapterSourceEnabled(chapter.sourceId||book.value?.sourceId,sources.value)&&chapter.remotes?.length)}
function readerTo(chapter:Chapter){return {name:'manga-reader',params:{id:props.id,chapterId:chapter.id}}}
function lastPage(url:string){
  return nativeHistory.value.find(entry=>chapterLink(entry.url)===chapterLink(url))?.url||url
}
function continueReading(){
  if(current.value&&canRead(current.value)&&(book.value?.progress?.at||0)>=(nativeLatest.value?.at||0)){void router.push(readerTo(current.value));return}
  if(androidNative&&nativeLatest.value){void openNative(nativeLatest.value.url,true);return}
  const chapter=current.value||(book.value?.url?latest.value:book.value?.chapters[0])||book.value?.chapters[0]
  if(!chapter)return
  const recorded=book.value?.progress?.externalUrl
  if(!recorded&&canRead(chapter))void router.push(readerTo(chapter))
  else {
    const url=sourceUrl(recorded||chapter.url||book.value?.url)
    if(url){if(androidNative)void openNative(url,true);else {external(chapter);window.open(url,'_blank','noopener,noreferrer')}}
  }
}
function external(chapter:Chapter){if(book.value)void openExternalChapter(book.value,chapter)}
async function toggleShelf(){if(book.value)await editBook(props.id,current=>({...current,shelf:!current.shelf}))}
function setOrder(event:Event){const chapterOrder=(event.target as HTMLSelectElement).value as 'asc'|'desc';void editBook(props.id,current=>({...current,chapterOrder}))}
async function mark(ids:string[],read:boolean){
  await editBook(props.id,current=>({...current,read:read?[...new Set([...current.read,...ids])]:current.read.filter(id=>!ids.includes(id))}))
}
function pick(event:Event){
  const input=event.target as HTMLInputElement
  files.value=[...(input.files||[])];input.value=''
  if(!title.value) title.value=`第 ${(book.value?.chapters.length||0)+1} 章`
}
function closeImport(){if(!busy.value){addOpen.value=false;files.value=[];title.value=importStatus.value=''}}
async function save(){
  if(!book.value)return
  const work=book.value
  busy.value=true
  try{
    const skipped=await importChapter(work,title.value,files.value,(count,detail)=>{importStatus.value=`${count}／${files.value.length} ${detail||''}`})
    const latest=await getBook(work.id)
    if(latest?.chapters.length===work.chapters.length){importStatus.value=skipped.join('、');return}
    notice.value=skipped.length?`已匯入章節 · 略過 ${skipped.length} 個檔案`:'已匯入章節'
    busy.value=false;closeImport()
  }catch{importStatus.value='無法儲存章節'}
  finally{busy.value=false}
}
async function customCover(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  input.value=''
  if(!file)return
  try{
    const {thumbnail}=await previewDevicePhoto(file)
    await editBook(props.id,current=>({...current,cover:thumbnail}))
    notice.value='已更新漫畫封面'
    if(coverOpen.value)coverChoiceStatus.value=notice.value
  }catch{notice.value='封面檔案無法開啟'}
}
function openManual(){
  const work=book.value
  if(!work)return
  manual.value={title:work.title,author:work.author||'',genres:work.genres?.join('、')||'',description:work.description||'',url:originalLink.value}
  manualOpen.value=true
}
async function saveManual(){
  const {genres,url,...fields}=manual.value
  const originalUrl=sourceUrl(url)
  if(url&&!originalUrl){notice.value='請輸入有效的公開原站網址';return}
  await editBook(props.id,current=>({...current,...fields,originalUrl:originalUrl||current.originalUrl,
    url:originalUrl?workUrl(originalUrl):current.url,genres:genres.split(/[,，、]/).map(part=>part.trim()).filter(Boolean)}))
  manualOpen.value=false
  notice.value='已儲存作品資料'
}
function syncFile(event:Event){
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(file)void check(file)
}
function openExternalEditor(){
  externalDraft.value={title:'',url:'',kind:'serial'};externalError.value='';externalOpen.value=true
}
async function saveExternal(){
  if(!book.value||!externalDraft.value.title||externalSaving.value)return
  externalSaving.value=true
  try {
    const draft=externalDraft.value
    await addExternalChapter(book.value,draft.title,draft.url,draft.kind)
    externalOpen.value=false;notice.value='已保存章節連結'
  } catch(error){externalError.value=error instanceof Error?error.message:'無法保存章節連結'}
  finally {externalSaving.value=false}
}
async function copyReturnUrl(){
  try {await navigator.clipboard.writeText(returnUrl.value);shortcutNotice.value='已複製作品捷徑'}
  catch {shortcutField.value?.focus();shortcutNotice.value='請複製已選取的作品捷徑。'}
}
function resumeBookmark(chapter:Chapter,progress:Progress){
  const work=book.value
  if(!work)return
  void recordExternalProgress(work,{url:progress.externalUrl||'',title:chapter.title,
    page:progress.page>=0?progress.page+1:undefined,total:progress.total??undefined,read:false})
    .catch(()=>{notice.value='無法更新原站閱讀進度'})
}
async function removeExternalBookmark(id:string){
  if(!book.value)return
  await editBook(props.id,current=>{
    const bookmarks={...current.externalBookmarks}
    delete bookmarks[id]
    return {...current,externalBookmarks:bookmarks}
  })
  notice.value='已移除原站書籤'
}
function openProgressEditor(){
  const progress=book.value?.progress
  const chapter=current.value
  const saved=chapter&&book.value?.externalPositions?.[chapter.id]
  const externalUrl=progress?.externalUrl||chapter?.url
  progressDraft.value={url:externalUrl||'',title:externalUrl?chapter?.title||'':'',
    page:saved&&saved.page>=0?saved.page+1:'',total:saved?.total??'',read:false,bookmark:false}
  progressNotice.value='';progressOpen.value=true
}
async function pasteProgressLink(){
  try {
    const value=(await navigator.clipboard.readText()).trim()
    if(!sourceUrl(value)){progressNotice.value='剪貼簿裡沒有章節網址。';return}
    progressDraft.value.url=value
    progressNotice.value=''
  } catch {progressNotice.value='可長按網址欄位，直接貼上原站網址。'}
}
async function saveExternalProgress(){
  if(!book.value||externalSaving.value)return
  externalSaving.value=true
  try {
    const {page,total,...draft}=progressDraft.value
    await recordExternalProgress(book.value,{...draft,page:page===''?undefined:page,total:total===''?undefined:total})
    progressOpen.value=false;notice.value='已保存原站閱讀進度'
  }catch(error){progressNotice.value=error instanceof Error?error.message:'無法保存原站閱讀進度'}
  finally{externalSaving.value=false}
}
async function saveBatch(){
  if(!book.value||externalSaving.value)return
  externalSaving.value=true
  try {
    const result=await addExternalChapters(book.value,batchText.value,batchKind.value)
    batchStatus.value=`已加入 ${result.added} 章 · 重複 ${result.duplicate} 筆 · 無效 ${result.invalid} 筆`
  } catch {batchStatus.value='無法儲存章節連結'}
  finally {externalSaving.value=false}
}
async function applyCover(choice:CoverChoice){
  if(!book.value||selectingCover.value)return
  selectingCover.value=true
  try {await chooseMangaCover(book.value.id,choice);coverChoiceStatus.value='已更新為選擇的封面'}
  catch {coverChoiceStatus.value='這張封面無法載入，已保留原有封面'}
  finally {selectingCover.value=false}
}
async function check(file?:File,task?:SyncTask,forceSource=false){
  if(!book.value||checking.value)return
  if(androidNative&&!file){
    historyOpen.value=false
    if(originalLink.value)void openNative(originalLink.value)
    return
  }
  checking.value=true
  try{
    const id=book.value.id
    const result=await MangaSourceService.syncWork(book.value,sources.value,stage=>{notice.value=stage},file,async saved=>{
      if(props.id!==id)return false
      await load()
      await nextTick()
      return book.value?.id===id&&book.value?.checked===saved.checked&&book.value?.chapters.length===saved.chapters.length
        &&book.value?.coverUrl===saved.coverUrl&&!!grid.value?.isConnected
    },true,task,forceSource)
    if(!task||task==='cover')coverChoices.value=result.choices
    if(task==='cover'){coverOpen.value=true;coverChoiceStatus.value=result.note||''}
    notice.value=result.note||`同步完成 · 來源提供 ${result.received} 章 · 新增 ${result.count} 章`
    if(!result.note&&file)manualOpen.value=false
  }
  catch{notice.value='無法儲存作品同步結果'}
  finally{checking.value=false}
}
async function saveOptions(){const reader={...settings.value};await editBook(props.id,current=>({...current,reader}));optionsOpen.value=false}
</script>

<style scoped>
.profile{display:grid;grid-template-columns:minmax(96px,155px) 1fr;align-items:start;gap:16px;margin:16px 0}.cover{aspect-ratio:2/3;background:var(--bg2);border-radius:12px;overflow:hidden;display:grid;place-items:center;color:var(--gold)}.cover img{width:100%;height:100%;object-fit:contain}
.profile .page-title{margin:0;overflow-wrap:anywhere}.profile p{margin:6px 0}.description{white-space:pre-wrap;line-height:1.55}.spacer{flex:1}.order{width:auto}.tools{margin:12px 0}.tools h2{margin:0}.picker{position:relative}.picker input{position:absolute;inset:0;opacity:0;width:100%}

.bookmark-row{justify-content:space-between;padding:8px 0}.cover-choice{display:flex;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}.cover-choice img{width:75px;height:110px;object-fit:contain}.cover-choice p{margin:4px 0}.metadata-sources{font-size:.85rem;margin:10px 0}.external-form{display:grid;gap:10px}.catalog{border-top:1px solid var(--line);margin-top:20px;padding-top:8px}
.chapter-filters{display:grid;gap:10px}.ranges summary{cursor:pointer;color:var(--gold)}.range-inputs{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}
.chapter-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;scroll-margin-top:12px}
.chapter{min-width:0;min-height:64px;display:grid;align-content:center;text-align:center;overflow-wrap:anywhere;padding:3px;background:var(--bg2);border:1px solid var(--line);border-radius:9px}
.chapter.current,.chip.active{border-color:var(--gold);color:var(--gold)}.chapter.read:not(.current){color:var(--muted)}.chapter-open{background:none;border:none;font:inherit;cursor:pointer;width:100%}.chapter a,.chapter-open{display:grid;place-content:center;min-height:38px;color:inherit;padding:4px}.chapter label{padding:8px 0}.chapter small,.chapter-mark{font-size:11px}
.chapter-mark{border:0;background:none;color:var(--muted);padding:3px;cursor:pointer}
.origin-only{border:1px solid #d4af37;border-radius:9px;padding:10px 12px;line-height:1.55;background:var(--bg2)}
.diag-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 14px;margin:0 0 12px}
.diag-grid dt{color:#e9c46a;font-size:.85rem}.diag-grid dd{margin:2px 0 0;overflow-wrap:anywhere}.expand{width:100%;margin-top:12px}.chapter-pages{justify-content:space-between;margin:12px 0}
</style>
