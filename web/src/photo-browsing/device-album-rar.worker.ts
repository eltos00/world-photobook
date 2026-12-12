import { ExtractorData } from 'node-unrar-js/esm/js/ExtractorData'
import { getUnrar } from 'node-unrar-js/esm/js/unrar.singleton'
import wasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url'

const MiB = 1024 * 1024
const archiveLimit = 256 * MiB
const entryLimit = 128 * MiB
const totalLimit = 384 * MiB
const imageOrPdf = /\.(?:jpe?g|png|webp|gif|avif|bmp|heic|heif|pdf)$/i

function notice(text: string) { self.postMessage({ type: 'notice', text }) }
function reason(error: unknown) {
  const code = (error as { reason?: string })?.reason
  if (code === 'ERAR_MISSING_PASSWORD' || code === 'ERAR_BAD_PASSWORD') return 'RAR 需要密碼'
  return 'RAR 損壞或無法解壓'
}

class BoundedExtractor extends ExtractorData {
  private sizes = new Map<number, number>()
  private expanded = 0
  overLimit = false

  // 檢查實際解壓輸出，避免只依賴檔頭宣告的大小。
  protected override write(fd: number, offset: number, size: number) {
    const bytes = (this.sizes.get(fd) || 0) + size
    if (bytes > entryLimit || this.expanded + size > totalLimit) {
      this.overLimit = true
      return false
    }
    this.sizes.set(fd, bytes)
    this.expanded += size
    return super.write(fd, offset, size)
  }
}

async function extract(file: File) {
  if (file.size > archiveLimit) { notice('RAR 超過 256 MB，請分成較小的獨立壓縮檔'); return }
  const response = await fetch(wasmUrl)
  if (!response.ok) { notice('無法載入 RAR 解壓模組'); return }
  const unrar = await getUnrar({ wasmBinary: await response.arrayBuffer() })
  const extractor = new BoundedExtractor(unrar, await file.arrayBuffer(), '')
  unrar.extractor = extractor
  const listing = extractor.getFileList()
  const selected = new Set<string>()
  let declared = 0
  for (const header of listing.fileHeaders) {
    const name = header.name
    if (header.flags.directory || !imageOrPdf.test(name) ||
        name.split(/[\\/]/).some(part => part.startsWith('.') || part === '__MACOSX')) continue
    if (header.flags.encrypted) { notice(`${name} · 檔案需要密碼`); continue }
    if (!Number.isSafeInteger(header.unpSize) || header.unpSize < 0 ||
        header.unpSize > entryLimit || declared + header.unpSize > totalLimit) {
      notice(`${name} · 超出安全解壓大小`)
      continue
    }
    selected.add(name)
    declared += header.unpSize
  }
  if (listing.arcHeader.flags.volume) { notice('請使用完整的單一 RAR，分卷 RAR 需要先在裝置中解開'); return }
  if (!selected.size) { notice('沒有可匯入的照片或 PDF'); return }


  try {
    for (const entry of extractor.extract({ files: header => selected.has(header.name) && !header.flags.encrypted }).files) {
      if (!entry.extraction) continue
      const path = entry.fileHeader.name
      const basename = path.split(/[\\/]/).pop() || path
      self.postMessage({ type: 'entry', path, file: new File([entry.extraction], basename) })
    }
  } catch (error) { notice(extractor.overLimit ? '超出安全解壓大小' : reason(error)) }
}

self.onmessage = async (event: MessageEvent<File>) => {
  try { await extract(event.data) }
  catch (error) { notice(reason(error)) }
  finally { self.postMessage({ type: 'done' }) }
}
