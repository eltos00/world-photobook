import { BlobReader, ZipReader } from '@zip.js/zip.js'

const entryLimit = 256 * 1024 * 1024
const totalLimit = 768 * 1024 * 1024

// 檔案只讀到瀏覽器記憶體，不依照壓縮檔內的路徑寫入裝置。
export async function* zipFiles(file: File, accepts: (name: string) => boolean, report: (notice: string) => void) {
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false })
  let expanded = 0
  try {
    const entries = []
    let count = 0
    for await (const entry of zip.getEntriesGenerator()) {
      if (++count > 10_000) { report(`${file.name} · 壓縮檔項目超過 10,000 筆`); return }
      if (entry.directory || entry.symlink || !accepts(entry.filename) || /^[\\/]|^[a-z]:/i.test(entry.filename) ||
          entry.filename.split(/[\\/]/).some(segment => segment.startsWith('.') || segment === '__MACOSX')) continue
      entries.push(entry)
    }
    entries.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }))
    if (!entries.length) { report(`${file.name} · 沒有照片或 PDF`); return }
    for (const entry of entries) {
      if (entry.directory) continue
      const label = `${file.name} › ${entry.filename}`
      if (entry.encrypted) { report(`${label} · 檔案需要密碼`); continue }
      if (entry.uncompressedSize > entryLimit || entry.uncompressedSize > totalLimit - expanded) {
        report(`${label} · 超出安全解壓大小`); continue
      }
      try {
        let bytes = 0
        const chunks: Uint8Array[] = []
        await entry.getData(new WritableStream<Uint8Array>({
          write(chunk) {
            bytes += chunk.byteLength
            expanded += chunk.byteLength
            if (bytes > entryLimit || expanded > totalLimit) throw new Error('超出安全解壓大小')
            chunks.push(new Uint8Array(chunk))
          },
        }), { checkSignature: true })
        const basename = entry.filename.split(/[\\/]/).pop() || entry.filename
        yield new File(chunks, basename)
      } catch { report(`${label} · 解壓失敗或超出安全解壓大小`) }
    }
  } finally { await zip.close() }
}
