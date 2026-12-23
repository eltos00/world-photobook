update storage.buckets set allowed_mime_types=array['image/webp'] where id='wp-chapter-temp' and public=false;
alter policy wp_chapter_put on storage.objects with check (
  bucket_id='wp-chapter-temp' and (select public.wp_is_owner())
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9]{4}[.]webp$'
);
