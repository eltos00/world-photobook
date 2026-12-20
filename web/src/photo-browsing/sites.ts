import { androidNative, nativePhotobook } from '../android/platform'

export function siteUrl(raw: string) {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.') ||
        /^(?:[\d.]+)$|\.(?:localhost|local|internal)\.?$/i.test(url.hostname) || url.href.length > 2048) return ''
    return url.href
  } catch { return '' }
}

export async function openSite(raw: string) {
  const url = siteUrl(raw)
  if (!url) throw new Error('請使用公開 HTTPS 網址')
  if (androidNative) await nativePhotobook.openPhotoSite({url})
  else window.open(url, '_blank', 'noopener,noreferrer')
}
