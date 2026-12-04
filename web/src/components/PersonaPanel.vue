<template>
  <button v-if="visible && !open" class="pp-tab ui" aria-expanded="false" @pointerdown.stop @click.stop="toggle(true)">
    人物資訊
  </button>
  <Transition name="person-panel">
  <aside v-if="visible && open" class="pp" :class="{ expanded, resized: !expanded && panelHeight !== null }" :inert="!open || !visible"
    :style="panelHeight === null ? undefined : { '--pp-height': panelHeight + 'dvh' }" aria-label="人物資訊" @pointerdown.stop @pointermove.stop @pointerup.stop @wheel.stop @touchmove.stop>
    <div class="pp-resize" role="slider" aria-label="調整人物面板高度" aria-orientation="vertical" tabindex="0"
      :aria-valuemin="resizeLimits.low" :aria-valuemax="resizeLimits.high" :aria-valuenow="resizeValue"
      @pointerdown.stop="beginResize" @pointermove.stop="moveResize" @pointerup.stop="endResize"
      @pointercancel.stop="endResize" @lostpointercapture="endResize" @keydown.stop="resizeWithKeys">
      <span></span>
    </div>
    <header class="pp-head">
      <div class="pp-title">
        <h2 class="serif gold"><RouterLink v-if="profile" :to="{ name: 'person', params: { id: profile.person.id } }" class="gold">{{ heading }}</RouterLink><template v-else>{{ heading }} <small v-if="candidateName && !profile && heading === candidateName" class="muted tiny">{{ extractedName?.association === 'article' ? '來源提及' : '候選' }} · {{ extractedName?.method || '來源文字' }}</small></template></h2>
        <span class="muted tiny" role="status">圖片視覺分析 · {{ status }}</span>
      </div>
      <button class="chip" @click="editing = !editing">{{ editing ? '完成' : '編輯人物' }}</button>
      <button class="chip" aria-expanded="true" @click="toggle(false)">收合</button>
    </header>
    <nav class="pp-nav" aria-label="資訊面板">
      <button class="chip" :aria-pressed="tab === 'person'" @click="tab = 'person'">人物資料</button>
      <button class="chip fiction-tab" :aria-pressed="tab === 'fiction'" @click="tab = 'fiction'">虛構角色</button>
      <button class="chip expand" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '縮小面板' : '展開面板' }}</button>
    </nav>
    <div v-if="tab === 'fiction'" class="pp-body">
      <FictionCard :photo-key="taggedKey(photo)" :photo="photo" :album-photos="batchPhotos" :initial-language="fictionLanguage" :style-prompt="stylePrompt" />
    </div>
    <div v-else class="pp-body">
      <template v-if="!editing">
        <button v-if="!profile && candidates.length && !extractedName?.reliable && !tagRejected" class="chip" @click="editing = true">{{ candidateName ? '確認候選人物' : '選擇候選人物' }}</button>
        <div v-for="(group, i) in groups" :key="i" class="pp-grid" :class="{ four: group.length === 4 }">
          <div v-for="item in group" v-show="item.key !== 'cup' || !minor" :key="item.key">
            <span class="lab">{{ item.label }}</span>
            <template v-if="item.key === 'cup' && F('cup').src === 'none' && historicalCup">
              <span class="value">{{ listedBraSize(historicalCup.value)?.letter || historicalCup.value }}</span>
              <a class="muted pp-unit" :href="historicalCup.url" target="_blank" rel="noopener noreferrer">{{ referenceLabel(historicalCup) }} {{ historicalCup.updated }} ↗</a>
            </template>
            <template v-else>
              <span class="value">{{ item.key === 'cup' ? (listedBraSize(show('cup'))?.letter || '—') : show(item.key) }} <small v-if="F(item.key).src !== 'none'" :class="'source-' + F(item.key).src">{{ sourceLabel(item.key) }}</small></span>
              <small v-if="item.key === 'cup' && F('cup').note === '原刊尺碼'" class="muted pp-unit">{{ braStandard }}</small>
            </template>
          </div>
        </div>
        <div v-if="!minor" class="pp-grid">
          <div>
            <span class="lab">內衣尺碼</span>
            <span class="value">{{ fullBraSize?.value || '—' }}</span>
            <a v-if="fullBraSize?.url" class="muted pp-unit" :href="fullBraSize.url" target="_blank" rel="noopener noreferrer">{{ fullBraSize.label }} {{ fullBraSize.updated }} ↗</a>
            <small v-else-if="fullBraSize?.label" class="muted pp-unit">{{ fullBraSize.label }}</small>
          </div>
        </div>
        <div v-if="shownMeasurements.any || shownUnderbust" class="pp-grid">
          <div v-if="shownMeasurements.any">
            <span class="lab">胸－腰－臀（英吋）</span>
            <span class="value">{{ shownMeasurements.inches }}</span>
            <small class="muted pp-unit">{{ shownMeasurements.cm }} cm</small>
            <a v-if="shownMeasurements.historical" class="muted pp-unit" :href="shownMeasurements.historical.url" target="_blank" rel="noopener noreferrer">{{ referenceLabel(shownMeasurements.historical) }} {{ shownMeasurements.historical.updated }} ↗</a>
          </div>
          <div v-if="shownUnderbust">
            <span class="lab">下胸圍</span>
            <span class="value">{{ shownUnderbust.value }}</span>
            <a v-if="shownUnderbust.historical" class="muted pp-unit" :href="shownUnderbust.historical.url" target="_blank" rel="noopener noreferrer">{{ referenceLabel(shownUnderbust.historical) }} {{ shownUnderbust.historical.updated }} ↗</a>
          </div>
        </div>
        <details v-if="historicalMeasurements.length" class="pp-more">
          <summary>三圍／罩杯{{ historicalMeasurements.some(row=>row.disclosure==='search-snippet') ? '參考來源' : '歷史報導' }}（{{ historicalMeasurements.length }}）</summary>
          <div v-for="report in historicalMeasurements" :key="observationKey(report)" class="pp-detail">
            <span>{{ report.disclosure==='search-snippet' ? '搜尋摘要參考 · ' : '' }}{{ report.updated }} · {{ reportMeasurements(report) }}</span>
            <a :href="report.url" target="_blank" rel="noopener noreferrer">原始報導 ↗</a>
          </div>
        </details>
        <p v-if="minor" class="muted tiny">疑似未成年，身形資訊已隱藏。</p>
        <p v-if="publicState" class="muted tiny" role="status">人物文字關聯 · {{ publicState }}</p>
        <p v-if="presentedResearch.status.value" class="muted tiny" role="status">公開資料查詢 · {{ presentedResearch.status.value }}</p>
        <p v-if="presentedResearch.storage.value" class="muted tiny" role="status">資料庫 · {{ presentedResearch.storage.value }}</p>
        <div v-if="presentedResearch.running.value" class="pp-actions">
          <span class="muted tiny">{{ activeResearchFields.join('、') || '正在準備' }} · {{ completedResearch }} 欄完成 · {{ presentedResearch.calls.value }} 次 API</span>
          <button class="chip" @click="presentedResearch.pause()">停止搜尋</button>
        </div>
        <button v-if="presentedResearch.quota.value && !presentedResearch.running.value" class="chip" @click="runResearch(primaryFields,false,true)">繼續待查欄位</button>
        <details v-if="researchedAliases || researchedBackground" class="pp-more"><summary>公開別名與背景</summary>
          <div v-if="researchedAliases"><span class="lab">公開別名</span><span>{{ researchedAliases }}</span></div>
          <div v-if="researchedBackground"><span class="lab">公開人物背景</span><a :href="researchedBackground.url" target="_blank" rel="noopener noreferrer">{{ researchedBackground.fields.background || researchedBackground.fields.nationality }} ↗</a></div>
        </details>
        <details v-if="researchSubject" class="pp-more">
          <summary>逐欄位調查 · {{ completedResearch }} 欄已取得或鎖定 · {{ presentedResearch.calls.value }} 次 API</summary>
          <div v-for="field in basicResearchFields" :key="field" class="pp-detail">
            <span>{{ researchLabels[field] }} · {{ taskLabels[presentedResearch.states[field] || 'waiting'] }}<small v-if="['missing','api-error','quota'].includes(presentedResearch.states[field] || '') && displayedRecords[measurementFields.includes(field) ? 'measurements' : field]?.reason" class="muted"> · {{ displayedRecords[measurementFields.includes(field) ? 'measurements' : field]?.reason }}</small></span>
            <a class="chip" :href="personGoogleUrl(field)" target="_blank" rel="noopener noreferrer"
              @click="checkGoogleSources([field])">Google 查證 ↗</a>
            <button class="chip" :disabled="minor || presentedResearch.running.value || presentedResearch.states[field] === 'locked' || !canResearchField(field)" @click="runResearch([field],true)">補查</button>
          </div>
          <div v-if="!minor" class="pp-detail">
            <span>三圍／罩杯 · {{ measurementState }}<small v-if="displayedRecords.measurements?.reason" class="muted"> · {{ displayedRecords.measurements.reason }}</small></span>
            <a class="chip" :href="personGoogleUrl('cup')" target="_blank" rel="noopener noreferrer"
              @click="checkGoogleSources([...measurementFields])">Google 查證 ↗</a>
            <button class="chip" :disabled="presentedResearch.running.value || !canResearchField('cup') || measurementLocked"
              @click="runResearch([...measurementFields],true)">補查三圍</button>
          </div>
          <div v-for="(record, field) in displayedRecords" :key="field" class="pp-source muted tiny">
            <span v-for="check in record?.checks || []" :key="check.query + check.at"><a v-if="publicQueryUrl(check.query,check.provider)" :href="publicQueryUrl(check.query,check.provider)" target="_blank" rel="noopener noreferrer">{{ check.query }} ↗</a>
              <template v-else>{{ check.query }}</template> · {{ check.status }} · {{ check.apiCalls || 0 }} 次 API
              <small v-if="field === 'measurements' && check.status === 'ok' && check.shape?.aiCitations !== undefined">
                · {{ check.shape.aiCitations ? 'AI 摘要引用 ' + check.shape.aiCitations + ' 筆' : 'API 未回傳 AI 摘要引用' }}
              </small>
              <template v-for="hit in check.sources || []" :key="hit.url">
                <template v-if="sourceUrl(hit.url)"><br><a :href="sourceUrl(hit.url)" target="_blank" rel="noopener noreferrer">{{ hit.title || '原始報導' }} ↗</a>
                  <small v-if="hit.aiCitation"> · AI 摘要引用</small>
                  <small v-if="hit.status"> · {{ hit.status === 'ok' ? '已讀取原頁' : hit.status === 'not_needed_or_limit' ? '未讀取正文' : '原頁讀取結果（' + hit.status + '）' }}</small>
                </template>
              </template>
            </span>
            <span v-for="read in record?.articleReads || []" :key="read.url">
              <a v-if="sourceUrl(read.url)" :href="sourceUrl(read.url)" target="_blank" rel="noopener noreferrer">正文來源 ↗</a>
              · {{ read.status === 'ok' ? '已讀取' : read.status }}<template v-if="read.fields.length"> · {{ read.fields.join('、') }}</template>
            </span>
          </div>
        </details>

        <section class="pp-more">
          <b class="source-ai">AI 外觀分析</b>
          <div v-if="compactTags.length" class="pp-tags">
            <span v-for="tag in compactTags" :key="tag" class="chip">{{ tag }}</span>
          </div>
          <details v-if="captionText || visualTags.length || capMsg || stylePrompt || error || appearanceStatus" class="pp-more">
            <summary>完整 AI 描述</summary>
            <p v-if="capMsg || appearanceBusy" class="muted tiny" role="status">{{ capMsg || '正在分析可見輪廓' }}</p>
            <p v-if="captionText && !Object.keys(visualLanguage).length" class="cap-text">{{ captionText }}</p>
            <div v-for="tag in visualTags" :key="tag.label" class="pp-detail"><span>{{ tag.label }}</span><span>{{ tag.value }}</span></div>
            <details v-if="stylePrompt" class="pp-more">
              <summary>生成類似風格的提示詞</summary>
              <p class="cap-text" lang="en">{{ stylePrompt }}</p>
              <p v-if="suggestedPose" class="muted tiny">原照動作 · {{ suggestedPose }}</p>
              <label class="pp-prompt-pose tiny">動作（可選）
                <input v-model.trim="promptPose" maxlength="120" placeholder="例如 walking with one hand raised" />
              </label>
              <button class="chip" @click="copyStylePrompt">{{ promptCopied ? '已複製' : '複製提示詞' }}</button>
            </details>
            <p v-if="!minor && appearanceStatus" class="muted tiny">{{ appearanceStatus }}</p>
            <p v-if="error" class="muted tiny">{{ error }}</p>
          </details>
          <div class="pp-actions">
            <CatalogPhotoLink :raw="photo" :items="albumPhotos" :confirmed-cloud-id="profile?.person.id" />
            <button v-if="profile" class="chip gold" @click="openRelatedPhotos">瀏覽其他寫真</button>
            <a v-if="candidateName || researchSubject" class="chip" :href="personGoogleUrl()" target="_blank" rel="noopener noreferrer"
              @click="checkGoogleSources(primaryFields)">Google 查證 ↗</a>
            <button v-if="!minor && researchSubject" class="chip" :disabled="profile?.overrides.locked === '1' || research.running.value || publicState === '正在查詢公開資料'" @click="runResearch(researchFields,true)">搜尋公開資料</button>
            <button v-if="!minor && !profile && !candidateName && publicChecked && origin" class="chip"
              :disabled="publicState === '正在依來源查找人名'" @click="searchSource">重試來源姓名</button>
            <button class="chip" :disabled="busy || appearanceBusy || capBusy" @click="reanalyze">重新分析</button>
            <button v-if="!capState.model" class="chip" @click="enableVision">啟用 SmolVLM2</button>
          </div>
          <details v-if="lookupAttempts.length || shownQueries.length" class="pp-more">
            <summary>公開搜尋紀錄與診斷</summary>
            <button v-if="profile && lookupAttempts.some(item => item.articles?.success || item.articles?.reused)"
              class="chip" :disabled="profile.overrides.locked === '1' || publicState === '正在查詢公開資料'" @click="reparseHistory()">重新解析已存文章</button>
            <div v-for="attempt in lookupAttempts" :key="attempt.at" class="pp-source muted tiny">
              <b>{{ new Date(attempt.at).toLocaleString() }} · {{ attempt.mode === 'reparse' ? '快取重解析' : '外部搜尋' }} · {{ attempt.apiCalls }} 次 API</b>
              <span>API 原始 {{ attempt.rawHits ?? attempt.hits }} 筆 · 通過篩選 {{ attempt.hits }} 筆 · 額外摘要 {{ attempt.extraSnippets ?? '—' }} 段</span>
              <span v-if="attempt.articles">文章讀取 {{ attempt.articles.attempted }} 篇 · 成功 {{ attempt.articles.success }} · 失敗 {{ attempt.articles.failed }} · 既存 {{ attempt.articles.reused }}</span>
              <span>擷取 {{ attempt.fields?.length || 0 }} 欄 · 可填入 {{ attempt.filled?.length ?? '—' }} 欄 · 面板已有值 {{ populated }}</span>
              <span v-for="check in attempt.checks" :key="check.query">
                <a v-if="publicQueryUrl(check.query, check.provider)" :href="publicQueryUrl(check.query, check.provider)" target="_blank" rel="noopener noreferrer">{{ check.query }} ↗</a>
                <template v-else>{{ check.query }}</template>
                · {{ check.provider || '搜尋閘道' }} · {{ check.status === 'ok' ? check.hits + ' 筆' : check.status }}
              </span>
              <span v-for="result in attempt.articles?.outcomes || []" :key="result.url">
                <a v-if="sourceUrl(result.url)" :href="result.url" target="_blank" rel="noopener noreferrer">{{ requestHost(result.url) }} ↗</a>
                · {{ result.status === 'ok' ? (result.layers.map(layerLabel).join('、') || '已讀取，無相符欄位') : reasonLabel(result.status) }}
              </span>
              <span v-for="(n, key) in (attempt.reasons || {})" :key="key">{{ reasonLabel(key) }} · {{ n }}</span>
            </div>
            <div v-if="!lookupAttempts.length" class="pp-source muted tiny">
              <span v-for="check in shownQueries" :key="check.query">
                <a v-if="publicQueryUrl(check.query, check.provider)" :href="publicQueryUrl(check.query, check.provider)" target="_blank" rel="noopener noreferrer">{{ check.query }} ↗</a>
              </span>
            </div>
          </details>
        </section>
      </template>
      <template v-else :key="photoSession">
        <PersonTagEditor :photo="photo" :album-photos="batchPhotos" :suggested="heading === '—' ? '' : heading"
          :candidates="candidates" :profile="profile" :displayed="displayed" :minor="minor"
          @changed="tagRevision++" @research="editing = false; runResearch(researchFields,true)" @updated="applyPublicProfile" @saving="applySavedProfile" @corrected="rev++" />
      </template>
        <details class="pp-more">
          <summary>資料來源與差異</summary>
          <div class="pp-detail"><span class="lab">原始來源標題</span><span>{{ mergedPhoto.source_title || searchPerson?.sourceTitle || photo.article_title || photo.title || '未知' }}</span></div>
          <div v-if="searchPerson?.targetPersonName" class="pp-detail"><span class="lab">原始搜尋人物</span><span>{{ searchPerson.targetPersonName }} · {{ searchPerson.originalQuery || '指定人物搜尋' }}</span></div>
          <div class="pp-detail"><span class="lab">候選姓名</span><span>{{ candidates.join('、') || '無' }} · {{ candidates.length }} 位</span></div>
          <div class="pp-detail"><span class="lab">人物文字關聯</span><span>{{ profile ? '已關聯人物檔案' : tagRejected ? '已解除關聯' : extractedName?.method || '待確認' }}</span></div>
          <p class="muted tiny">{{ extractedName?.reason }} · 解析版本 {{ extractedName?.version || NAME_PARSER_VERSION }} · 姓名搜尋 {{ sourceNameCalls }} 次 API · {{ completedResearch }} 欄已處理</p>
          <div class="pp-detail"><span class="lab">公開人物資料</span><span>{{ profileStatus || persona.publicStatus }}</span></div>
          <div class="pp-detail"><span class="lab">尺寸資料</span><span>{{ minor ? '已隱藏' : persona.sizeStatus }}</span></div>
          <a v-if="origin" :href="origin" target="_blank" rel="noopener noreferrer" class="gold">原始網頁 ↗</a>
          <a v-else-if="imageSource" :href="imageSource" target="_blank" rel="noopener noreferrer" class="gold">圖片來源 ↗</a>
          <a v-if="encyclopediaLink" :href="encyclopediaLink" target="_blank" rel="noopener noreferrer" class="gold">維基百科人物條目 ↗</a>
          <a v-if="publicLinks.official" :href="publicLinks.official" target="_blank" rel="noopener noreferrer" class="gold">公開人物網站 ↗</a>
          <div v-if="imageInput" class="pp-detail"><span class="lab">模型圖片輸入</span><span>{{ imageInput.kind }}</span></div>
          <p v-if="mergedPhoto.article_title || mergedPhoto.title" class="muted tiny">{{ mergedPhoto.article_title || mergedPhoto.title }}</p>
          <p v-if="mergedPhoto.brand || mergedPhoto.site_name" class="muted tiny">{{ [mergedPhoto.brand, mergedPhoto.site_name].filter(Boolean).join(' · ') }}</p>
          <div v-for="entry in measurementVersions" :key="observationKey(entry)" class="pp-source">
            <a :href="entry.url" target="_blank" rel="noopener noreferrer" class="gold">{{ entry.updated || '日期未載' }}・{{ entry.official ? '官方' : entry.disclosure === 'event-organizer' ? '主辦方資料' : '網路參考' }} ↗</a>
            <small>{{ [entry.fields.bust,entry.fields.waist,entry.fields.hip].map(value=>value ?? '—').join('－') }} cm
              <template v-if="entry.fields.braLabel"> · 原刊 {{ entry.fields.braLabel }}</template></small>
          </div>
          <p v-if="publicLinks.aliases.length" class="muted tiny">別名 {{ publicLinks.aliases.join('、') }}</p>
          <div v-if="!minor && references.length" class="pp-source">
            <span>{{ referenceName }} · 候選人物的公開搜尋結果</span>
            <div v-for="hit in references" :key="hit.url">
              <a :href="hit.url" target="_blank" rel="noopener noreferrer" class="gold">{{ hit.title }} ↗</a>
              <div v-if="hit.fields" class="muted tiny">{{ Object.entries(hit.fields).map(([key, field]) => (sourceRows.find(row => row.key === key)?.label || key) + ' ' + field.value).join(' · ') }}</div>
              <div v-else-if="hit.description" class="muted tiny">{{ hit.description }}</div>
            </div>
          </div>
          <div v-for="item in sourceRows.filter((row) => F(row.key).src !== 'none')" :key="item.key" class="pp-detail">
            <span class="lab">{{ item.label }}</span><span class="src-val">{{ show(item.key) }}<em>{{ sourceLabel(item.key) }}</em></span>
          </div>
          <div v-for="key in (['text', 'watermark'] as const)" v-show="visualLanguage[key]" :key="key" class="pp-detail">
            <span>{{ visualLabels[key] }}</span><span>{{ visualLanguage[key] }}</span>
          </div>
          <div v-for="(entry, key) in (minor ? {} : sizeSourceFacts)" :key="key" class="pp-source">
            <span>{{ sourceRows.find(row => row.key === key)?.label }}</span>
            <div v-for="(hit, i) in entry.history" :key="hit.url">
              <a :href="hit.url" target="_blank" rel="noopener noreferrer" class="gold">
                {{ i === 0 && entry.field.src !== 'user' ? '採用' : '參考' }} · {{ hit.official ? '官方或本人網站' : hit.disclosure === 'event-organizer' ? '主辦方資料' : '網路參考' }} ·
                {{ hit.fields[key === 'age' ? 'birth' : key] ?? (key === 'cup' ? hit.fields.braLabel : '—') }} · {{ hit.updated?.slice(0, 10) || '發布日期未知' }} ↗
              </a>
              <small v-if="hit.note"> · {{ hit.note }}</small>
              <small v-for="fact in hit.facts?.filter(item=>item.key===(key==='age'?'birth':key) || (key==='cup'&&item.key==='braLabel'))"
                :key="fact.key + fact.value" class="pp-unit">
                {{ layerLabel(fact.layer) }} · {{ fact.raw || fact.value }}
                <template v-if="fact.unit"> · {{ fact.inferredUnit ? '推定' : '原始' }}單位 {{ fact.unit }}</template>
                <template v-if="fact.standard"> · {{ standardLabel(fact.standard) }}</template>
              </small>
            </div>
          </div>
        </details>
    </div>
    <Modal :open="relatedOpen" :title="heading + ' · 相關寫真'" width="820px" @close="relatedOpen = false">
      <p v-if="relatedStatus" role="status">{{ relatedStatus }}</p>
      <div class="related-grid">
        <a v-for="item in relatedPhotos" :key="item.id" :href="item.page_url || item.image_url" target="_blank" rel="noopener noreferrer">
          <img :src="item.thumb_url || item.image_url" :alt="item.title || heading" loading="lazy" referrerpolicy="no-referrer" />
        </a>
      </div>
    </Modal>
  </aside>
  </Transition>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { PersonResearchQueue, measurementFields, researchFields, researchLabels, researchSettings, taskLabels, type ResearchField, type ResearchTask, type ResearchSubject, type ResearchRow } from '../image-analysis/person-research-queue'
import { browsePersona, publicFactKeys, sizeKeys } from '../image-analysis/browse-persona'
import { sourceUrl } from '../image-analysis/sizes'
import { forgetVision, getUser, getVision, pageInfo, type Field, type Vision } from '../persona'
import { analyze } from '../vision'
import { NAME_PARSER_VERSION, evidenceText, mergePhotoEvidence, namesFromPhoto, normalizedPersonName, preservedPhotoText, readOrigin, type PhotoEvidence } from '../image-analysis/person-evidence'
import { matchingDirectoryPeople } from '../image-analysis/person-name-directory'
import { namesFromLocalLanguage } from '../image-analysis/local-person-language'
import { photoSearchContext, type PersonSearchContext } from '../image-analysis/person-search-context'
import { rememberSourcePhoto, personName, readProfile, lookupPublicProfile, taggedKey, taggedPerson, type LookupAttempt, type Observation, type Profile } from '../image-analysis/people-store'
import { ageFromBirth, fieldValue, profileFacts } from '../image-analysis/profile-fields'
import { centimetres, listedBraSize, measuredInches } from '../image-analysis/measurement-display'
import { compactAppearance, layerLabel, reasonLabel, standardLabel } from '../image-analysis/profile-presentation'
import PersonTagEditor from '../image-analysis/PersonTagEditor.vue'
import { diagnostic, requestHost } from '../image-analysis/diagnostics'
import { resolveImageInput, type ImageInput } from '../image-analysis/image-input'
import { capState, capProgress, describe, forgetCaption, getCaption, setVisionModel, setAutoCaption } from '../caption'
import { browseAppearance, forgetAppearance } from '../image-analysis/browse-appearance'
import { appearanceConflict } from '../image-analysis/appearance-consistency'
import { appearanceLabels } from '../image-analysis/modules/appearance-geometry'
import { photoCorrections } from '../image-analysis/person-corrections'
import type { AnalysisResult } from '../image-analysis/types'
import { cachedProfileReferences, findSourcePersonCandidates, publicQueryUrl } from '../image-analysis/public-profile-search'
import { captionClothing, readVisualDescription, visualLabels, type VisualKey } from '../image-analysis/visual-language'
import { sourceLanguage } from '../image-analysis/fiction/names'
import { buildStylePrompt, cleanImageDescription, originalPose } from '../image-analysis/style-prompt'
import Modal from './Modal.vue'
import { get, gwCall } from '../api'
import FictionCard from '../image-analysis/fiction/FictionCard.vue'
import CatalogPhotoLink from '../people-catalog/CatalogPhotoLink.vue'

const props = withDefaults(defineProps<{ photo: any; src: string; loaded: boolean; albumPhotos?: any[]; visible?: boolean; initiallyOpen?: boolean }>(), { visible: true })
const groups = [
  [{ key: 'birth', label: '出生日期' }, { key: 'age', label: '年齡' }],
  [{ key: 'height', label: '身高' }, { key: 'cup', label: '內衣罩杯' }],
]
const bodyRows = [{ key: 'bust', label: '上胸圍' }, { key: 'under', label: '下胸圍' }, { key: 'waist', label: '腰圍' }, { key: 'hip', label: '臀圍' }]
const visualRows = [{ key: 'pose', label: '人物姿勢' }, { key: 'quality', label: '照片畫質' }]
const sourceRows = [{ key: 'name', label: '人物姓名' }, ...groups.flat(), ...bodyRows, { key: 'clothing', label: '服裝風格' }, ...visualRows]

const open = ref(props.visible && !!props.initiallyOpen)
const photoSession = ref(0)
const tab = ref<'person' | 'fiction'>('person')
const expanded = ref(false)
const desktopPanel = () => matchMedia('(min-width: 900px) and (hover: hover)').matches
const viewport = ref(window.innerHeight)
const syncViewport = () => { viewport.value = window.innerHeight }
window.addEventListener('resize', syncViewport)
const limits = () => {
  const high = Math.max(5, Math.floor((viewport.value - (desktopPanel() ? 84 : 16)) / viewport.value * 100))
  return { low: Math.min(high, Math.ceil(180 / viewport.value * 100)), high }
}
const resizeLimits = computed(limits)
const clampHeight = (value: number) => {
  const { low, high } = limits()
  return Math.max(low, Math.min(high, value))
}
const panelHeight = ref<number | null>((() => {
  try {
    const saved = Number(localStorage.getItem('wp-persona-height'))
    return saved > 0 ? clampHeight(saved) : null
  } catch { return null }
})())
const resizeValue = computed(() => Math.round(clampHeight(expanded.value ? 72 : panelHeight.value ?? 35)))
let resizeDrag: { pointer: number; y: number; height: number; direction: number; moved: boolean } | null = null
function beginResize(event: PointerEvent) {
  if (event.button !== 0 || resizeDrag) return
  const handle = event.currentTarget as HTMLElement
  const height = handle.parentElement?.getBoundingClientRect().height
  if (!height) return
  handle.setPointerCapture(event.pointerId)
  resizeDrag = { pointer: event.pointerId, y: event.clientY, height, direction: desktopPanel() ? 1 : -1, moved: false }
}
function moveResize(event: PointerEvent) {
  if (!resizeDrag || event.pointerId !== resizeDrag.pointer) return
  const change = (event.clientY - resizeDrag.y) * resizeDrag.direction
  if (!resizeDrag.moved && Math.abs(change) < 3) return
  resizeDrag.moved = true
  expanded.value = false
  panelHeight.value = clampHeight((resizeDrag.height + change) / viewport.value * 100)
}
function saveResize() {
  if (panelHeight.value === null) return
  try { localStorage.setItem('wp-persona-height', String(panelHeight.value)) } catch { /* 儲存不可用 */ }
}
function endResize(event: PointerEvent) {
  if (resizeDrag?.pointer !== event.pointerId) return
  if (resizeDrag.moved) saveResize()
  resizeDrag = null
}
function resizeWithKeys(event: KeyboardEvent) {
  const current = resizeValue.value
  const { low, high } = resizeLimits.value
  const target = { ArrowUp: current + 5, ArrowDown: current - 5, Home: low, End: high }[event.key]
  if (target === undefined) return
  event.preventDefault()
  expanded.value = false
  panelHeight.value = clampHeight(target)
  saveResize()
}

const editing = ref(false)
const rev = ref(0)
const busy = ref(false)
const failure = ref('')
const vision = shallowRef<Vision | null>(null)
const imageInput = shallowRef<ImageInput | null>(null)
let inputJob: { signal: AbortSignal; promise: Promise<ImageInput | null> } | undefined
const visualKey = (src: string) => ({ id: 'v8.1:' + src })
const profile = shallowRef<Profile | null>(null)
function applyPublicProfile(value: Profile) {
  if (profile.value?.person.id === value.person.id) {
    profile.value = value
  }
}
function applySavedProfile(request: Promise<Profile>) {
  void request.then((value) => {
    if (profile.value?.person.id === value.person.id) profile.value = value
  }).catch(() => undefined)
}
const tagRevision = ref(0)
const publicState = ref('')
const research = new PersonResearchQueue()
const userOpenedResearch = ref(false)
const researchSubject = shallowRef<ResearchSubject | null>(null)
const researchRecords = shallowRef<Partial<Record<ResearchTask,ResearchRow['result']>>>({})
const searchPerson = computed(() => props.photo?.personSearch as PersonSearchContext | undefined)
const targetProfile = shallowRef<Profile|null>(null)
const presentedResearch = research
const displayedRecords = researchRecords
const nameRetry = ref(0)
const sourceNameCalls = ref(0)
const extractedName = shallowRef<ReturnType<typeof namesFromPhoto> | null>(null)
const seenObservations = shallowRef<Observation[]>([])
const combinedObservations = seenObservations
const encyclopediaLink = computed(() => sourceUrl(String(combinedObservations.value.find(item=>item.fields.encyclopediaUrl)?.fields.encyclopediaUrl || '')))
const researchedBackground = computed(() => combinedObservations.value.find(item=>item.fields.background || item.fields.nationality))
const researchedAliases = computed(() => combinedObservations.value.find(item=>item.fields.aliases)?.fields.aliases)
const researchedFacts = computed(() => {
  const name = researchSubject.value?.name
  const p = profile.value || targetProfile.value
  if (!name || (!combinedObservations.value.length && !p)) return {}
  return profileFacts({
    person:p?.person || { id:0,name_zh:'',name_original:name,name_en:'',aliases:[],birth_date:'',measurements:{} },
    overrides:p?.overrides || {}, observations:[...(p?.observations || []),...combinedObservations.value], expires:'',
  },true)
})
const candidateCup = computed(() => {
  const name = researchSubject.value?.name
  if (!name || !extractedName.value?.reliable) return undefined
  const observations = [...(targetProfile.value?.observations || []), ...combinedObservations.value]
    .filter(item => item.disclosure === 'official' || item.disclosure === 'event-organizer')
  return profileFacts({
    person: { id:0, name_zh:'', name_original:name, name_en:'', aliases:[], birth_date:'', measurements:{} },
    overrides:{}, observations, expires:'',
  }, true).cup
})
const shownQueries = ref<Partial<LookupAttempt['checks'][number]>[]>([])
const evidence = shallowRef<PhotoEvidence | null>(null)
const candidates = ref<string[]>([])
const explicitName = ref('')
const candidateName = computed(() => explicitName.value || (candidates.value.length === 1 ? candidates.value[0] : ''))
const referenceName = ref('')
const references = shallowRef<ReturnType<typeof cachedProfileReferences>>([])
const mergedPhoto = computed(() => {
  const remote = evidence.value
  return remote ? mergePhotoEvidence(props.photo, remote) : props.photo
})
const fictionLanguage = computed(() => sourceLanguage(
  String(evidence.value?.page_language || props.photo?.language || props.photo?.lang || ''),
  props.photo?.page_url || '', evidenceText(mergedPhoto.value).join(' ') || visualLanguage.value.text || '',
))
const tagRejected = ref(false)
const publicChecked = ref(false)
const corrections = computed(() => { void rev.value; return photoCorrections(props.photo) })
const correctedName = computed(() => (corrections.value.name || getUser(props.photo)?.data.name || '').trim())
const persona = computed(() => { void rev.value; return browsePersona(mergedPhoto.value, vision.value) })
const sharedFacts = computed(() => profile.value ? profileFacts(profile.value, true) : {})
const sizeSourceFacts = computed(() => {
  const entries = sharedFacts.value
  return !profile.value && candidateCup.value ? { ...entries, cup:candidateCup.value } : entries
})
const referenceFacts = computed(() => {
  if (profile.value || !candidateName.value || referenceName.value !== candidateName.value) return {}
  return Object.fromEntries(publicFactKeys.flatMap(key => {
    const rows = references.value.flatMap(hit => hit.fields?.[key]?.value ? [{ field: hit.fields[key], url: hit.url }] : [])
    return rows.length && new Set(rows.map(row => row.field.value)).size === 1 ? [[key, rows[0]]] : []
  }))
})
const metadataAge = computed(() => typeof evidence.value?.subject_birth === 'string' ? ageFromBirth(evidence.value.subject_birth) : null)
const minor = computed(() => {
  const birth = profile.value?.overrides.birth || profile.value?.person.birth_date
  const age = birth ? ageFromBirth(birth) : null
  const sourcedAge = Number.parseInt((sharedFacts.value.age || researchedFacts.value.age)?.field.value || '', 10)
  const manualAge = fieldValue('age', corrections.value.age)
  const localBirth = ageFromBirth(corrections.value.birth || '')
  const candidateAge = Number.parseInt(referenceFacts.value.age?.field.value || '', 10)
  return candidateAge < 18 || (manualAge !== '' && Number(manualAge) < 18) || (localBirth != null && localBirth < 18) || persona.value.minor || (age != null && age < 18) || sourcedAge < 18 || (metadataAge.value != null && metadataAge.value < 18)
})
const F = (k: string): Field => {
  const size = measurementFields.some(field=>field===k)
  const visibleFact = persona.value.fields[k]
  const current:Field = visibleFact && (!size || visibleFact.src==='user') ? visibleFact : {value:'—',src:'none'}
  if (minor.value && (size || k==='height')) return { value:'—',src:'none' }
  if (sharedFacts.value[k]?.field.src === 'user') return sharedFacts.value[k].field
  const birthAge = k === 'age' ? ageFromBirth(corrections.value.birth || '') : null
  const manual = corrections.value[k] || (birthAge == null ? '' : String(birthAge))
  if (k === 'name' && profile.value && !manual) {
    const override = profile.value.overrides.name
    return { value: override || personName(profile.value.person), src: override ? 'user' : 'page' }
  }
  if (manual) {
    const unit = k === 'age' ? ' 歲' : (k === 'under' || sizeKeys.some((key) => key === k && key !== 'cup')) ? ' cm' : ''
    return { value: manual + unit, src: 'user' }
  }
  if (current.src === 'user') return current
  if (k === 'clothing') {
    const observed = visualLanguage.value.clothing || captionClothing(captionText.value)
    if (observed && !appearanceConflict(vision.value, observed)) return { value: observed, src: 'ai' }
    if (current.src === 'ai' && /泳裝|比基尼|bikini|swimsuit|maillot/i.test(current.value)) return { value: '—', src: 'none' }
  }
  if (sharedFacts.value[k]?.field.src === 'official' || (sharedFacts.value[k] && current.src !== 'official')) return sharedFacts.value[k].field
  if (k === 'birth' && metadataAge.value != null) return { value: String(evidence.value?.subject_birth), src: 'page', note: '原始網頁結構資料' }
  if (k === 'age' && researchedFacts.value.age && current.src !== 'official') return researchedFacts.value.age.field
  if (k === 'age' && metadataAge.value != null) return { value: metadataAge.value + ' 歲', src: 'page', note: '原始網頁結構資料' }
  const schemaHeight = evidence.value?.subject_height
  if (k === 'height' && typeof schemaHeight === 'number') return { value: schemaHeight + ' cm', src: 'page', note: '原始網頁結構資料' }
  if (k === 'cup' && !profile.value && candidateCup.value) return candidateCup.value.field
  if (current.src === 'none' && researchedFacts.value[k] && (profile.value || !size)) return researchedFacts.value[k].field
  if (current.src === 'none' && !size && referenceFacts.value[k]) return referenceFacts.value[k].field
  return current
}
const heading = computed(() => profile.value ? profile.value.overrides.name || corrections.value.name || personName(profile.value.person)
  : F('name').src === 'user' ? F('name').value : tagRejected.value ? '—' : candidateName.value || '—')
const displayed = computed(() => ({ ...Object.fromEntries(sourceRows.map(({ key }) => [key, show(key) === '—' ? '' : show(key)])),
  name: heading.value === '—' ? '' : heading.value,
}))
const observationKey=(item:Observation)=>item.url+'|'+(item.updated || '')+(item.disclosure==='search-snippet' ? '|snippet' : '')
const isMeasurementReference = (item: Observation) => item.disclosure==='historical-report' || item.disclosure==='search-snippet'
const referenceLabel = (item: Pick<Observation,'disclosure'>) => item.disclosure==='search-snippet' ? '搜尋摘要參考' : '歷史報導'
const measurementVersions = computed(() => {
  if (minor.value || !profile.value) return []
  const rows = profile.value.person.measurements?.reference_observations
  const entries:Observation[]=[...(Array.isArray(rows) ? rows : []),...profile.value.observations,...combinedObservations.value]
  return [...new Map(entries.filter(item=>sourceUrl(item.url) && !isMeasurementReference(item) &&
    ['bust','waist','hip','under','cup','braLabel'].some(field=>item.fields?.[field])).map(item=>[observationKey(item),item])).values()]
    .sort((a,b)=>Number(b.official)-Number(a.official) || (b.updated || b.checkedAt).localeCompare(a.updated || a.checkedAt))
})
const historicalMeasurements = computed(() => {
  if (minor.value) return []
  const entries = [...(profile.value?.observations || targetProfile.value?.observations || []),...combinedObservations.value]
  return [...new Map(entries.filter(item=>isMeasurementReference(item) && item.updated && sourceUrl(item.url))
    .map(item=>[observationKey(item),item])).values()]
    .sort((a,b)=>Number(a.disclosure==='search-snippet')-Number(b.disclosure==='search-snippet') || b.updated!.localeCompare(a.updated!))
})
const historicalCup = computed(() => {
  for (const report of historicalMeasurements.value) {
    const sizes = (report.facts || []).filter(fact=>fact.key==='braLabel')
      .map(fact=>fieldValue('cup',fact.value)).filter(Boolean)
    const value = sizes[sizes.length - 1] || fieldValue('cup',report.fields.braLabel || report.fields.cup)
    if (value) return {value,url:report.url,updated:report.updated,disclosure:report.disclosure}
  }
})
const fullBraSize = computed(() => {
  if (minor.value) return
  const current = listedBraSize(F('cup').value)?.size
  if (current && F('cup').src==='user') return {value:current,label:'手動修正',url:'',updated:''}
  const sources = [...measurementVersions.value,...(candidateCup.value?.history || []),
    ...(researchedFacts.value.cup?.history || []).filter(item=>!isMeasurementReference(item)),...historicalMeasurements.value]
  for (const source of sources) {
    const sizes = (source.facts || []).filter(fact=>fact.key==='braLabel')
      .map(fact=>listedBraSize(fact.value)?.size).filter(Boolean)
    const value = sizes[sizes.length-1] || listedBraSize(source.fields.braLabel)?.size || listedBraSize(source.fields.cup)?.size
    if (value) return {value,label:isMeasurementReference(source) ? referenceLabel(source) : '原刊尺碼',
      url:sourceUrl(source.url),updated:source.updated}
  }
  if (current) return {value:current,label:sourceLabel('cup'),url:'',updated:''}
})
const shownUnderbust = computed(() => {
  const current = F('under')
  if (current.src!=='none') return {value:current.value,historical:undefined}
  const historical = historicalMeasurements.value.find(item=>fieldValue('under',item.fields.under))
  return historical ? {value:historical.fields.under+' cm',historical} : undefined
})
function reportMeasurements(item: Observation) {
  const labels = { bust:'胸圍', under:'下胸圍', waist:'腰圍', hip:'臀圍' }
  const lines = Object.entries(labels).flatMap(([key,label])=>item.fields[key] ? [label+' '+item.fields[key]+' cm'] : [])
  const sizes = [...new Set((item.facts || []).filter(fact=>fact.key==='braLabel').map(fact=>fact.value))]
  const cup = sizes.length ? sizes.join('、') : item.fields.braLabel || item.fields.cup
  return [...lines,...(cup ? ['原刊罩杯／尺碼 '+cup] : [])].join(' · ')
}
const shownMeasurements = computed(() => {
  const fields = ['bust','waist','hip']
  const manual = fields.some(key=>F(key).src==='user')
  const record=measurementVersions.value.find(item=>fields.some(key=>fieldValue(key,item.fields[key])))
  const historical = !manual && !record ? historicalMeasurements.value.find(item=>fields.some(key=>fieldValue(key,item.fields[key]))) : undefined
  const values=fields.map(key=>{
    if (manual) return F(key).src==='user' ? centimetres(show(key)) : null
    const value=fieldValue(key,(record || historical)?.fields[key])
    return value ? Number(value) : null
  })
  return { inches:values.map(value=>value===null?'—':measuredInches(value)).join('－'),
    cm:values.map(value=>value??'—').join('－'), any:values.some(value=>value!==null), historical }
})
const braStandard = computed(() => {
  const value = F('cup')
  if (value.src === 'user') return '手動修正'
  if (value.note !== '原刊尺碼') return '日規'
  const fact = [...(candidateCup.value?.history || []),...(researchedFacts.value.cup?.history || []),...(sharedFacts.value.cup?.history || [])]
    .find(hit=>hit.fields.braLabel===value.value)?.facts?.find(f=>f.key==='braLabel'&&f.value===value.value)
  return standardLabel(fact?.standard)
})
const lookupAttempts = computed(() => profile.value?.lookupHistory || [])
const populated = computed(() => ['age','height','under','bust','waist','hip','cup'].filter(key=>F(key).src!=='none').length)
const relatedOpen = ref(false)
const relatedPhotos = ref<any[]>([])
const relatedStatus = ref('')
async function openRelatedPhotos() {
  const id = profile.value?.person.id
  if (!id) return
  const session = photoSession.value
  relatedOpen.value = true
  relatedPhotos.value = []
  relatedStatus.value = '載入相關寫真…'
  try {
    const result = await get('/people/' + id + '/photos', { sort: 'newest' })
    if (session !== photoSession.value) return
    relatedPhotos.value = (result.items || []).filter((p: any) => sourceUrl(p.image_url || p.thumb_url) && sourceUrl(p.page_url || p.image_url))
    relatedStatus.value = relatedPhotos.value.length ? '' : '目前沒有可展示的相關照片'
  } catch { if (session === photoSession.value) relatedStatus.value = '相關照片暫時無法載入' }
}
const publicLinks = computed(() => {
  const p = profile.value
  if (!p) return { official: '', aliases: [] as string[] }
  const url = p.overrides.officialUrl || p.observations.find(item => item.fields.officialUrl)?.fields.officialUrl
  const aliases = p.overrides.aliases || p.observations.find(item => item.fields.aliases)?.fields.aliases
  return { official: typeof url === 'string' ? sourceUrl(url) : '',
    aliases: [...new Set([...p.person.aliases || [], ...String(aliases || '').split('、')])].filter(Boolean) }
})
const origin = computed(() => sourceUrl(props.photo?.page_url || props.photo?.source_url || searchPerson.value?.sourceUrl || ''))
const imageSource = computed(() => sourceUrl(props.photo?.image_url || props.src || ''))
const batchPhotos = computed(() => (props.albumPhotos || [props.photo]).filter((photo) => !pageInfo(photo).minor))
function toggle(next: boolean) {
  userOpenedResearch.value = next
  open.value = next
  if (!next) { research.stop(); expanded.value = false; editing.value = false; relatedOpen.value = false }
}
const show = (key: string) => F(key).src === 'none' ? '—' : F(key).value
const missingFacts = computed(() => publicFactKeys.some((key) => F(key).src === 'none'))
const profileStatus = computed(() => {
  if (publicState.value) return publicState.value
  if (!missingFacts.value) return ''
  if (!publicChecked.value) return '正在擷取人物姓名'
  if (references.value.length) return '找到候選人物參考，請確認人物關聯'
  if (!profile.value && !candidateName.value) return '缺少可確認的人名，部分人物資料未知'
  return '部分年齡、身高或尺寸資料未知'
})
function sourceLabel(key: string) {
  const field = F(key)
  if (field === candidateCup.value?.field) return field.note === '原刊尺碼' ? '候選原刊' : '候選資料'
  if (field.note === '原刊尺碼') return '原刊'
  switch (field.src) {
    case 'official':
    case 'page': return field === referenceFacts.value[key]?.field || (!profile.value && field === researchedFacts.value[key]?.field) ? '候選資料' : key !== 'age' && sharedFacts.value[key]?.field === field ? '網路參考' : '公開資料'
    case 'user': return '手動修正'
    case 'ai': return 'AI 粗估'
    default: return '—'
  }
}
const error = computed(() => failure.value || appearanceFailure.value || (vision.value && !vision.value.ok ? vision.value.error : '') || ((vision.value as any)?.clsError ? '服裝或場景分類暫不可用' : ''))
const status = computed(() => {
  if (busy.value || appearanceBusy.value) return '正在分析圖片'
  if (failure.value) return evidenceText(mergedPhoto.value).length ? '來源文字已讀取' : '圖片分析暫不可用'
  const v = vision.value
  if (!v) return '等待分析'
  if (!v.ok && v.quality.level === '無法判斷') return '無法分析'
  if (!v.ok || (v as any).clsError || appearanceFailure.value) return '部分圖片特徵無法取得'
  return '圖片分析完成'
})

// 共用同一個合法圖片輸入，翻頁時停止前一張的工作。
let job: AbortController | null = null
function startAnalysis(delay = 240) {
  job?.abort(); job = null; inputJob = undefined
  busy.value = false; failure.value = ''
  imageInput.value = null
  vision.value = null
  if (!open.value) return
  if (props.photo?.analysis_allowed === false) { failure.value = '這個搜尋縮圖可瀏覽。完整的圖片分析需要可使用的授權圖片。'; return }
  const ctl = new AbortController(); job = ctl
  const promise = resolveImageInput(props.photo, props.src, ctl.signal).catch(() => null)
  inputJob = { signal: ctl.signal, promise }
  const timer = window.setTimeout(async () => {
    if (ctl.signal.aborted) return
    busy.value = true
    try {
      const input = await promise
      if (ctl.signal.aborted) return
      if (!input) { failure.value = '目前沒有可供本機分析的圖片'; return }
      imageInput.value = input
      const identity = visualKey(input.identity)
      const value = getVision(identity) || await analyze(identity, input, ctl.signal)
      if (ctl.signal.aborted) return
      vision.value = value
      if (value.error && !/沒有偵測到人物/.test(value.error)) diagnostic('圖片推論', '輕量視覺分析未完成')
    } catch {
      if (!ctl.signal.aborted) failure.value = '本機視覺分析未完成'
    } finally { if (!ctl.signal.aborted) busy.value = false }
  }, delay)
  ctl.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
}


const appearance = shallowRef<AnalysisResult>()
const appearanceBusy = ref(false)
const appearanceFailure = ref('')

const appearanceRows = computed(() => Object.entries(appearanceLabels).flatMap(([key, label]) => {
  const field = appearance.value?.fields[key]
  if (['framing', 'covering'].includes(key) || field?.value == null || appearanceConflict(vision.value, captionText.value)) return []
  return [{ label, value: field.range ? `${field.range.join('–')}%` : field.value }]
}))
const appearanceStatus = computed(() => {
  const result = vision.value
  if (!result?.ok || appearanceBusy.value || appearanceFailure.value) return ''
  if (result.people > 1) return '畫面偵測到多個人物區域，無法可靠比較單人的身形比例'
  if (result.people === 0) return '畫面未偵測到可分析的人物輪廓'
  if (appearance.value && !appearanceRows.value.length) {
    return '構圖、姿勢或衣物使身形比例無法可靠判讀'
  }
  return ''
})
function clearAppearance() {
  appearance.value = undefined
}
watch(() => [imageInput.value, open.value, vision.value, minor.value, publicChecked.value] as const,
  async ([input, opened, current, restricted, checked], _, cleanup) => {
    clearAppearance()
    appearanceBusy.value = false
    appearanceFailure.value = ''
    if (!opened || restricted || !checked || !input || current?.people !== 1) return
    const ctl = new AbortController()
    cleanup(() => ctl.abort())
    appearanceBusy.value = true
    try {
      const value = await browseAppearance(input, {
        shot: current.shot, facing: current.facing, pose: current.pose, angle: current.angle,
        clothing: current.clothing?.map(({ label, p }) => ({ label, p })),
      }, ctl.signal)
      if (ctl.signal.aborted) return
      if (!value.ok) { appearanceFailure.value = '外輪廓訊號不足'; return }
      appearance.value = value
    } catch { if (!ctl.signal.aborted) appearanceFailure.value = '外輪廓暫不可用' }
    finally { if (!ctl.signal.aborted) appearanceBusy.value = false }
  })
function reanalyze() {
  if (imageInput.value) {
    forgetVision(visualKey(imageInput.value.identity))
    forgetAppearance(imageInput.value.identity)
  }
  forgetCaption(props.photo)
  stopCaption()
  caption.value = null
  clearTimeout(capTimer)
  if (capState.model) capTimer = window.setTimeout(runCaption, 0)
  startAnalysis(0)
}

// ── 既有選配圖片描述 ──
const caption = ref<{ text: string; ms: number } | null>(null)
const captionText = computed(() => cleanImageDescription(caption.value?.text || ''))
const visualLanguage = computed(() => capState.model === 'smolvlm2-500m' ? readVisualDescription(caption.value?.text || '') : {})
const stylePrompt = computed(() => buildStylePrompt(Object.keys(visualLanguage.value).length ? '' : captionText.value,
  visualLanguage.value, vision.value, canDescribeSilhouette.value))
const canDescribeSilhouette = computed(() => {
  if (minor.value || vision.value?.people === 0) return false
  const birth = profile.value?.person.birth_date
  const title = String(props.photo?.title || '')
  const photoYear = title.match(/\bin ((?:19|20)\d{2})\s*$/i)?.[1]
  // 只有照片文字明示拍攝年份時，才用年末保守判斷當時是否未成年。
  const photoAge = birth && photoYear ? ageFromBirth(birth, new Date(photoYear + '-12-31T23:59:59Z')) : null
  return photoAge == null || photoAge >= 18
})
const suggestedPose = computed(() => originalPose(visualLanguage.value, vision.value, captionText.value))
const promptPose = ref('')
const promptCopied = ref(false)
watch(() => props.photo, () => { promptPose.value = '' })
watch([stylePrompt, promptPose], () => { promptCopied.value = false })
async function copyStylePrompt() {
  try { await navigator.clipboard.writeText([stylePrompt.value, promptPose.value].filter(Boolean).join(', ')); promptCopied.value = true }
  catch { promptCopied.value = false }
}

const visualTags = computed(() => {
  const visible = Object.entries(visualLanguage.value).flatMap(([key, value]) => {
    if (key === 'text' || key === 'watermark' || (key === 'silhouette' && (!canDescribeSilhouette.value || vision.value?.people !== 1 || appearanceConflict(vision.value, value)))) return []
    if ((key === 'clothing' || key === 'fashion') && appearanceConflict(vision.value, value)) return []
    return [{ label: visualLabels[key as VisualKey], value }]
  })
  const pose = F('pose')
  if (pose.src !== 'none') visible.push({ label: '姿勢', value: pose.value })
  if (canDescribeSilhouette.value) for (const row of appearanceRows.value) visible.push({ ...row, value: String(row.value) })
  return visible
})
const compactTags = computed(() => compactAppearance(captionText.value, visualLanguage.value, vision.value?.shot))
function enableVision() { setVisionModel('smolvlm2-500m'); setAutoCaption(true) }
function searchSource() { if (open.value && props.visible) nameRetry.value++ }
async function reparseHistory() {
  const id = profile.value?.person.id
  if (!id || minor.value) return
  const session = photoSession.value
  publicState.value = '正在解析已保存的文章'
  try {
    const { profile: refreshed, attempt } = await lookupPublicProfile(id, false, true)
    if (session !== photoSession.value || !open.value) return
    applyPublicProfile(refreshed)
    publicState.value = attempt ? '已重新解析既有資料 · 0 次外部搜尋' : '沒有可重新解析的文章'
  } catch { if (session === photoSession.value) publicState.value = '公開資料暫不可用' }
}
const capBusy = ref(false)
const capMsg = ref('')
let capCtl: AbortController | null = null
let capTimer = 0
function stopCaption() { capCtl?.abort(); capCtl = null; capBusy.value = false; capMsg.value = '' }
async function runCaption() {
  if (!capState.model || capBusy.value || !inputJob) return
  const pendingInput = inputJob
  stopCaption()
  const ctl = new AbortController(); capCtl = ctl
  capBusy.value = true
  capMsg.value = capState.status === 'ready' ? '正在執行圖片理解' : '正在載入圖片理解模型'
  const tick = window.setInterval(() => { if (capState.status === 'loading') capMsg.value = `下載／載入模型 ${capProgress()}%…`; else if (capBusy.value) capMsg.value = '本機 AI 描述中…' }, 700)
  try {
    const input = await pendingInput.promise
    if (capCtl !== ctl || ctl.signal.aborted || pendingInput.signal.aborted) return
    if (!input) { capMsg.value = '目前沒有可供本機理解的圖片'; return }
    const value = await describe(props.photo, input, ctl.signal, text => {
      if (capCtl === ctl && !ctl.signal.aborted) caption.value = { text, ms: 0 }
    })
    if (capCtl === ctl) { caption.value = value; capMsg.value = '' }
  } catch (error) {
    if (capCtl === ctl && !ctl.signal.aborted) {
      diagnostic('圖片推論', capState.status === 'error' ? '模型未就緒' : '描述未完成')
      capMsg.value = error instanceof Error ? error.message : '圖片描述未完成'
    }
  }
  finally { clearInterval(tick); if (capCtl === ctl) { capBusy.value = false; capCtl = null } }
}

watch(() => props.photo, () => { photoSession.value++; toggle(false); shownQueries.value = [] }, { flush: 'sync' })
watch(() => props.visible, (visible) => { if (!visible) toggle(false) }, { flush: 'sync' })
watch(() => [props.photo, props.src, open.value] as const, () => startAnalysis(), { immediate: true })
watch(() => [props.photo, props.src, open.value, capState.model, capState.auto] as const, () => {
  stopCaption(); clearTimeout(capTimer)
  caption.value = capState.model ? getCaption(props.photo) : null
  // 自動描述：面板展開、照片停留 1.5 秒後才開始（快速翻頁不會排隊）
  if (capState.model && capState.auto && !caption.value && open.value) capTimer = window.setTimeout(runCaption, 1500)
}, { immediate: true })
onBeforeUnmount(() => { window.removeEventListener('resize', syncViewport); job?.abort(); stopCaption(); clearTimeout(capTimer); clearAppearance() })

const originCache = new Map<string, PhotoEvidence>()
const basicResearchFields = researchFields.filter(field=>!measurementFields.includes(field))
const measurementStates = computed(() => measurementFields.map(field=>presentedResearch.states[field]))
const measurementLocked = computed(() => profile.value?.overrides.locked==='1' || targetProfile.value?.overrides.locked==='1' ||
  measurementStates.value.every(state=>state==='locked'))
const busyStates = ['searching','reading','parsing'] as const
const activeResearchFields = computed(() => [
  ...basicResearchFields.filter(field=>busyStates.some(state=>state===presentedResearch.states[field])).map(field=>researchLabels[field]),
  ...(busyStates.some(state=>measurementStates.value.includes(state)) ? ['三圍／罩杯'] : []),
])
const measurementState = computed(() => {
  const state = busyStates.find(state=>measurementStates.value.includes(state))
  if (state) return taskLabels[state]
  if (measurementLocked.value) return taskLabels.locked
  if (!fullBraSize.value && (F('cup').src!=='none' || historicalCup.value) &&
      presentedResearch.states.braLabel==='missing') return '已找到罩杯，完整尺碼待查'
  if (historicalMeasurements.value.some(item=>item.disclosure==='search-snippet')) return '找到搜尋摘要參考'
  if (historicalMeasurements.value.length) return '找到歷史報導'
  if (measurementStates.value.some(state=>state==='found'||state==='cached')) return '已取得部分資料'
  const issue = (['quota','api-error','missing','stopped'] as const).find(state=>measurementStates.value.includes(state))
  return taskLabels[issue || 'waiting']
})
const completedResearch = computed(() => basicResearchFields.filter(field=>['cached','found','locked'].includes(presentedResearch.states[field] || '')).length +
  Number(measurementLocked.value || historicalMeasurements.value.length>0 || measurementStates.value.some(state=>state==='found'||state==='cached')))
function personGoogleUrl(field?: ResearchField) {
  const terms: Partial<Record<ResearchField,string>> = { birth:'出生日期',height:'身高',name:'本名',background:'人物介紹' }
  const name = researchSubject.value?.name || candidateName.value
  return publicQueryUrl(field ? `${name} ${terms[field] || '三圍'}` : name,'serper')
}
const primaryFields=researchFields
const canResearchField = (field: ResearchField) => !measurementFields.includes(field) || !!profile.value ||
  !!extractedName.value?.reliable
function checkGoogleSources(fields: ResearchField[]) {
  if (!research.running.value) runResearch(fields, true, false, 'google')
}
function runResearch(fields: ResearchField[], refresh = false, resume = false, provider?: ResearchSubject['provider']) {
  const subject = researchSubject.value
  if (!subject || !open.value || !props.visible || minor.value) return
  const required = fields.filter(canResearchField)
  void research.run(provider ? {...subject,provider} : subject, required, {
    refresh,resume,
    current(field) {
      const overrides = profile.value?.overrides || {}
      const key = field
      if (overrides.locked === '1' || targetProfile.value?.overrides.locked === '1' || overrides[field] ||
          targetProfile.value?.overrides[field] || corrections.value[field] || (field==='birth' && (overrides.age || corrections.value.age))) return 'locked'
      if (field === 'name' && (profile.value?.person.aliases?.length || targetProfile.value?.person.aliases?.length || seenObservations.value.some(o=>o.fields.aliases))) return 'found'
      if (field === 'background' && [...seenObservations.value,...(profile.value?.observations || [])].some(o=>o.fields.background || o.fields.nationality)) return 'found'
      if (field === 'braLabel' && fullBraSize.value) return 'found'
      if (field === 'cup' && (historicalCup.value || fullBraSize.value)) return 'found'
      return F(key).src !== 'none' && F(key).src !== 'ai' ? 'found' : undefined
    },
    apply(observations, field, result) {
      if (result.result || result.reason) researchRecords.value = { ...researchRecords.value, [field]: result.result || { reason:result.reason } }
      if (!observations.length) return
      const byUrl = new Map(seenObservations.value.map(item=>[observationKey(item),item]))
      for (const item of observations) {
        const previous = byUrl.get(observationKey(item))
        byUrl.set(observationKey(item), previous ? { ...previous, ...item, fields:{...previous.fields,...item.fields}, facts:[...(item.facts || []),...(previous.facts || [])] } : item)
      }
      seenObservations.value = [...byUrl.values()]
    },
  })
}
watch(() => [props.photo, open.value, props.visible, tagRevision.value, correctedName.value, nameRetry.value] as const, async ([photo, panelOpen, visible], previous, cleanup) => {
  const savedName = correctedName.value
  const ctl = new AbortController()
  cleanup(() => { ctl.abort(); research.stop() })
  profile.value = null
  evidence.value = null
  candidates.value = []
  explicitName.value = ''
  extractedName.value = null
  tagRejected.value = false
  researchSubject.value = null
  targetProfile.value = null
  researchRecords.value = {}
  seenObservations.value = []
  research.calls.value = 0
  sourceNameCalls.value = 0
  research.status.value = ''
  research.storage.value = ''
  for (const field of researchFields) delete research.states[field]
  publicChecked.value = false
  references.value = []
  referenceName.value = ''
  if (!panelOpen || !visible) return
  const context=searchPerson.value
  const auto=researchSettings.auto && (userOpenedResearch.value || props.initiallyOpen)
  const retry=previous?.[5]!==undefined && previous[5]!==nameRetry.value
  const page=origin.value
  const originalText=preservedPhotoText(photo)
  const base=mergePhotoEvidence(photo,{...originalText,source_title:originalText.source_title || context?.sourceTitle || originalText.article_title})
  let effective=base
  function assignNames(names:ReturnType<typeof namesFromPhoto>) {
    extractedName.value=names
    explicitName.value=names.name
    candidates.value=names.candidates
    return names
  }
  const known=[context?.targetPersonName,...(context?.personAliases || []),photo.album_person_name,photo.album_person_name_en]
    .filter((name):name is string=>typeof name==='string' && !!name)
  function parse(item:PhotoEvidence) {
    const result=namesFromPhoto(item,known,context?.targetPersonId ? context.personAliases : [])
    return savedName ? assignNames({...result,name:savedName,reliable:true,association:'image',method:'已保存的手動修正',reason:'',
      candidates:[...new Set([savedName,...result.candidates])]}) : assignNames(result)
  }
  let names=parse(base)
  publicState.value='正在讀取來源資訊及人物標記'
  try {
    const tag=await taggedPerson(photo).catch(()=>undefined)
    if (ctl.signal.aborted) return
    tagRejected.value=tag===null
    if (tag===null) { publicState.value='此照片已解除人物關聯'; return }
    if (tag!==undefined) profile.value=await readProfile(tag)
    if (ctl.signal.aborted) return

    if (!profile.value && !savedName && page && researchSettings.readArticles) {
      const limit=AbortSignal.any([ctl.signal,AbortSignal.timeout(3200)])
      const originKey=JSON.stringify([NAME_PARSER_VERSION,page,photo.image_url,photo.thumb_url])
      let result=originCache.get(originKey) || await readOrigin({...photo,page_url:page},limit).catch(()=>null)
      if ((!Array.isArray(result?.article_body_lines) || !result.article_body_lines.length) && !ctl.signal.aborted) {
        const source = await gwCall('person_source_text',{url:page}).catch(()=>null)
        if (source?.ok) result=mergePhotoEvidence(result || {},source.evidence as PhotoEvidence)
      }
      if (ctl.signal.aborted) return
      if (result) {
        if (originCache.size>=40) originCache.delete(originCache.keys().next().value!)
        originCache.set(originKey,result)
        evidence.value=result
        effective=mergePhotoEvidence(base,result)
        names=parse(effective)
      }
    }
    if (!profile.value && names.association==='unknown') {
      const proposals=await namesFromLocalLanguage(effective,AbortSignal.any([ctl.signal,AbortSignal.timeout(4000)])).catch(()=>[])
      if (ctl.signal.aborted) return
      if (proposals.length) names=assignNames({...names,candidates:[...new Set([...names.candidates,...proposals])],
        method:'本機文字 AI · 原文候選',reason:'已找到來源人名，請核對照片主角'})
    }
    if (!profile.value && !names.reliable && !names.candidates.length && page && (auto || retry) && !minor.value) {
      publicState.value='正在依來源查找人名'
      const found=await findSourcePersonCandidates(page,context?.searchProvider || researchSettings.provider,retry)
        .catch((error:Error)=>({names:[] as string[],apiCalls:0,error:error.message}))
      if (ctl.signal.aborted) return
      sourceNameCalls.value=found.apiCalls
      if (found.names.length===1) names=assignNames({...names,name:found.names[0],candidates:found.names,
        method:'搜尋回傳的同一來源',association:'article',reliable:true,reason:''})
      else if (found.names.length) names=assignNames({...names,candidates:found.names,association:'ambiguous',reason:'來源有多人，請確認照片主角'})
      else if (found.error) names=assignNames({...names,reason:found.error})
    }
    const name=profile.value ? profile.value.overrides.name || personName(profile.value.person) : names.name
    if (!name) {
      if (candidateName.value) { referenceName.value=candidateName.value; references.value=cachedProfileReferences(candidateName.value) }
      publicState.value=names.reason || '尚未建立人物關聯'
      return
    }
    if (!profile.value) {
      const directory=await matchingDirectoryPeople([name])
      if (ctl.signal.aborted) return
      if (directory.length>1) {
        names=assignNames({...names,association:'ambiguous',reliable:false,reason:'資料庫有同名人物，請選擇正確檔案'})
        publicState.value=names.reason
        return
      }
      const person=directory[0]
      const anchored=!!page && sourceUrl(person?.intro_url || '')===page
      const target=!!context && photoSearchContext(effective,context).personAssociationStatus==='source-candidate'
      const albumMatch=photo.album_identity_status!=='mixed' && !!photo.album_person_name &&
        normalizedPersonName(photo.album_person_name)===normalizedPersonName(name)
      const reliablePhoto=names.association==='image' || (target && albumMatch && names.association==='article')
      if (person && (anchored || reliablePhoto || target && person.id===context?.targetPersonId)) {
        const saved=await readProfile(person.id).catch(()=>null)
        if (ctl.signal.aborted) return
        if (saved && reliablePhoto && !savedName) {
          const remembered=await rememberSourcePhoto(photo,saved.person.id).catch(()=>false)
          if (ctl.signal.aborted) return
          if (remembered) profile.value=saved
          else {
            const current=await taggedPerson(photo).catch(()=>undefined)
            if (ctl.signal.aborted) return
            if (current===null) { tagRejected.value=true; publicState.value='此照片已解除人物關聯'; return }
            if (current!==undefined) profile.value=current===saved.person.id ? saved : await readProfile(current)
            else targetProfile.value=saved
          }
        } else if (anchored && names.association==='image') profile.value=saved
        else targetProfile.value=saved
      }
    }
    if (ctl.signal.aborted) return
    if (profile.value || targetProfile.value || (page && names.reliable)) {
      const personId=profile.value?.person.id || targetProfile.value?.person.id
      const matchesTarget=!savedName && context && photoSearchContext(effective,context).personAssociationStatus==='source-candidate'
      researchSubject.value={personId,name:profile.value?.overrides.name || (!personId && matchesTarget ? context.targetPersonName : name),source:page,
        language:String(evidence.value?.page_language || photo.page_language || photo.lang || fictionLanguage.value || ''),
        provider:context?.searchProvider,targetOnly:!personId && !!matchesTarget}
      if (auto) runResearch(primaryFields)
      else runResearch([])
    }
    publicState.value=profile.value ? '已載入共用人物檔案' : '已取得來源提及的人名'
  } catch {
    if (!ctl.signal.aborted) publicState.value = '人物標記或公開資料暫不可用'
  } finally { if (!ctl.signal.aborted) publicChecked.value = true }
}, { immediate: true })

</script>

<style scoped>
.pp-tab { position: absolute; left: 12px; bottom: 96px; z-index: 6; padding: 6px 12px; border-radius: 999px; background: #100e0be8; border: 1px solid #b19147; color: #e9c46a; }
.person-panel-enter-active, .person-panel-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.person-panel-enter-from, .person-panel-leave-to { transform: translateY(100%); opacity: 0; pointer-events: none; }
.person-panel-leave-active { pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .person-panel-enter-active, .person-panel-leave-active { transition: none; } }
.pp { --pp-max: calc(100dvh - 16px); position: absolute; z-index: 7; inset: auto 0 0; max-height: 35vh; max-height: 35dvh; display: flex; flex-direction: column; background: rgba(12, 11, 9, .96); border-top: 1px solid #8f753c; border-radius: 16px 16px 0 0; color: #eee; touch-action: pan-y; font-size: 13px; }
.pp-resize { display: grid; place-items: center; min-height: 22px; flex: none; cursor: ns-resize; touch-action: none; }
.pp-resize span { width: 44px; height: 3px; border-radius: 4px; background: #b19147; }
.pp-resize:focus-visible { outline: 1px solid #e9c46a; outline-offset: -3px; }
.pp.resized { height: clamp(min(180px, var(--pp-max)), var(--pp-height), var(--pp-max)); max-height: var(--pp-max); }
.pp-head { display: flex; align-items: center; gap: 8px; padding: 9px 14px 7px; border-bottom: 1px solid #4c3f26; }
.pp-title { min-width: 0; flex: 1; }
.pp-title h2 { font-size: 18px; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp-title .tiny { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pp-body { min-height: 0; overflow-y: auto; padding: 0 14px max(8px, env(safe-area-inset-bottom)); overscroll-behavior: contain; }
.pp-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 6px 0; border-bottom: 1px solid #332a1c; }
.pp-grid.four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.pp-grid span { display: block; overflow-wrap: anywhere; }
.lab { color: #c9b17b; font-size: 11px; }
.value { font-variant-numeric: tabular-nums; }
.pp-cap { padding: 6px 0; border-bottom: 1px solid #332a1c; }
.cap-text { margin: 4px 0 2px; line-height: 1.6; white-space: pre-wrap; }
.pp-more { border-bottom: 1px solid #332a1c; }
.pp-more > summary { padding: 6px 0; cursor: pointer; color: #e9c46a; }
.pp-detail { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 3px 0; }
.src-val { text-align: right; overflow-wrap: anywhere; }
.src-val em { display: block; font-style: normal; font-size: 11px; color: #8d8d8d; }
.pp-source { display: grid; gap: 3px; margin: 6px 0; }
.pp-unit { display: block; }
.pp-source a { overflow-wrap: anywhere; }
.pp-prompt-pose { display: grid; gap: 4px; margin: 6px 0; }
.pp-prompt-pose input { width: 100%; }
.value small { font-size: 10px; }
.gold { color: #e9c46a; }
@media (min-width: 900px) and (hover: hover) {
  .pp { --pp-max: calc(100dvh - 84px); inset: 64px 0 auto auto; width: 340px; max-height: calc(100dvh - 84px); border-left: 1px solid #8f753c; border-radius: 0 0 0 12px; }
  .pp-resize { order: 1; }
  .pp-tab { left: auto; right: 16px; }
}
.pp.expanded { max-height: 72vh; max-height: 72dvh; }
.pp-nav, .pp-actions, .pp-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
.pp-nav { padding: 4px 12px; }
.pp-nav .expand { margin-inline-start: auto; }
.pp-actions, .pp-tags { margin-block: 5px; }
.related-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(125px, 1fr)); gap: 8px; }
.related-grid img { width: 100%; aspect-ratio: 3 / 4; object-fit: cover; border-radius: 8px; }
.pp-tags .chip { color: #b6d3ff; }
.source-official, .source-page { color: #e9c46a; }
.source-ai { color: #b6d3ff; }
.source-user { color: #b7dfbe; }
.fiction-tab { color: #e1c6ff; }
</style>
