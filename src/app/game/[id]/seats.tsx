import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase, heError } from '../../../lib/supabase';
import { useGame } from '../../../lib/useGame';
import { useGroupAvatars } from '../../../lib/avatars';
import { C } from '../../../lib/theme';
import { Screen, Txt, Btn, ErrorBar, Back, Loading, tap } from '../../../ui/kit';
import { Avatar } from '../../../ui/Avatar';

/** Fair shuffle (crypto random where the phone has it). */
function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  const rnd = (n: number) => {
    const c = globalThis.crypto as Crypto | undefined;
    if (c?.getRandomValues) { const b = new Uint32Array(1); c.getRandomValues(b); return b[0] % n; }
    return Math.floor(Math.random() * n);
  };
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Seat draw: who sits where, around the table. The banker can draw again before the game starts. */
export default function Seats() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const g = useGame(id);
  const avatars = useGroupAvatars(g.game?.group_id);
  const { width } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!g.loaded || !g.game) return <Loading />;
  const seats = g.seats; // sorted by seat_no
  const W = Math.min(width - 32, 420);
  const H = Math.round(W * 1.25);
  const SEAT = 74;
  const pos = (i: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(seats.length, 1);
    return { left: W / 2 + (W / 2 - SEAT / 2) * Math.cos(a) - SEAT / 2, top: H / 2 + (H / 2 - SEAT / 2) * Math.sin(a) - SEAT / 2 };
  };

  const again = async () => {
    tap();
    setBusy(true);
    setErr(null);
    const order = shuffle(seats.map(s => s.player_id));
    for (let i = 0; i < order.length; i++) {
      const { error } = await supabase.from('game_players').update({ seat_no: i + 1 }).eq('game_id', id).eq('player_id', order[i]);
      if (error) { setErr(heError(error)); break; }
    }
    await g.reload();
    setBusy(false);
  };

  return (
    <Screen footer={<Btn title="אישור · לשולחן" onPress={() => router.replace(`/game/${id}`)} />}>
      <Back label="לשולחן" to={`/game/${id}`} />
      <ErrorBar text={err} onClose={() => setErr(null)} />
      <Txt size={28} weight="display">הגרלת מקומות</Txt>
      <Txt muted size={14} style={{ marginBottom: 12 }}>{`${seats.length} שחקנים · מתחילים מלמעלה ועם כיוון השעון`}</Txt>
      <View style={{ width: W, height: H, alignSelf: 'center' }}>
        <View style={{ position: 'absolute', left: SEAT * 0.55, top: SEAT * 0.6, right: SEAT * 0.55, bottom: SEAT * 0.6, borderRadius: W, backgroundColor: '#5A3A26', borderWidth: 2, borderColor: '#1E1B2A' }} />
        <View style={{ position: 'absolute', left: SEAT * 0.55 + 12, top: SEAT * 0.6 + 12, right: SEAT * 0.55 + 12, bottom: SEAT * 0.6 + 12, borderRadius: W, backgroundColor: '#1F6B45', alignItems: 'center', justifyContent: 'center' }}>
          <Txt size={26} weight="display" color="#CFE8D8" style={{ opacity: 0.6 }}>דילר</Txt>
        </View>
        {seats.map((s, i) => (
          <View key={s.player_id} style={{ position: 'absolute', width: SEAT, alignItems: 'center', gap: 2, ...pos(i) }}>
            <Avatar avatar={avatars.get(s.player_id) ?? null} size={48} />
            <Txt size={13} weight="bold" numberOfLines={1} style={{ backgroundColor: C.bg, paddingHorizontal: 6, borderRadius: 6, maxWidth: SEAT + 10 }}>{s.display_name}</Txt>
            <Txt size={11} muted style={{ backgroundColor: C.bg, paddingHorizontal: 4, borderRadius: 4 }}>{`כיסא ${i + 1}`}</Txt>
          </View>
        ))}
      </View>
      {g.isBanker && <Btn kind="ghost" title="🎲 הגרל שוב" busy={busy} onPress={() => void again()} style={{ marginTop: 16 }} />}
    </Screen>
  );
}
