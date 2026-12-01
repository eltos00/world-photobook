begin;
-- 虛構角色與真實人物無共用欄位，只有經使用者確認的照片鍵可作為來源。
create table public.wp_fictional_profiles (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  photo_key text not null check (length(photo_key) between 1 and 2000),
  fiction_id uuid not null default gen_random_uuid(),
  photo jsonb not null default '{}'::jsonb,
  settings jsonb not null check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) < 8192),
  updated_at timestamptz not null default now(),
  primary key (owner_id, photo_key)
);
create index wp_fictional_profiles_group on public.wp_fictional_profiles(owner_id, fiction_id);
create table public.wp_person_correction_history (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person_id bigint references public.wp_people(id) on delete set null,
  kind text not null,
  before_state jsonb not null,
  after_state jsonb not null,
  occurred_at timestamptz not null default now(),
  undone_at timestamptz
);
create index wp_person_correction_history_owner_idx on public.wp_person_correction_history(owner_id, id desc);
create table public.wp_person_source_associations (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope_key text not null check (length(scope_key) between 1 and 2000),
  person_id bigint not null references public.wp_people(id) on delete cascade,
  primary key (owner_id, scope_key)
);
alter table public.wp_fictional_profiles enable row level security;
alter table public.wp_person_correction_history enable row level security;
alter table public.wp_person_source_associations enable row level security;
create policy wp_fiction_owner on public.wp_fictional_profiles for all to authenticated
  using (owner_id = auth.uid() and public.wp_is_owner()) with check (owner_id = auth.uid() and public.wp_is_owner());
create policy wp_correction_owner on public.wp_person_correction_history for select to authenticated
  using (owner_id = auth.uid() and public.wp_is_owner());
create policy wp_source_association_owner on public.wp_person_source_associations for select to authenticated
  using (owner_id = auth.uid() and public.wp_is_owner());
revoke all on public.wp_fictional_profiles, public.wp_person_correction_history, public.wp_person_source_associations from public, anon, authenticated;
grant select, insert, update on public.wp_fictional_profiles to authenticated;
grant select on public.wp_person_correction_history, public.wp_person_source_associations to authenticated;

-- 同一個 RPC 完成新人物建立、標記、確認範圍與歷史寫入。
create function public.wp_record_person_tags(rows jsonb, pid bigint, new_name text, scope_key text, former_name text, sync_fiction boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  photo_keys text[]; prior jsonb; recorded jsonb; old_scope bigint; scope text := nullif(trim(scope_key), '');
  clean_name text := nullif(left(trim(new_name), 80), ''); fiction_names jsonb; fiction uuid; extra jsonb;
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows) not between 1 and 2000 then raise exception '照片數量不正確'; end if;
  if sync_fiction and (clean_name is not null or pid is not null) then
    select fiction_id into fiction from wp_fictional_profiles
      where owner_id=auth.uid() and photo_key=rows->0->>'photo_key';
    if fiction is not null then
      select coalesce(jsonb_agg(jsonb_build_object('photo_key',f.photo_key,'photo',f.photo)),'[]') into extra
        from wp_fictional_profiles f where f.owner_id=auth.uid() and f.fiction_id=fiction
          and not exists(select from jsonb_array_elements(rows) item where item->>'photo_key'=f.photo_key)
          and not exists(select from wp_photo_person_tags t where t.photo_key=f.photo_key and t.person_id is distinct from pid);
      rows := rows || extra;
    end if;
  end if;
  select array_agg(row->>'photo_key') into photo_keys from jsonb_array_elements(rows) row;
  if clean_name is not null then
    if pid is not null then raise exception '請選擇既有人物或建立新人物'; end if;
    insert into wp_people (name_original, search_text, discovered_by, needs_review)
      values (clean_name, lower(clean_name), 'manual', true) returning id into pid;
  end if;
  if pid is not null and not exists (select 1 from wp_people where id = pid and merged_into is null) then
    raise exception '找不到可標記的人物';
  end if;
  if scope is not null and (pid is null or cardinality(photo_keys) < 2 or scope !~ '^album:[0-9]+$' or
    not exists (select 1 from wp_albums where 'album:' || id = scope)) then raise exception '找不到已確認的寫真集'; end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.photo_key), '[]') into prior
    from wp_photo_person_tags t where t.photo_key = any(photo_keys);
  select coalesce(jsonb_agg(jsonb_build_object('photo_key', f.photo_key, 'name', f.settings->>'name')), '[]') into fiction_names
    from wp_fictional_profiles f where f.owner_id = auth.uid() and f.photo_key = any(photo_keys);
  insert into wp_photo_person_tags(photo_key, person_id, photo, updated_at)
    select item->>'photo_key', pid, coalesce(item->'photo', '{}'), clock_timestamp() from jsonb_array_elements(rows) item
    on conflict (photo_key) do update set person_id = excluded.person_id, photo = excluded.photo, updated_at = excluded.updated_at;
  select jsonb_agg(to_jsonb(t) order by t.photo_key) into recorded from wp_photo_person_tags t where t.photo_key = any(photo_keys);
  if scope is not null then
    select person_id into old_scope from wp_person_source_associations a where a.owner_id = auth.uid() and a.scope_key = scope;
    insert into wp_person_source_associations(owner_id, scope_key, person_id) values(auth.uid(), scope, pid)
      on conflict on constraint wp_person_source_associations_pkey do update set person_id = excluded.person_id;
  end if;
  insert into wp_person_correction_history(person_id,kind,before_state,after_state)
    values(pid,'tags',jsonb_build_object('tags',prior,'scopePerson',old_scope,'previousName',left(former_name,80),'fictionalNames',fiction_names),
      jsonb_build_object('tags',recorded,'scope',scope,'scopePerson',case when scope is not null then pid end));
  return jsonb_build_object('personId',pid,'count',cardinality(photo_keys));
end $$;

-- 每次只儲存一個欄位，跨裝置同時修正不同欄位時保留兩者。
create function public.wp_patch_person_correction(pid bigint, field text, value text)
returns int language plpgsql security definer set search_path = public as $$
declare prior jsonb; corrected jsonb; old_name jsonb; new_name jsonb; affected int; clean text := left(trim(value), 1000);
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if field is null or field not in ('name','age','birth','height','bust','waist','hip','cup','officialUrl','aliases','locked') or clean is null then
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

create function public.wp_revert_person_correction(history_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare correction wp_person_correction_history%rowtype; photo_keys text[]; current_state jsonb; name_state jsonb; scope text;
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select * into correction from wp_person_correction_history
    where id = history_id and owner_id = auth.uid() and undone_at is null for update;
  if not found then raise exception '找不到可復原的修正'; end if;
  if correction.kind = 'fields' then
    select fields into current_state from wp_person_field_overrides where person_id = correction.person_id for update;
    select jsonb_build_object('original',name_original,'zh',name_zh,'source',name_zh_source,'index',search_text,'aliases',aliases)
      into name_state from wp_people where id = correction.person_id and merged_into is null for update;
    if current_state is distinct from correction.after_state->'fields' or name_state is distinct from correction.after_state->'name' then
      raise exception '人物已再修改，請先復原較新的紀錄';
    end if;
    name_state := correction.before_state->'name';
    update wp_people set name_original=name_state->>'original',name_zh=name_state->>'zh',
      name_zh_source=name_state->>'source',search_text=name_state->>'index',aliases=name_state->'aliases',updated_at=now() where id=correction.person_id;
    update wp_person_field_overrides set fields=correction.before_state->'fields',updated_at=now() where person_id=correction.person_id;
    delete from wp_person_lookup_cache where person_id=correction.person_id;
  elsif correction.kind = 'tags' then
    select array_agg(row->>'photo_key') into photo_keys from jsonb_array_elements(correction.after_state->'tags') row;
    select coalesce(jsonb_agg(to_jsonb(t) order by t.photo_key),'[]') into current_state
      from wp_photo_person_tags t where t.photo_key=any(photo_keys);
    if current_state is distinct from correction.after_state->'tags' then raise exception '照片標記已再修改，請先復原較新的紀錄'; end if;
    scope := correction.after_state->>'scope';
    if scope is not null then
      if (select person_id from wp_person_source_associations a where a.owner_id=auth.uid() and a.scope_key=scope)
          is distinct from (correction.after_state->>'scopePerson')::bigint then
        raise exception '寫真集關聯已再修改';
      end if;
      if correction.before_state->>'scopePerson' is null then
        delete from wp_person_source_associations a where a.owner_id=auth.uid() and a.scope_key=scope;
      else
        insert into wp_person_source_associations(owner_id,scope_key,person_id)
          values(auth.uid(),scope,(correction.before_state->>'scopePerson')::bigint)
          on conflict on constraint wp_person_source_associations_pkey do update set person_id=excluded.person_id;
      end if;
    end if;
    delete from wp_photo_person_tags where photo_key=any(photo_keys);
    insert into wp_photo_person_tags select * from jsonb_populate_recordset(null::wp_photo_person_tags,correction.before_state->'tags');
  elsif correction.kind = 'merge' then
    perform public.wp_undo_photo_people_merge(correction.before_state, correction.after_state);
  else raise exception '不支援此復原方式';
  end if;
  update wp_person_correction_history set undone_at=now() where id=history_id;
end $$;
revoke execute on function public.wp_record_person_tags(jsonb,bigint,text,text,text,boolean),
  public.wp_patch_person_correction(bigint,text,text), public.wp_revert_person_correction(bigint) from public, anon;
grant execute on function public.wp_record_person_tags(jsonb,bigint,text,text,text,boolean),
  public.wp_patch_person_correction(bigint,text,text), public.wp_revert_person_correction(bigint) to authenticated;

-- 保留欄位與關聯快照，復原前驗證沒有新的異動。
create function public.wp_merge_photo_people(pid bigint, other bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  prior jsonb; merged jsonb; target wp_people%rowtype; source wp_people%rowtype; result bigint;
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if pid = other then raise exception '不能合併同一人物'; end if;
  select * into target from wp_people where id=pid and merged_into is null for update;
  select * into source from wp_people where id=other and merged_into is null for update;
  if target.id is null or source.id is null then raise exception '找不到可合併的人物'; end if;
  prior := jsonb_build_object(
    'target',pid,'source',other,'aliases',target.aliases,'index',target.search_text,
    'override',(select fields from wp_person_field_overrides where person_id=pid),
    'tags',coalesce((select jsonb_agg(photo_key) from wp_photo_person_tags where person_id=other),'[]'),
    'photos',coalesce((select jsonb_agg(id) from wp_photos where person_id=other),'[]'),
    'albums',coalesce((select jsonb_agg(id) from wp_albums where person_id=other),'[]'),
    'scopes',coalesce((select jsonb_agg(scope_key) from wp_person_source_associations where owner_id=auth.uid() and person_id=other),'[]'),
    'follows',coalesce((select jsonb_agg(to_jsonb(f)) from wp_follows f where person_id in (pid,other)),'[]'));
  update wp_people set aliases=(select coalesce(jsonb_agg(distinct a),'[]') from
    jsonb_array_elements_text(target.aliases || source.aliases || to_jsonb(array[source.name_original,source.name_zh,source.name_en])) a
      where nullif(a,'') is not null), search_text=concat_ws(' | ',target.search_text,source.search_text)
    where id=pid returning * into target;
  update wp_people set merged_into=pid where id=other;
  update wp_photos set person_id=pid where person_id=other;
  update wp_albums set person_id=pid where person_id=other;
  update wp_person_source_associations set person_id=pid where owner_id=auth.uid() and person_id=other;
  delete from wp_follows where person_id=other and exists(select 1 from wp_follows where person_id=pid);
  update wp_follows set person_id=pid where person_id=other;
  merged := jsonb_build_object('aliases',target.aliases,'index',target.search_text,
    'override',(select fields from wp_person_field_overrides where person_id=pid),
    'tags',coalesce((select jsonb_agg(to_jsonb(t) order by t.photo_key) from wp_photo_person_tags t
      where photo_key in (select jsonb_array_elements_text(prior->'tags'))),'[]'),
    'follows',coalesce((select jsonb_agg(to_jsonb(f)) from wp_follows f where person_id in (pid,other)),'[]'));
  delete from wp_person_lookup_cache where person_id=pid;
  insert into wp_person_correction_history(person_id,kind,before_state,after_state)
    values(pid,'merge',prior,merged) returning id into result;
  return result;
end $$;

create function public.wp_undo_photo_people_merge(prior jsonb, merged jsonb)
returns void language plpgsql set search_path = public as $$
declare
  pid bigint := (prior->>'target')::bigint; other bigint := (prior->>'source')::bigint;
  target wp_people%rowtype; linked bigint; actual jsonb;
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  select * into target from wp_people where id=pid and merged_into is null for update;
  select merged_into into linked from wp_people where id=other for update;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.photo_key),'[]') into actual from wp_photo_person_tags t
    where photo_key in (select jsonb_array_elements_text(prior->'tags'));
  if target.id is null or linked is distinct from pid or target.aliases is distinct from merged->'aliases' or
     target.search_text is distinct from merged->>'index' or actual is distinct from merged->'tags' or
     coalesce((select fields from wp_person_field_overrides where person_id=pid),'null'::jsonb) is distinct from merged->'override' or
     (select count(*) from wp_photos where person_id=pid and id in (select jsonb_array_elements_text(prior->'photos')::bigint))
       <> jsonb_array_length(prior->'photos') or
     (select count(*) from wp_albums where person_id=pid and id in (select jsonb_array_elements_text(prior->'albums')::bigint))
       <> jsonb_array_length(prior->'albums') or
     (select count(*) from wp_person_source_associations where person_id=pid and owner_id=auth.uid()
       and scope_key in (select jsonb_array_elements_text(prior->'scopes'))) <> jsonb_array_length(prior->'scopes') or
     coalesce((select jsonb_agg(to_jsonb(f)) from wp_follows f where person_id in (pid,other)),'[]') is distinct from merged->'follows'
    then raise exception '合併後有新的異動，無法安全復原'; end if;
  update wp_people set merged_into=null where id=other;
  update wp_people set aliases=prior->'aliases',search_text=prior->>'index' where id=pid;
  update wp_photo_person_tags set person_id=other where photo_key in (select jsonb_array_elements_text(prior->'tags'));
  update wp_photos set person_id=other where id in (select jsonb_array_elements_text(prior->'photos')::bigint);
  update wp_albums set person_id=other where id in (select jsonb_array_elements_text(prior->'albums')::bigint);
  update wp_person_source_associations set person_id=other where owner_id=auth.uid() and scope_key in (select jsonb_array_elements_text(prior->'scopes'));
  delete from wp_follows where person_id in (pid,other);
  insert into wp_follows select * from jsonb_populate_recordset(null::wp_follows,prior->'follows');
  if prior->'override' = 'null'::jsonb then delete from wp_person_field_overrides where person_id=pid;
  else insert into wp_person_field_overrides(person_id,fields) values(pid,prior->'override')
    on conflict(person_id) do update set fields=excluded.fields,updated_at=now();
  end if;
  delete from wp_person_lookup_cache where person_id=pid;
end $$;
revoke execute on function public.wp_merge_photo_people(bigint,bigint), public.wp_undo_photo_people_merge(jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.wp_merge_photo_people(bigint,bigint) to authenticated;

create function public.wp_forget_person_scope(scope text) returns void language plpgsql security definer set search_path = public as $$
declare pid bigint;
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  delete from wp_person_source_associations a where a.owner_id=auth.uid() and a.scope_key=scope returning person_id into pid;
  if found then insert into wp_person_correction_history(person_id,kind,before_state,after_state)
    values(pid,'tags',jsonb_build_object('tags','[]'::jsonb,'scopePerson',pid),
       jsonb_build_object('tags','[]'::jsonb,'scope',scope,'scopePerson',null));
  end if;
end $$;
revoke execute on function public.wp_forget_person_scope(text) from public,anon;
grant execute on function public.wp_forget_person_scope(text) to authenticated;
create function public.wp_save_fictional_profile(rows jsonb, payload jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare fiction uuid; affected int; selected text[];
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows) not between 1 and 1000 then
    raise exception '照片數量不正確';
  end if;
  select array_agg(item->>'photo_key') into selected from jsonb_array_elements(rows) item;
  select fiction_id into fiction from wp_fictional_profiles where owner_id=auth.uid() and photo_key=selected[1];
  fiction := coalesce(fiction,gen_random_uuid());
  if exists(select from wp_fictional_profiles where owner_id=auth.uid() and photo_key=any(selected) and fiction_id<>fiction) then
    raise exception '部分照片已關聯其他虛構角色';
  end if;
  insert into wp_fictional_profiles(owner_id,photo_key,fiction_id,photo,settings)
    select auth.uid(),item->>'photo_key',fiction,coalesce(item->'photo','{}'),payload from jsonb_array_elements(rows) item
    on conflict(owner_id,photo_key) do update set photo=excluded.photo;
  update wp_fictional_profiles set settings=payload,updated_at=now() where owner_id=auth.uid() and fiction_id=fiction;
  get diagnostics affected = row_count;
  return affected;
end $$;

create function public.wp_person_related_count(photo_ref text, pid bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  return jsonb_build_object('confirmed',(select count(*) from (
    select photo_key from wp_photo_person_tags where person_id=pid
    union select 'canonical:' || canonical_key from wp_photos p where p.person_id=pid and p.person_confirmed
      and not exists(select from wp_photo_person_tags t where t.photo_key='canonical:' || p.canonical_key)
    ) matched),
    'fiction',(select count(*) from wp_fictional_profiles f where f.owner_id=auth.uid() and f.fiction_id=
      (select fiction_id from wp_fictional_profiles where owner_id=auth.uid() and photo_key=photo_ref)));
end
$$;
revoke execute on function public.wp_save_fictional_profile(jsonb,jsonb),public.wp_person_related_count(text,bigint) from public,anon;
grant execute on function public.wp_save_fictional_profile(jsonb,jsonb),public.wp_person_related_count(text,bigint) to authenticated;
commit;
