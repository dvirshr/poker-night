-- Tournament rebuy rules, add-on, banker override, seat draw.
--
-- Rebuy window (per game, copied from the group's previous game when a new one opens):
--   all_night | none | until_time (legacy) | until_level (end of level N) | until_minutes (N minutes of clock time)
-- Level and minute windows follow the blind clock (pauses included); before the clock starts the window is open.
-- Rebuys per player: 1..7, or null = no limit.
-- The banker may enter a rebuy that the rules block: the entry is stored with over_limit = true and shows in the log.
-- Add-on: one fixed-price buy per player in a tournament; part of the pot like a buy-in, not counted as a rebuy.

alter table public.games drop constraint if exists games_max_rebuys_check;
alter table public.games alter column max_rebuys drop not null;
alter table public.games add constraint games_max_rebuys_check check (max_rebuys is null or max_rebuys between 1 and 7);

alter table public.games drop constraint if exists games_rebuy_policy_check;
alter table public.games add constraint games_rebuy_policy_check
  check (rebuy_policy in ('all_night', 'until_time', 'until_level', 'until_minutes', 'none'));

alter table public.games
  add column if not exists rebuy_until_level integer,
  add column if not exists rebuy_until_min   integer,
  add column if not exists addon_ils         integer,
  add column if not exists addon_chips       integer,
  add column if not exists seat_draw         boolean not null default false;

alter table public.games drop constraint if exists games_rebuy_window_check;
alter table public.games add constraint games_rebuy_window_check check (
      (rebuy_policy <> 'until_level'   or (game_type = 'tournament' and rebuy_until_level is not null and rebuy_until_level between 1 and 50))
  and (rebuy_policy <> 'until_minutes' or (game_type = 'tournament' and rebuy_until_min is not null and rebuy_until_min between 5 and 600)));
alter table public.games drop constraint if exists games_addon_check;
alter table public.games add constraint games_addon_check check (
  (addon_ils is null and addon_chips is null)
  or (game_type = 'tournament' and addon_ils is not null and addon_chips is not null and addon_ils > 0 and addon_chips > 0));

alter table public.ledger_entries add column if not exists over_limit boolean not null default false;
alter table public.ledger_entries drop constraint if exists ledger_entries_type_check;
alter table public.ledger_entries add constraint ledger_entries_type_check
  check (type in ('buy_in', 'rebuy', 'addon', 'cash_out', 'reversal', 'adjustment'));
alter table public.ledger_entries drop constraint if exists amount_by_type;
alter table public.ledger_entries add constraint amount_by_type check (
     (type in ('buy_in', 'rebuy', 'addon') and amount_ils > 0)
  or (type = 'cash_out'   and amount_ils >= 0)
  or (type = 'adjustment' and amount_ils <> 0 and note is not null)
  or (type = 'reversal'));

-- Is the rebuy window still open? Same arithmetic as rebuyWindow() in the app.
create or replace function public.rebuy_window_open(g public.games)
returns boolean language sql stable security definer set search_path = public as $$
  select case g.rebuy_policy
    when 'none' then false
    when 'until_time' then now() <= g.rebuy_until
    when 'until_minutes' then
      g.clock_anchor is null
      or extract(epoch from (coalesce(g.clock_paused_at, now()) - g.clock_anchor)) < g.rebuy_until_min * 60
    when 'until_level' then
      g.clock_anchor is null
      or extract(epoch from (coalesce(g.clock_paused_at, now()) - g.clock_anchor))
         < (select coalesce(sum(duration_min), 0) * 60 from blind_levels where game_id = g.id and level_no <= g.rebuy_until_level)
    else true
  end;
$$;
grant execute on function public.rebuy_window_open(public.games) to authenticated;

create or replace function public.ledger_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  gm      games%rowtype;
  target  ledger_entries%rowtype;
  n       integer;
  expect  integer;
  blocked text;
begin
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  new.created_at := now();

  select * into gm from games where id = new.game_id;
  if not found then raise exception 'game not found'; end if;

  if gm.status = 'closed' then
    raise exception 'game is closed';
  end if;
  if not exists (select 1 from game_players where game_id = new.game_id and player_id = new.player_id) then
    raise exception 'player is not seated in this game';
  end if;

  if new.type = 'reversal' then
    select * into target from ledger_entries where id = new.reverses_entry_id;
    if not found or target.game_id <> new.game_id or target.player_id <> new.player_id then
      raise exception 'reversal must point to an entry of the same game and player';
    end if;
    if target.type = 'reversal' then
      raise exception 'a reversal cannot be reversed; enter the correct value instead';
    end if;
    new.amount_ils := target.amount_ils;
    new.chips_count := target.chips_count;
    return new;
  end if;

  if new.type in ('buy_in', 'rebuy', 'addon') and gm.status <> 'open' then
    raise exception 'no buy-ins once counting started';
  end if;

  if new.type = 'buy_in' then
    select count(*) into n from active_entries
     where game_id = new.game_id and player_id = new.player_id and type = 'buy_in';
    if n > 0 then raise exception 'player already bought in; use rebuy'; end if;
  end if;

  if new.type = 'rebuy' then
    select count(*) into n from active_entries
     where game_id = new.game_id and player_id = new.player_id and type = 'buy_in';
    if n = 0 then raise exception 'player must buy in before a rebuy'; end if;
    select count(*) into n from active_entries
     where game_id = new.game_id and player_id = new.player_id and type = 'rebuy';
    -- what the game's rules say; the banker may go past them, and the entry says so in the log
    if gm.rebuy_policy = 'none' then
      blocked := 'rebuys are not allowed in this game';
    elsif not public.rebuy_window_open(gm) then
      blocked := 'rebuy window has closed';
    elsif gm.max_rebuys is not null and n >= gm.max_rebuys then
      blocked := format('rebuy limit reached (%s)', gm.max_rebuys);
    end if;
    if blocked is not null and not coalesce(new.over_limit, false) then
      raise exception '%', blocked;
    end if;
    new.over_limit := blocked is not null;
  end if;

  if new.type = 'addon' then
    if gm.game_type <> 'tournament' or gm.addon_ils is null then
      raise exception 'this game has no add-on';
    end if;
    if new.amount_ils <> gm.addon_ils then
      raise exception 'add-on is % ILS', gm.addon_ils;
    end if;
    select count(*) into n from active_entries
     where game_id = new.game_id and player_id = new.player_id and type = 'buy_in';
    if n = 0 then raise exception 'player must buy in before an add-on'; end if;
    select count(*) into n from active_entries
     where game_id = new.game_id and player_id = new.player_id and type = 'addon';
    if n > 0 then raise exception 'one add-on per player'; end if;
  end if;

  if new.type <> 'rebuy' then new.over_limit := false; end if;

  if new.type = 'cash_out' then
    select count(*) into n from active_entries
     where game_id = new.game_id and player_id = new.player_id and type = 'cash_out';
    if n > 0 then raise exception 'player already counted; reverse the count first'; end if;
    if gm.game_type = 'cash' then
      if new.chips_count is null then
        raise exception 'cash game count needs chips_count';
      end if;
      expect := round(new.chips_count::numeric * gm.buy_in_ils / gm.start_stack_chips);
      if new.amount_ils <> expect then
        raise exception 'amount % does not match % chips (expected %)', new.amount_ils, new.chips_count, expect;
      end if;
    end if;
  end if;

  return new;
end $function$;

-- the add-on is money in, like a buy-in
create or replace view public.game_player_totals with (security_invoker = true) as
select gp.game_id,
       gp.player_id,
       p.display_name,
       gp.finish_place,
       coalesce(sum(e.amount_ils) filter (where e.type in ('buy_in', 'rebuy', 'addon')), 0)::int as total_in,
       count(e.id) filter (where e.type = 'rebuy')::int                                            as rebuys,
       coalesce(bool_or(e.type = 'cash_out'), false)                                               as counted,
       max(e.chips_count) filter (where e.type = 'cash_out')                                        as chips_count,
       coalesce(sum(e.amount_ils) filter (where e.type in ('cash_out', 'adjustment')), 0)::int     as total_out,
       (coalesce(sum(e.amount_ils) filter (where e.type in ('cash_out', 'adjustment')), 0)
        - coalesce(sum(e.amount_ils) filter (where e.type in ('buy_in', 'rebuy', 'addon')), 0))::int as net
from public.game_players gp
join public.players p on p.id = gp.player_id
left join public.active_entries e on e.game_id = gp.game_id and e.player_id = gp.player_id
group by gp.game_id, gp.player_id, p.display_name, gp.finish_place;

create or replace function public.close_tournament(p_game uuid, p_order uuid[], p_payout integer[], p_settlements jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  gm     games%rowtype;
  n      integer;
  pot    integer;
  prizes integer[];
  i      integer;
begin
  select * into gm from games where id = p_game for update;
  if not found then raise exception 'game not found'; end if;
  if gm.banker_profile_id <> auth.uid() then raise exception 'only the banker closes the game'; end if;
  if gm.status = 'closed' then raise exception 'game already closed'; end if;
  if gm.game_type <> 'tournament' then raise exception 'not a tournament'; end if;

  select count(*) into n from game_players where game_id = p_game;
  if coalesce(cardinality(p_order), 0) <> n
     or (select count(distinct x) from unnest(p_order) x) <> n
     or exists (select 1 from unnest(p_order) x
                where x not in (select player_id from game_players where game_id = p_game)) then
    raise exception 'finish order must list every player exactly once';
  end if;
  if p_payout is null or cardinality(p_payout) < 1 or cardinality(p_payout) > n
     or public.int_array_sum(p_payout) <> 100 or not (0 < all (p_payout)) then
    raise exception 'payout percentages must be positive, sum to 100 and not exceed the number of players';
  end if;
  if exists (select 1 from active_entries where game_id = p_game and type in ('cash_out', 'adjustment')) then
    raise exception 'tournament already has counts; reverse them first';
  end if;

  select coalesce(sum(amount_ils), 0)::int into pot
    from active_entries where game_id = p_game and type in ('buy_in', 'rebuy', 'addon');
  prizes := public.tournament_prizes(pot, p_payout);

  update games set payout_pct = p_payout where id = p_game;
  update game_players set finish_place = null where game_id = p_game;
  for i in 1..n loop
    update game_players set finish_place = i where game_id = p_game and player_id = p_order[i];
    insert into ledger_entries (game_id, player_id, type, amount_ils, note)
    values (p_game, p_order[i], 'cash_out', case when i <= cardinality(prizes) then prizes[i] else 0 end, 'מקום ' || i);
  end loop;

  perform public.close_game(p_game, p_settlements);
end $function$;
