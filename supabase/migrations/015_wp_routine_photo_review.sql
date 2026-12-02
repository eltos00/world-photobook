begin;
create function public.wp_is_routine_photo_review(p public.wp_photos) returns boolean language sql stable as $$
  select p.review_state='queued'
    and p.review_reason in ('scenery','archive')
    and p.display_allowed
    and p.age_review in ('n/a','ok')
    and p.status in ('active','pending_analysis','low_quality')
    and not public.wp_is_nsfw_text(concat_ws(' ',p.title,p.description,p.tags::text,p.page_url))
    and not public.wp_minor_hint(concat_ws(' ',p.title,p.description,p.tags::text,p.page_url))
$$;

-- 分類完成後只將已符合展示與內容條件的例行分類移出人工作業。
create function public.wp_finalize_routine_photo_review() returns trigger language plpgsql as $$
begin
  if public.wp_is_routine_photo_review(new) then
    new.review_state := 'none';
  end if;
  return new;
end
$$;
create trigger wp_photos_finalize_routine_review
before insert or update of review_state, review_reason, display_allowed, tags, themes, title, description, age_review, person_id, status
on public.wp_photos for each row execute function public.wp_finalize_routine_photo_review();

update public.wp_photos set review_state='none' where public.wp_is_routine_photo_review(wp_photos);
commit;
