-- Heat It app: run this once in Supabase -> SQL Editor -> New query -> Run.

-- 1. Everything the app saves (customers, jobs, records, quotes, invoices, forms,
--    contacts, reminders, manuals, settings) lives in this one table.
create table if not exists public.app_records (
  col        text        not null,
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);

-- 2. Only these email addresses can see or change anything.
create table if not exists public.allowed_users (
  email text primary key
);
-- >>> Put your own login email here (add a line per person who should get in):
insert into public.allowed_users (email) values ('info@heatitgasservicesltd.com')
  on conflict do nothing;

-- 3. Lock it down: no access unless signed in AND on the list above.
alter table public.app_records   enable row level security;
alter table public.allowed_users enable row level security;

create or replace function public.is_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.allowed_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

drop policy if exists "allowed users only" on public.app_records;
create policy "allowed users only" on public.app_records
  for all to authenticated
  using (public.is_allowed())
  with check (public.is_allowed());

-- allowed_users has no policies, so the app can't read or change it.

-- 4. Live updates between phones.
do $$ begin
  alter publication supabase_realtime add table public.app_records;
exception when duplicate_object then null; end $$;

-- Added on setup: only approved emails can create an account, and they're confirmed straight away.
create or replace function public.gate_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.allowed_users where lower(email) = lower(new.email)) then
    raise exception 'This email is not allowed to use the Heat It app';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;
drop trigger if exists gate_signup on auth.users;
create trigger gate_signup before insert on auth.users for each row execute function public.gate_signup();

-- Website booking requests log (written only by the booking function).
create table if not exists public.booking_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(), ip text, payload jsonb);
alter table public.booking_log enable row level security;
