-- Accounts, stored dailies, attempts and leaderboards.
--
-- The browser can never write a score. Moves go through the `play` Edge Function, which uses the
-- service role. Grants are explicit because Supabase is phasing out automatic ones.

-- ------------------------------------------------------------------ tables

-- Display names. Players choose one; their Google name and email are never shown.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));

-- Every daily ever generated, answers included. No access for players.
create table public.dailies (
  game text not null check (game in ('highroll', 'tftordle')),
  date date not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  primary key (game, date)
);

create table public.attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  game text not null,
  date date not null,
  state jsonb not null,
  version int not null default 0,
  -- Started while the day was live. Archive plays are saved but don't count.
  ranked boolean not null,
  score int,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (user_id, game, date),
  foreign key (game, date) references public.dailies (game, date)
);
create index attempts_leaderboard on public.attempts (game, date) include (user_id, score)
  where ranked and finished_at is not null;

-- Once a day has opened anywhere on Earth its puzzles are history: they can't change or disappear.
create function public.freeze_past_dailies() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.date <= ((now() at time zone 'utc') + interval '14 hours')::date then
    raise exception 'The % daily for % has already opened and cannot be changed', old.game, old.date;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger dailies_frozen before update or delete on public.dailies
  for each row execute function public.freeze_past_dailies();

-- ------------------------------------------------------------------ access

alter table public.profiles enable row level security;
alter table public.dailies enable row level security;
alter table public.attempts enable row level security;

create policy "read own profile" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "read own attempts" on public.attempts for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.profiles, public.dailies, public.attempts from anon, authenticated;
grant select on public.profiles, public.attempts to authenticated;
grant select, insert, update, delete on public.profiles, public.dailies, public.attempts to service_role;

-- ------------------------------------------------------------------ functions

create function public.set_username(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to choose a username.';
  end if;
  if p_username is null or p_username !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'Use 3 to 20 letters, numbers or underscores.';
  end if;
  insert into public.profiles (user_id, username) values (auth.uid(), p_username)
    on conflict (user_id) do update set username = excluded.username;
  return p_username;
exception when unique_violation then
  raise exception 'That username is taken.';
end $$;

-- Deletes the caller's account; their profile and attempts go with it.
create function public.delete_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

-- Top 100 plus the caller's own row. Ties share a rank.
create function public.leaderboard(p_game text, p_period text, p_date date)
returns table (rank bigint, username text, score bigint, days bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  with ranked as (
    select
      rank() over (order by sum(a.score) desc) as rank,
      row_number() over (order by sum(a.score) desc, lower(p.username)) as place,
      p.username,
      sum(a.score) as score,
      count(*) as days,
      p.user_id is not distinct from auth.uid() as is_me
    from public.attempts a
    join public.profiles p on p.user_id = a.user_id
    where a.game = p_game
      and a.ranked and a.finished_at is not null
      and a.date <= p_date
      and a.date >= case p_period
        when 'day' then p_date
        when 'week' then p_date - 6
        when 'month' then p_date - 29
        when 'all' then date '2000-01-01'
      end
    group by p.user_id, p.username
  )
  select r.rank, r.username, r.score, r.days, r.is_me
  from ranked r where r.place <= 100 or r.is_me
  order by r.place;
$$;

-- How everyone (guests too) did on one day, and the share of other players the caller beat.
create function public.day_summary(p_game text, p_date date)
returns table (players bigint, average numeric, beat_percent int)
language sql stable security definer set search_path = '' as $$
  with scores as (
    select user_id, score from public.attempts
    where game = p_game and date = p_date and ranked and finished_at is not null
  ), me as (select score from scores where user_id = auth.uid())
  select
    count(*),
    round(avg(s.score), 1),
    case when count(*) > 1 and exists (select 1 from me) then
      round(100.0 * count(*) filter (where s.score < (select score from me)) / (count(*) - 1))::int
    end
  from scores s;
$$;

revoke all on function public.freeze_past_dailies() from public, anon, authenticated;
revoke all on function public.set_username(text), public.delete_account() from public, anon;
revoke all on function public.leaderboard(text, text, date), public.day_summary(text, date) from public;
grant execute on function public.set_username(text), public.delete_account() to authenticated;
grant execute on function public.leaderboard(text, text, date), public.day_summary(text, date) to anon, authenticated;
