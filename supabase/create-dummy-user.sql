-- Ejecutar una vez en el SQL Editor de Supabase para la cuenta de prueba.
DO $$
DECLARE
  new_id uuid := gen_random_uuid();
  address text := 'dummy@gmail.com';
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = address AND deleted_at IS NULL) THEN
    RAISE NOTICE 'La cuenta de prueba ya existe.';
    RETURN;
  END IF;

  INSERT INTO auth.users
    (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
     raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token,
     email_change, email_change_token_new, created_at, updated_at)
  VALUES
    ('00000000-0000-0000-0000-000000000000', new_id, 'authenticated', 'authenticated',
     address, extensions.crypt('dummy123', extensions.gen_salt('bf')), now(),
     '{"provider":"email","providers":["email"]}', '{}', '', '', '', '', now(), now());

  INSERT INTO auth.identities
    (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  VALUES
    (gen_random_uuid(), new_id, new_id::text, 'email',
     jsonb_build_object('sub',new_id::text,'email',address,'email_verified',true), now(), now());
END $$;

