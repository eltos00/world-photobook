type Entry = { path: string; file: File }
type Message = ({ type: 'entry' } & Entry) | { type: 'notice'; text: string } | { type: 'done' }

export function rarFiles(file: File, report: (notice: string) => void): Promise<File[]> {
  return new Promise(resolve => {
    const worker = new Worker(new URL('./device-album-rar.worker.ts', import.meta.url), { type: 'module' })
    const files: Entry[] = []
    let timer = 0
    function finish() {
      clearTimeout(timer)
      worker.terminate()
      files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
      resolve(files.map(entry => entry.file))
    }
    function watchdog() {
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        report(`${file.name} · RAR 解壓逾時`)
        finish()
      }, 60_000)
    }
    worker.onmessage = (event: MessageEvent<Message>) => {
      const data = event.data
      if (data.type === 'done') { finish(); return }
      if (data.type === 'entry') files.push(data)
      else report(`${file.name} › ${data.text}`)
      watchdog()
    }
    function fail() { report(`${file.name} · 無法執行 RAR 解壓`); finish() }
    worker.onerror = fail
    worker.onmessageerror = fail
    watchdog()
    try { worker.postMessage(file) }
    catch { report(`${file.name} · 無法讀取 RAR`); finish() }
  })
}
