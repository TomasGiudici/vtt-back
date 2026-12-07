-- Ejecutar en el SQL Editor de Supabase. Repetir es seguro.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('character-images', 'character-images', false, 5242880, ARRAY['image/webp']),
  ('character-sheets', 'character-sheets', false, 10485760, ARRAY['application/pdf']),
  ('battle-maps', 'battle-maps', false, 20971520, ARRAY['image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "cielo_gris_backend_only" ON storage.objects;
CREATE POLICY "cielo_gris_backend_only" ON storage.objects AS RESTRICTIVE
  FOR ALL TO anon, authenticated
  USING (bucket_id NOT IN ('character-images', 'character-sheets', 'battle-maps'))
  WITH CHECK (bucket_id NOT IN ('character-images', 'character-sheets', 'battle-maps'));

COMMIT;
