import { useEffect, useRef, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { useGame } from '../../../lib/useGame';
import { useClock, clockActions } from '../../../lib/useClock';
import { useGroupAvatars } from '../../../lib/avatars';
import { mmss, rebuyWindowOpen } from '../../../core/clock';
import { tournamentPrizes } from '../../../core/settle';
import { C, blinds, ils } from '../../../lib/theme';
import { Txt, Num, Loading } from '../../../ui/kit';
import { Avatar } from '../../../ui/Avatar';
import { cue } from '../../../lib/cue';

/**
 * Big-screen blind clock, for a TV or laptop next to the table (landscape).
 * Read-only for everyone; the banker also gets pause / next level.
 */
export default function TvClock() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const g = useGame(id);
  const c = useClock(g.game, g.levels);
  const avatars = useGroupAvatars(g.game?.group_id);
  const { width, height } = useWindowDimensions();
  const [sound, setSound] = useState(true);
  // level changed while on screen: beep (not on first render, not while paused)
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (!g.loaded) return;
    if (!c.started || c.paused) { prev.current = c.idx; return; }
    if (sound && prev.current != null && prev.current !== c.idx) cue();
    prev.current = c.idx;
  }, [c.idx, c.started, c.paused, g.loaded, sound]);

  if (!g.loaded || !g.game) return <Loading />;
  const game = g.game;
  const act = clockActions(game, g.levels, m => g.setError(m), () => void g.reload());
  const u = Math.max(0.5, Math.min(width / 1280, height / 720)); // scale from a 1280 x 720 design
  const side = width >= height; // landscape: side panel; portrait: stacked
  const pct = c.levelMs ? 1 - c.remainingMs / c.levelMs : 0;
  const warn = c.started && !c.paused && c.remainingMs <= 60_000 && !c.over;
  const alive = g.seats.filter(s => !s.eliminated_at);
  const out = g.seats.filter(s => s.eliminated_at);
  const split = game.payout_pct ?? [100];
  const prizes = split.length <= Math.max(g.seats.length, 1) ? [...tournamentPrizes(g.pot, split, split.map((_, i) => String(i))).values()] : [];
  const open = rebuyWindowOpen(game, g.levels, game.clock_anchor ? Date.parse(game.clock_anchor) : null, game.clock_paused_at ? Date.parse(game.clock_paused_at) : null, Date.now());
  const rebuyText = game.rebuy_policy === 'all_night' ? null
    : game.rebuy_policy === 'none' ? 'בלי ריבאיים'
    : open ? (game.rebuy_policy === 'until_level' ? `ריבאי פתוח עד סוף רמה ${game.rebuy_until_level}` : `ריבאי פתוח ב-${game.rebuy_until_min} הדקות הראשונות`)
    : game.addon_ils ? 'הריבאי נסגר · זמן תוספת' : 'הריבאי נסגר';
  const box = { backgroundColor: C.surf, borderRadius: 18 * u, borderWidth: 1, borderColor: C.line, padding: 18 * u, gap: 10 * u } as const;

  const main = (
    <View style={{ flex: 1, gap: 16 * u }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Pressable onPress={() => router.replace(`/game/${id}/clock`)} accessibilityRole="button" accessibilityLabel="יציאה ממסך גדול">
          <Txt size={26 * u} weight="display" color={C.acc}>{game.name}</Txt>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 10 * u, alignItems: 'center' }}>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: sound }} accessibilityLabel="צליל במעבר רמה"
            onPress={() => { setSound(!sound); if (!sound) cue(); }}
            style={{ minHeight: 44, paddingHorizontal: 14 * u, borderRadius: 999, borderWidth: 1.5, borderColor: C.line, justifyContent: 'center' }}>
            <Txt size={18 * u}>{sound ? '🔔 צליל' : '🔕 שקט'}</Txt>
          </Pressable>
          <View style={{ backgroundColor: C.raised, borderRadius: 999, paddingHorizontal: 18 * u, paddingVertical: 8 * u }}>
            <Txt size={20 * u} weight="bold">{`רמה ${c.idx + 1} מתוך ${g.levels.length}`}</Txt>
          </View>
        </View>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 * u, backgroundColor: '#17261F', borderRadius: 28 * u, borderWidth: 1, borderColor: C.line, paddingVertical: 12 * u }}>
        <Txt size={22 * u} muted>בליינדים</Txt>
        <Num weight="black" size={110 * u} center>{c.level ? blinds(c.level.small_blind, c.level.big_blind) : '—'}</Num>
        <Num weight="black" size={150 * u} center color={c.paused || !c.started ? C.muted : warn ? C.neg : C.acc}>{c.over ? 'סוף' : mmss(c.remainingMs)}</Num>
        <Txt size={20 * u} muted center>{!c.started ? 'השעון עוד לא הופעל' : c.paused ? '⏸ השעון עצור' : c.over ? 'נגמרו הרמות' : 'עד עליית הבליינדים'}</Txt>
      </View>
      <View style={{ height: 14 * u, borderRadius: 7 * u, backgroundColor: C.raised, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(pct * 100)}%`, height: 14 * u, backgroundColor: warn ? C.neg : C.acc }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt size={22 * u}>{c.next ? `הבא: ${blinds(c.next.small_blind, c.next.big_blind)}` : 'רמה אחרונה'}</Txt>
        {g.isBanker && !c.over && (
          <View style={{ flexDirection: 'row', gap: 10 * u }}>
            <Pressable accessibilityRole="button" accessibilityLabel="לרמה הבאה" onPress={() => void act.next()}
              style={{ minHeight: 48, paddingHorizontal: 20 * u, borderRadius: 14 * u, borderWidth: 1.5, borderColor: C.line, justifyContent: 'center' }}>
              <Txt size={18 * u} weight="bold">⏭ רמה הבאה</Txt>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void (!c.started ? act.start() : c.paused ? act.resume() : act.pause())}
              style={{ minHeight: 48, paddingHorizontal: 24 * u, borderRadius: 14 * u, backgroundColor: C.acc, justifyContent: 'center' }}>
              <Txt size={18 * u} weight="bold" color={C.accInk}>{!c.started ? '▶ התחלה' : c.paused ? '▶ המשך' : '⏸ עצירה'}</Txt>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );

  const panel = (
    <View style={{ width: side ? 360 * u : '100%', gap: 16 * u }}>
      <View style={box}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size={22 * u} weight="display">נשארו בטורניר</Txt>
          <Num size={22 * u} weight="black" color={C.acc}>{`${alive.length} / ${g.seats.length}`}</Num>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 * u }}>
          {[...alive, ...out].map(s => (
            <View key={s.player_id} style={{ width: 58 * u, alignItems: 'center', gap: 2, opacity: s.eliminated_at ? 0.3 : 1 }}>
              <Avatar avatar={avatars.get(s.player_id) ?? null} size={46 * u} />
              <Txt size={13 * u} weight="bold" numberOfLines={1}>{s.display_name}</Txt>
            </View>
          ))}
        </View>
      </View>
      <View style={box}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size={22 * u} weight="display">קופה</Txt>
          <Num size={22 * u} weight="black">{ils(g.pot)}</Num>
        </View>
        {prizes.map((p, i) => (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt size={19 * u}>{`מקום ${i + 1}`}</Txt>
            <Num size={19 * u} weight="bold">{ils(p)}</Num>
          </View>
        ))}
      </View>
      {rebuyText && (
        <View style={{ alignSelf: 'center', backgroundColor: open ? C.surf : '#3A2A2A', borderRadius: 999, paddingHorizontal: 16 * u, paddingVertical: 7 * u }}>
          <Txt size={17 * u} weight="bold" color={open ? C.text : '#FFB3A8'}>{rebuyText}</Txt>
        </View>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, padding: 28 * u, flexDirection: side ? 'row' : 'column', gap: 24 * u }}>
      {main}
      {panel}
    </View>
  );
}
