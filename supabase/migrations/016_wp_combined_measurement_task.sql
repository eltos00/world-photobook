alter table public.wp_person_research_tasks
  drop constraint wp_person_research_tasks_field_check,
  add constraint wp_person_research_tasks_field_check check (
    field in ('birth','height','name','background','bust','under','waist','hip','cup','measurements')
  );

-- 只讓新支援的公開主辦方人物頁重新解析。其他網站限制保留。
delete from public.wp_person_research_articles
where status = 'publisher_restricted'
  and url_key ~ '^events\.ettoday\.net/star-award2015/(m/)?lady\.php\?no=[0-9]{1,6}$';
