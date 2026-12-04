create table if not exists public.wp_person_query_receipts (
  subject text not null,
  signature text not null,
  lease uuid not null default gen_random_uuid(),
  started_at timestamptz not null default now(),
  sent boolean not null default false,
  primary key(subject,signature)
);
alter table public.wp_person_query_receipts enable row level security;
revoke all on public.wp_person_query_receipts from public, anon, authenticated;
grant all on public.wp_person_query_receipts to service_role;

create or replace function public.wp_claim_person_query(k text, fingerprint text)
returns uuid language sql security invoker set search_path=public as $$
  insert into wp_person_query_receipts as existing(subject,signature) values(k,fingerprint)
  on conflict(subject,signature) do update set started_at=now(),sent=false,lease=gen_random_uuid()
  where existing.started_at < now() - case when existing.sent then interval '30 days' else interval '5 minutes' end
  returning lease
$$;
revoke all on function public.wp_claim_person_query(text,text) from public,anon,authenticated;
grant execute on function public.wp_claim_person_query(text,text) to service_role;
