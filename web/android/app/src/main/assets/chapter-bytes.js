// 在原站 WebView 內以正常 CORS 規則讀取已顯示的圖片；不帶登入憑證，不匯出圖片網址。
(async (key, source) => {
  const state=window[key]={state:'pending'}
  try {
    if(![...document.images].some(i=>i.currentSrc===source&&i.complete&&i.naturalWidth))throw Error()
    const response=await fetch(source,{mode:'cors',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)})
    if (!response.ok) {state.state='http-'+response.status;return}
    if(/no-store/i.test(response.headers.get('cache-control')||'')){state.state='restricted';return}
    const stream=response.body.getReader(),parts=[]
    let size=0
    for(;;){
      const {done,value}=await stream.read()
      if(done)break
      size+=value.length
      if(size>16*1024*1024){state.state='size';await stream.cancel();return}
      parts.push(value)
    }
    const blob=new Blob(parts)
    const bytes=new Uint8Array(await blob.slice(0,12).arrayBuffer())
    const head=String.fromCharCode(...bytes)
    if(!(/^RIFF....WEBP/s.test(head)||head.startsWith('\x89PNG')||head.startsWith('\xff\xd8\xff'))){
      state.state='format';return
    }
    const reader=new FileReader()
    reader.onload=()=>{state.data=reader.result.split(',')[1];state.state='ok'}
    reader.onerror=()=>{state.state='format'}
    reader.readAsDataURL(blob)
  } catch {state.state='network'}
})
