import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { titles, type Night, type Transfer } from '../core/stats';

/** All closed nights of a group, for titles, player cards and the monthly summary. */
export function useGroupStats(groupId: string) {
  const [nights, setNights] = useState<Night[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [loaded, setLoaded] = useState(false); // true once the server answered (titles are real, not empty-by-default)

  const load = useCallback(async () => {
    const g = await supabase.from('games').select('id, played_on, closed_at, game_type').eq('group_id', groupId).eq('status', 'closed');
    if (g.error) return; // offline: keep what we have
    const games = (g.data ?? []) as { id: string; played_on: string; closed_at: string | null; game_type: 'cash' | 'tournament' }[];
    if (!games.length) {
      setNights([]);
      setTransfers([]);
      setLoaded(true);
      return;
    }
    const ids = games.map(x => x.id);
    const [t, s] = await Promise.all([
      supabase.from('game_player_totals').select('game_id, player_id, display_name, total_in, rebuys, net, finish_place').in('game_id', ids),
      supabase.from('settlements').select('game_id, from_player_id, to_player_id, amount_ils').in('game_id', ids),
    ]);
    const meta = new Map(games.map(x => [x.id, x]));
    setNights(
      ((t.data ?? []) as any[]).map(r => ({
        gameId: r.game_id,
        playedOn: meta.get(r.game_id)!.played_on,
        closedAt: meta.get(r.game_id)!.closed_at,
        playerId: r.player_id,
        name: r.display_name,
        totalIn: r.total_in,
        rebuys: r.rebuys,
        net: r.net,
        gameType: meta.get(r.game_id)!.game_type,
        place: r.finish_place ?? null,
      })),
    );
    setTransfers(((s.data ?? []) as any[]).map(r => ({ gameId: r.game_id, fromPlayerId: r.from_player_id, toPlayerId: r.to_player_id, amountIls: r.amount_ils })));
    setLoaded(!t.error);
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const titleMap = useMemo(() => titles(nights), [nights]);
  return { nights, transfers, titles: titleMap, loaded, reload: load };
}

export const titleBadges = (list: { emoji: string }[] | undefined) => (list ?? []).map(t => t.emoji).join(' ');
