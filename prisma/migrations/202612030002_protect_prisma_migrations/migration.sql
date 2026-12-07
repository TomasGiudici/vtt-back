BEGIN;

DO $$
BEGIN
  -- Prisma may replay migrations in a shadow database without this table.
  IF to_regclass('public._prisma_migrations') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public._prisma_migrations ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public._prisma_migrations FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM authenticated;
  END IF;
END
$$;

COMMIT;
