-- 保留可重解析的原文事實片段。沿用既有擁有者讀取權限與伺服器寫入權限。
alter table public.wp_person_lookup_cache
  add column if not exists article_evidence jsonb not null default '[]'::jsonb;

-- 延用既有手動修正與復原紀錄，新增下胸圍欄位。
create or replace function public.wp_patch_person_correction(pid bigint, field text, value text)
returns int language plpgsql security definer set search_path = public as $$
declare prior jsonb; corrected jsonb; old_name jsonb; new_name jsonb; affected int; clean text := left(trim(value), 1000);
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if field is null or field not in ('name','age','birth','height','bust','under','waist','hip','cup','officialUrl','aliases','locked') or clean is null then
    raise exception '欄位不正確';
  end if;
  select jsonb_build_object('original',name_original,'zh',name_zh,'source',name_zh_source,'index',search_text,'aliases',aliases)
    into old_name from wp_people where id = pid and merged_into is null for update;
  if not found then raise exception '找不到人物'; end if;
  select coalesce(fields,'{}') into prior from wp_person_field_overrides where person_id = pid for update;
  prior := coalesce(prior,'{}');
  if field = 'name' and clean = '' then raise exception '請輸入修正後的姓名'; end if;
  if field = 'name' then
    update wp_people set name_original = left(clean,80), name_zh = '', name_zh_source = 'original',
      search_text = lower(concat_ws(' | ', left(clean,80), name_en, array_to_string(array(select jsonb_array_elements_text(aliases)), ' | '))),
      updated_at = now() where id = pid;
    -- 舊搜尋摘要可能對應錯誤身分，清除後由同一人物查詢閘道重讀。
    delete from wp_person_lookup_cache where person_id = pid;
  end if;
  if field = 'aliases' then
    update wp_people set aliases = case when clean = '' then '[]'::jsonb else to_jsonb(regexp_split_to_array(clean, '\s*[、,;；]\s*')) end,
      search_text = lower(concat_ws(' | ',name_original,name_zh,name_en,clean)), updated_at = now() where id = pid;
  end if;
  corrected := case when clean = '' then prior - field else prior || jsonb_build_object(field, clean) end;
  insert into wp_person_field_overrides(person_id,fields) values(pid,corrected)
    on conflict(person_id) do update set fields = excluded.fields,updated_at = now();
  select jsonb_build_object('original',name_original,'zh',name_zh,'source',name_zh_source,'index',search_text,'aliases',aliases)
    into new_name from wp_people where id = pid;
  insert into wp_person_correction_history(person_id,kind,before_state,after_state) values
    (pid,'fields',jsonb_build_object('fields',prior,'name',old_name),jsonb_build_object('fields',corrected,'name',new_name));
  select count(*) into affected from (
    select photo_key from wp_photo_person_tags where person_id = pid
    union select 'canonical:' || canonical_key from wp_photos p where p.person_id = pid and p.person_confirmed
      and not exists (select from wp_photo_person_tags t where t.photo_key = 'canonical:' || p.canonical_key)
  ) matches;
  return affected;
end $$;
