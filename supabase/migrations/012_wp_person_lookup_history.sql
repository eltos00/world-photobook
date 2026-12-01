alter table public.wp_person_lookup_cache
  add column if not exists lookup_history jsonb not null default '[]'::jsonb;
