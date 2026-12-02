create table public.wp_person_research_tasks (
  subject text not null check (char_length(subject) between 3 and 80),
  field text not null check (field in ('name','birth','height','background','bust','under','waist','hip','cup')),
  state text not null default 'waiting' check (state in ('waiting','searching','found','missing','stopped')),
  attempted integer not null default 0,
  lease uuid,
  started_at timestamptz,
  result jsonb not null default '{}'::jsonb,
  primary key (subject, field)
);
alter table public.wp_person_research_tasks enable row level security;
revoke all on public.wp_person_research_tasks from anon, authenticated;
grant select on public.wp_person_research_tasks to authenticated;
grant all on public.wp_person_research_tasks to service_role;
create policy "擁有者可以讀取調查結果" on public.wp_person_research_tasks for select to authenticated using (public.wp_is_owner());

create function public.wp_claim_person_research(k text, f text, manual boolean, prior integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare token uuid := gen_random_uuid();
declare acquired uuid;
begin
  insert into wp_person_research_tasks(subject,field,state,lease,started_at) values(k,f,'searching',token,now())
  on conflict(subject,field) do update set state='searching', lease=token, started_at=now()
  where wp_person_research_tasks.attempted = prior
    and (wp_person_research_tasks.state in ('waiting','stopped') or manual
      or (wp_person_research_tasks.state='searching' and wp_person_research_tasks.started_at < now() - interval '90 seconds'))
    and (wp_person_research_tasks.state <> 'searching' or wp_person_research_tasks.started_at < now() - interval '90 seconds')
  returning lease into acquired;
  return acquired;
end $$;
revoke all on function public.wp_claim_person_research(text,text,boolean,integer) from public, anon, authenticated;
grant execute on function public.wp_claim_person_research(text,text,boolean,integer) to service_role;

create table public.wp_person_research_articles (
  subject text not null,
  url_key text not null check (char_length(url_key) <= 2000),
  status text not null default 'reading',
  evidence jsonb not null default '{}'::jsonb,
  primary key (subject,url_key)
);
alter table public.wp_person_research_articles enable row level security;
revoke all on public.wp_person_research_articles from anon, authenticated;
grant all on public.wp_person_research_articles to service_role;
