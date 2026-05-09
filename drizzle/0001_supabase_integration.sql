-- 0001_supabase_integration.sql
-- Wires public.profiles to auth.users, auto-creates profiles on signup,
-- and enables RLS as defense-in-depth (app connects as `postgres`, which bypasses RLS).

-- 1) Cross-schema FK: profiles.id -> auth.users.id
ALTER TABLE "profiles"
  ADD CONSTRAINT "profiles_id_auth_users_fk"
  FOREIGN KEY ("id") REFERENCES "auth"."users"("id")
  ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint

-- 2) Trigger: auto-create profile row when auth.users row is inserted.
--    SECURITY DEFINER so the trigger can write into public.profiles even though
--    auth.users INSERTs are performed by supabase_auth_admin.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email)
  VALUES (NEW.id, NEW.email);
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
--> statement-breakpoint

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
--> statement-breakpoint

-- 3) Enable RLS on every public table.
--    No policies = deny all for anon/authenticated. App access via the `postgres` role
--    (used by the Supabase pooler) bypasses RLS and keeps working.
ALTER TABLE "profiles"          ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "addresses"         ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "photos"            ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "books"             ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "book_photos"       ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "orders"            ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "fulfillment_jobs"  ENABLE ROW LEVEL SECURITY;
