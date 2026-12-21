-- Minimal stand-in for the Supabase platform schemas so migrations and
-- tests run on plain PostgreSQL. NOT used in production (Supabase provides these).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists extensions;
create schema if not exists auth;
grant usage on schema extensions to public;
create table if not exists auth.users (
  id uuid primary key, email text unique, raw_user_meta_data jsonb default '{}', email_confirmed_at timestamptz,
  created_at timestamptz default now());
create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz default now(), updated_at timestamptz default now(), user_agent text, ip inet, aal text);
create table if not exists auth.refresh_tokens (id bigserial primary key, user_id varchar(255), token text);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema auth to authenticated, service_role, anon;
grant execute on all functions in schema auth to authenticated, service_role, anon;
