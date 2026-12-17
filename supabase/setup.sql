-- ============================================================
--  CORRIAMO – preparazione del database (da eseguire UNA volta)
--  Supabase → SQL Editor → New query → incolla tutto → Run
-- ============================================================

-- Le uscite: una riga per persona e per giorno
create table if not exists public.outings (
  family     text not null,
  person     text not null check (person in ('nicole','elisa')),
  day        date not null,
  kind       text check (kind in ('camminata','corsa')),
  minutes    int  check (minutes between 1 and 600),
  updated_at timestamptz not null default now(),
  primary key (family, person, day)
);

-- I telefoni che ricevono notifiche (uno per dispositivo)
create table if not exists public.push_subs (
  endpoint   text primary key,
  family     text not null,
  person     text not null check (person in ('nicole','elisa')),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- Registro delle notifiche già inviate (evita i doppioni)
create table if not exists public.notif_log (
  family text not null,
  person text not null,
  day    date not null,
  kind   text not null,
  primary key (family, person, day, kind)
);

-- SICUREZZA: nessuno può leggere o scrivere le tabelle direttamente.
-- L'unica porta d'ingresso sono le funzioni qui sotto, che richiedono il codice di famiglia.
alter table public.outings   enable row level security;
alter table public.push_subs enable row level security;
alter table public.notif_log enable row level security;
revoke all on public.outings, public.push_subs, public.notif_log from anon, authenticated;

create or replace function public._check_family(p_family text) returns void
language plpgsql immutable as $$
begin
  if p_family is null or p_family !~ '^[0-9a-f]{64}$' then
    raise exception 'codice non valido' using errcode = '22023';
  end if;
end $$;

create or replace function public.get_outings(p_family text)
returns table(person text, day date, kind text, minutes int)
language plpgsql security definer set search_path = public as $$
begin
  perform public._check_family(p_family);
  return query select o.person, o.day, o.kind, o.minutes from public.outings o where o.family = p_family;
end $$;

create or replace function public.set_outing(p_family text, p_person text, p_day date, p_kind text, p_minutes int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._check_family(p_family);
  insert into public.outings(family, person, day, kind, minutes)
  values (p_family, p_person, p_day, nullif(p_kind,''), p_minutes)
  on conflict (family, person, day)
  do update set kind = excluded.kind, minutes = excluded.minutes, updated_at = now();
end $$;

create or replace function public.remove_outing(p_family text, p_person text, p_day date)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._check_family(p_family);
  delete from public.outings where family = p_family and person = p_person and day = p_day;
end $$;

create or replace function public.save_sub(p_family text, p_person text, p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._check_family(p_family);
  insert into public.push_subs(endpoint, family, person, p256dh, auth)
  values (p_endpoint, p_family, p_person, p_p256dh, p_auth)
  on conflict (endpoint)
  do update set family = excluded.family, person = excluded.person, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create or replace function public.delete_sub(p_family text, p_endpoint text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._check_family(p_family);
  delete from public.push_subs where endpoint = p_endpoint and family = p_family;
end $$;

revoke all on function public._check_family(text) from public, anon, authenticated;
grant execute on function public.get_outings(text) to anon, authenticated;
grant execute on function public.set_outing(text, text, date, text, int) to anon, authenticated;
grant execute on function public.remove_outing(text, text, date) to anon, authenticated;
grant execute on function public.save_sub(text, text, text, text, text) to anon, authenticated;
grant execute on function public.delete_sub(text, text) to anon, authenticated;

-- Permessi per la funzione di invio notifiche (usa il ruolo interno "service_role").
-- Nei progetti Supabase più recenti le tabelle nuove non li ricevono in automatico.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.outings, public.push_subs, public.notif_log to service_role;
