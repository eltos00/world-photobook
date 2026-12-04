import { shallowReactive } from 'vue'
import { resolutionLabel } from './photo-source'

export function thumbnailResolutions() {
  const labels=shallowReactive(new Map<string,string>())
  function record(url:string,event:Event) {
    const img=event.currentTarget as HTMLImageElement
    const edge=Math.max(img.naturalWidth,img.naturalHeight)
    if (!edge || !url) return
    if (labels.size>=400 && !labels.has(url)) labels.delete(labels.keys().next().value!)
    labels.set(url,resolutionLabel(img.naturalWidth,img.naturalHeight) || edge+'px')
  }
  return { record, label:(url:string)=>labels.get(url) || '' }
}
