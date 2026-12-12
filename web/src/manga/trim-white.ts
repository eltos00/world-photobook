// 以低解析度檢查四周連續的純白像素，只裁去能確認的空白。
export async function trimWhite(blob:Blob):Promise<Blob> {
  let image:ImageBitmap|undefined
  try {
    image=await createImageBitmap(blob)
    const small=document.createElement('canvas')
    const scale=Math.min(1,192/Math.max(image.width,image.height))
    small.width=Math.max(1,Math.round(image.width*scale));small.height=Math.max(1,Math.round(image.height*scale))
    const context=small.getContext('2d',{willReadFrequently:true})
    if(!context) return blob
    context.drawImage(image,0,0,small.width,small.height)
    const w=small.width,h=small.height,data=context.getImageData(0,0,w,h).data
    const white=(x:number,y:number)=>{const i=(y*w+x)*4;return data[i+3]>245&&Math.min(data[i],data[i+1],data[i+2])>=247}
    let a=0,b=0,c=0,d=0
    while(a<Math.floor(w*.15)&&Array.from({length:h},(_,i)=>white(a,i)).every(Boolean))a++
    while(b<Math.floor(w*.15)&&Array.from({length:h},(_,i)=>white(w-1-b,i)).every(Boolean))b++
    while(c<Math.floor(h*.15)&&Array.from({length:w},(_,i)=>white(i,c)).every(Boolean))c++
    while(d<Math.floor(h*.15)&&Array.from({length:w},(_,i)=>white(i,h-1-d)).every(Boolean))d++
    if(a+b+c+d<4||w-a-b<2||h-c-d<2) return blob
    const out=document.createElement('canvas')
    out.width=Math.round(image.width*(w-a-b)/w);out.height=Math.round(image.height*(h-c-d)/h)
    const reduced=out.getContext('2d')
    if(!reduced) return blob
    reduced.drawImage(image,a*image.width/w,c*image.height/h,out.width,out.height,0,0,out.width,out.height)
    return await new Promise(resolve=>out.toBlob(value=>resolve(value||blob),'image/webp',.94))
  }catch{return blob}finally{image?.close()}
}
