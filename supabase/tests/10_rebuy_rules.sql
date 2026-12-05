-- Tournament rebuy rules: window by level / minutes, cap 1..7 or none, banker override, add-on.
\set ON_ERROR_STOP 1
\pset pager off

reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000051', 'e-bank@x.com', '{"full_name":"בנקאי"}'),
 ('00000000-0000-0000-0000-000000000052', 'e-p@x.com',    '{"full_name":"שחקן"}');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', false);
insert into public.groups (id, name) values ('10000000-0000-0000-0000-000000000050', 'קבוצת ריבאי');
insert into public.group_invites (code, group_id) values ('REBUY00001', '10000000-0000-0000-0000-000000000050');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000052', false); select public.join_group('REBUY00001', 'שחקן');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', false);
select public.approve_member(id) from public.players where group_id = '10000000-0000-0000-0000-000000000050' and status = 'pending';

-- ---------- shape checks ----------
select test.fails($$insert into public.games (group_id, game_type, buy_in_ils, start_stack_chips, settlement_mode, rebuy_policy, rebuy_until_level, banker_profile_id)
  values ('10000000-0000-0000-0000-000000000050', 'cash', 100, 1000, 'ledger', 'until_level', 3, auth.uid())$$, 'rebuy_window', 'level window is for tournaments only');
select test.fails($$insert into public.games (group_id, game_type, buy_in_ils, start_stack_chips, payout_pct, rebuy_policy, banker_profile_id)
  values ('10000000-0000-0000-0000-000000000050', 'tournament', 100, 5000, array[100], 'until_level', auth.uid())$$, 'rebuy_window', 'level window needs a level');
select test.fails($$insert into public.games (group_id, game_type, buy_in_ils, start_stack_chips, settlement_mode, max_rebuys, banker_profile_id)
  values ('10000000-0000-0000-0000-000000000050', 'cash', 100, 1000, 'ledger', 0, auth.uid())$$, 'max_rebuys', 'zero rebuys is not a cap (use none)');

-- tournament: rebuys until end of level 2 (20 + 20 min), up to 2 per player, add-on 50 ILS
insert into public.games (id, group_id, name, game_type, buy_in_ils, start_stack_chips, payout_pct, rebuy_policy, rebuy_until_level, max_rebuys, addon_ils, addon_chips, banker_profile_id)
values ('20000000-0000-0000-0000-000000000051', '10000000-0000-0000-0000-000000000050', 'טורניר', 'tournament', 100, 5000, array[100], 'until_level', 2, 2, 50, 7500, auth.uid());
insert into public.blind_levels (game_id, level_no, small_blind, big_blind, duration_min) values
 ('20000000-0000-0000-0000-000000000051', 1, 25, 50, 20), ('20000000-0000-0000-0000-000000000051', 2, 50, 100, 20), ('20000000-0000-0000-0000-000000000051', 3, 100, 200, 20);
insert into public.game_players (game_id, player_id) select '20000000-0000-0000-0000-000000000051', id from public.players where group_id = '10000000-0000-0000-0000-000000000050';
insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'buy_in', 100 from public.players where group_id = '10000000-0000-0000-0000-000000000050';

-- clock not started: window open
insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100 from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050';
-- 30 minutes in (level 2): still open
reset role; update public.games set clock_anchor = now() - interval '30 minutes' where id = '20000000-0000-0000-0000-000000000051'; set role authenticated;
insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100 from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050';
select test.fails($$insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100 from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050'$$,
  'rebuy limit reached', 'third rebuy blocked by the cap of 2');
-- 45 minutes in (level 3): window closed for everyone
reset role; update public.games set clock_anchor = now() - interval '45 minutes' where id = '20000000-0000-0000-0000-000000000051'; set role authenticated;
select test.fails($$insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100 from public.players where display_name = 'בנקאי' and group_id = '10000000-0000-0000-0000-000000000050'$$,
  'rebuy window has closed', 'after level 2 the window is closed');
-- paused at minute 35: the clock is frozen inside level 2, so the window is open again
reset role; update public.games set clock_anchor = now() - interval '45 minutes', clock_paused_at = now() - interval '10 minutes' where id = '20000000-0000-0000-0000-000000000051'; set role authenticated;
select test.ok((select public.rebuy_window_open(g) from public.games g where id = '20000000-0000-0000-0000-000000000051'), 'a pause keeps the window where the clock stopped');
reset role; update public.games set clock_paused_at = null where id = '20000000-0000-0000-0000-000000000051'; set role authenticated;

-- banker override: allowed, and marked in the log
insert into public.ledger_entries (game_id, player_id, type, amount_ils, over_limit) select '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100, true from public.players where display_name = 'בנקאי' and group_id = '10000000-0000-0000-0000-000000000050';
select test.ok((select over_limit from public.ledger_entries where game_id = '20000000-0000-0000-0000-000000000051' and type = 'rebuy' order by created_at desc limit 1), 'override goes through and is marked');
-- a rebuy within the rules is never marked, even if the app asked
reset role; update public.games set clock_anchor = null where id = '20000000-0000-0000-0000-000000000051'; set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', false);
insert into public.ledger_entries (id, game_id, player_id, type, amount_ils, over_limit) select '30000000-0000-0000-0000-000000000059', '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100, true from public.players where display_name = 'בנקאי' and group_id = '10000000-0000-0000-0000-000000000050';
select test.ok((select not over_limit from public.ledger_entries where id = '30000000-0000-0000-0000-000000000059'), 'override flag only when a rule was actually broken');
-- a plain player still cannot write money at all
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000052', false);
select test.fails($$insert into public.ledger_entries (game_id, player_id, type, amount_ils, over_limit) select '20000000-0000-0000-0000-000000000051', id, 'rebuy', 100, true from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050'$$,
  '', 'only the banker writes, override or not');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', false);

-- ---------- add-on ----------
select test.fails($$insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'addon', 60 from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050'$$,
  'add-on is 50', 'add-on has a fixed price');
insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'addon', 50 from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050';
select test.fails($$insert into public.ledger_entries (game_id, player_id, type, amount_ils) select '20000000-0000-0000-0000-000000000051', id, 'addon', 50 from public.players where display_name = 'שחקן' and group_id = '10000000-0000-0000-0000-000000000050'$$,
  'one add-on per player', 'one add-on per player');
select test.ok((select total_in = 350 and rebuys = 2 from public.game_player_totals t join public.players p on p.id = t.player_id
                where t.game_id = '20000000-0000-0000-0000-000000000051' and p.display_name = 'שחקן'), 'add-on is money in, not a rebuy');

-- the prize pool counts the add-on (close_tournament sums buy-ins, rebuys and add-ons)
reset role;
select test.ok(pg_get_functiondef('public.close_tournament(uuid,uuid[],integer[],jsonb)'::regprocedure) like '%''buy_in'', ''rebuy'', ''addon''%', 'prize pool includes add-ons');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', false);

-- cash: no add-on, cap 3..7 still works, unlimited allowed
select test.fails($$insert into public.games (group_id, game_type, buy_in_ils, start_stack_chips, settlement_mode, addon_ils, addon_chips, banker_profile_id)
  values ('10000000-0000-0000-0000-000000000050', 'cash', 100, 1000, 'ledger', 50, 500, auth.uid())$$, 'addon', 'no add-on in cash');
reset role;
