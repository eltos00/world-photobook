// 排程專用。路徑只取自伺服器的到期清單，忽略請求內容。
Deno.serve(async req => {
  const ticket = req.headers.get('x-expiry-ticket')
  if (req.method !== 'POST' || !ticket || ticket.length !== 72) return new Response(null,{status:403})
  const base = Deno.env.get('SUPABASE_URL')!
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const headers = {apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'}
  const lookup = await fetch(base+'/rest/v1/rpc/wp_expired_chapter_pages',{
    headers,method:'POST',body:JSON.stringify({ticket})
  })
  if (!lookup.ok) return new Response(null,{status:502})
  const paths = (await lookup.json()).map((row:{path:string})=>row.path)
  if (!paths.length) return new Response(null,{status:204})
  const removed = await fetch(base+'/storage/v1/object/wp-chapter-temp',{
    headers,method:'DELETE',body:JSON.stringify({prefixes:paths})
  })
  return new Response(null,{status:removed.ok?204:502})
})
