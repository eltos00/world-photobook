// 原圖使用瀏覽器一般快取及 CORS；畫布只接受瀏覽器允許匯出的已顯示像素。
(async (key, source) => {
  const trace={fetch:'not_run',canvas:'not_run',http:null,startedAt:Date.now()}
  const state=window[key]={state:'pending',trace}
  const exception=e=>['TypeError','AbortError','SecurityError','NetworkError','TimeoutError','InvalidStateError'].includes(e?.name)?e.name:'Other'
  const image=[...document.images].find(i=>i.currentSrc===source&&i.complete&&i.naturalWidth&&i.getClientRects().length)
  trace.visible=!!image
  if(!image){state.state='changed';return}
  if(image.naturalWidth*image.naturalHeight>24000000){state.state='size';return}
  trace.width=image.naturalWidth;trace.height=image.naturalHeight
  trace.crossOrigin=new URL(source).origin!==location.origin
  trace.online=navigator.onLine
  trace.blob=source.startsWith('blob:')
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),20000)
  const original=async()=>{
    trace.fetch='request'
    const response=await fetch(source,{mode:'cors',cache:'force-cache',credentials:'omit',redirect:'follow',signal:controller.signal})
    trace.http=response.status
    trace.redirected=response.redirected
    trace.fetch='response'
    if (!response.ok){state.state='http-'+response.status;return}
    if(!response.url.startsWith('https://')||/no-store/i.test(response.headers.get('cache-control')||'')){
      state.state='restricted';return
    }
    trace.fetch='body'
    const stream=response.body.getReader(),parts=[]
    let size=0
    for(;;){
      const {done,value}=await stream.read()
      if(done)break
      size+=value.length
      if(size>16*1024*1024){state.state='size';await stream.cancel();return}
      parts.push(value)
    }
    trace.fetch='ok'
    trace.bytes=size
    return new Blob(parts)
  }
  async function displayed(){
    if(image.currentSrc!==source||!image.complete||!image.isConnected){state.state='changed';return}
    trace.canvas='drawing'
    const canvas=document.createElement('canvas')
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight
    try{
      canvas.getContext('2d').drawImage(image,0,0)
      trace.canvas='encoding'
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.95))
      if(!blob||blob.type!=='image/webp'){state.state='encode';return}
      trace.canvas='ok'
      return blob
    }catch(e){
      trace.canvasError=exception(e)
      trace.canvas='failed'
      state.state=e.name==='SecurityError'?'pixel-denied':'decode'
    }finally{canvas.width=canvas.height=0}
  }
  try{
    let blob
    try{
      // 原始 WebP 優先保留位元組。已失效的 blob 及無法重取的影像僅嘗試合法畫布。
      try{blob=await original()}finally{trace.fetchMs=Date.now()-trace.startedAt}
    }catch(e){
      trace.fetchError=exception(e)
      if(controller.signal.aborted){state.state='image-timeout';return}
      blob=await displayed()
    }
    if(!blob||state.state!=='pending')return
    if(image.currentSrc!==source){state.state='changed';return}
    if(blob.size>16*1024*1024){state.state='size';return}
    const head=String.fromCharCode(...new Uint8Array(await blob.slice(0,12).arrayBuffer()))
    if(!(/^RIFF....WEBP/s.test(head)||head.startsWith('\x89PNG')||head.startsWith('\xff\xd8\xff'))){
      state.state='format';return
    }
    const reader=new FileReader()
    reader.onload=()=>{state.data=reader.result.split(',')[1];state.state='ok'}
    reader.onerror=()=>{state.state='format'}
    reader.readAsDataURL(blob)
  }catch{state.state='decode'}
  finally{clearTimeout(timer)}
})
