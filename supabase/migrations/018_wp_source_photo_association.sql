-- 來源文字關聯沿用標記歷史。若同時有人手動標記或解除，永遠保留既有決定。
create or replace function public.wp_remember_source_photo(rows jsonb, pid bigint, alternate_key text)
returns boolean language plpgsql security definer set search_path=public as $$
declare photo_ref text;
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows)<>1 or pid is null then
    raise exception '來源人物關聯資料不完整';
  end if;
  photo_ref := rows->0->>'photo_key';
  if photo_ref is null or length(photo_ref) not between 1 and 2000 then raise exception '來源照片識別無效'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if exists(select 1 from wp_photo_person_tags where photo_key in (photo_ref,alternate_key)) then return false; end if;
  if exists(select 1 from wp_person_correction_history where undone_at is not null and after_state->'tags' @>
    jsonb_build_array(jsonb_build_object('photo_key',photo_ref,'photo',jsonb_build_object('identity_basis','source_text')))) then return false; end if;
  perform public.wp_record_person_tags(rows,pid,null,null,'',false);
  return true;
end $$;
revoke all on function public.wp_remember_source_photo(jsonb,bigint,text) from public,anon;
grant execute on function public.wp_remember_source_photo(jsonb,bigint,text) to authenticated;
