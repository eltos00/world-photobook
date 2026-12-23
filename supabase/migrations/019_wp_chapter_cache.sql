-- 僅存放短期影像，不建立線上書架。圖片物件以隨機批次和頁碼命名。
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('wp-chapter-temp','wp-chapter-temp',false,8388608,array['image/jpeg','image/png','image/webp']);
create policy wp_chapter_put on storage.objects for insert to authenticated with check (
  bucket_id='wp-chapter-temp' and (select public.wp_is_owner())
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9]{4}$'
);
create policy wp_chapter_read on storage.objects for select to authenticated using (
  bucket_id='wp-chapter-temp' and (select public.wp_is_owner())
  and owner_id=(select auth.uid())::text and created_at > now()-interval '7 days'
);
create policy wp_chapter_delete on storage.objects for delete to authenticated using (
  bucket_id='wp-chapter-temp' and (select public.wp_is_owner()) and owner_id=(select auth.uid())::text
);

-- 清理由排程上鎖的專用憑證啟動，僅允許服務端查詢到期的路徑。
select vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text,'wp_chapter_expiry');
create function public.wp_expired_chapter_pages(ticket text) returns table(path text)
language sql security definer set search_path='' as $$
  select o.name from storage.objects o
  where o.bucket_id='wp-chapter-temp' and o.created_at<=now()-interval '7 days'
    and ticket=(select decrypted_secret from vault.decrypted_secrets where name='wp_chapter_expiry')
  order by o.created_at limit 500
$$;
revoke all on function public.wp_expired_chapter_pages(text) from public,anon,authenticated;
grant execute on function public.wp_expired_chapter_pages(text) to service_role;

select cron.schedule('wp-chapter-expiry','17 * * * *',$job$
  select net.http_post(
    url:='https://zcxhasfeuyljlsasollv.supabase.co/functions/v1/wp-chapter-expiry',
    headers:=jsonb_build_object('Content-Type','application/json','x-expiry-ticket',
        (select decrypted_secret from vault.decrypted_secrets where name='wp_chapter_expiry')),
    body:='{}'::jsonb,timeout_milliseconds:=30000)
  where exists(select 1 from storage.objects where bucket_id='wp-chapter-temp'
    and created_at<=now()-interval '7 days')
$job$);
