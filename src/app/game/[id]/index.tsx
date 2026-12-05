import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { supabase, heError } from '../../../lib/supabase';
import { enqueue } from '../../../lib/queue';
import { useKeyboardInset } from '../../../lib/useKeyboardInset';
import { useGame, type Row as Entry } from '../../../lib/useGame';
import { chipsToIls } from '../../../core/settle';
import { C, ils, grp, grpInput, ungrp, THEMES, type ThemeKey } from '../../../lib/theme';
import { Screen, Txt, Num, Btn, Card, Field, ErrorBar, LivePill, Badge, Row, Back, Loading, tap, ConfirmBtn, fitSize, keep } from '../../../ui/kit';
import { rebuyWindowOpen, rebuyRuleText, rebuyCloseMs } from '../../../core/clock';
import { useGroupAvatars } from '../../../lib/avatars';
import { Avatar } from '../../../ui/Avatar';
import { ClockBar } from '../../../ui/tournament';
import { DealerDraw } from '../../../ui/DealerDraw';
import { TableArt, TableSwatch } from '../../../ui/TableArt';
import { useAlertPref, useBlindAlertsSync } from '../../../lib/useClock';
import { tournamentPrizes } from '../../../core/settle';

const SEAT_W = 92;
const SEAT_H = 58;

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'עכשיו' : m < 60 ? `לפני ${m} דק׳` : `לפני ${Math.floor(m / 60)} שע׳`;
}
const typeLabel: Record<Entry['type'], string> = { buy_in: 'כניסה', rebuy: 'כניסה חוזרת', addon: 'תוספת', cash_out: 'ספירה', reversal: 'ביטול', adjustment: 'איזון' };

function KeepAwake() {
  useKeepAwake();
  return null;
}

export default function Table() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const g = useGame(id);
  const avatars = useGroupAvatars(g.game?.group_id);
  const [width, setWidth] = useState(0);
  const [sheet, setSheet] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [handing, setHanding] = useState(false);
  const [styling, setStyling] = useState(false);
  const [hostPick, setHostPick] = useState(false);
  const alerts = useAlertPref(id, g.isBanker);
  useBlindAlertsSync(g.game, g.levels, alerts.on);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick(x => x + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const game = g.game;
  useEffect(() => {
    if (!game) return;
    if (game.status === 'closed') router.replace(`/game/${id}/summary`);
  }, [game, id]);

  const last = useMemo(() => {
    const reversed = new Set(g.rows.filter(r => r.type === 'reversal').map(r => r.reverses_entry_id));
    return [...g.rows].reverse().find(r => (r.type === 'rebuy' || r.type === 'buy_in') && !reversed.has(r.id));
  }, [g.rows]);

  if (!g.loaded || !game) return <Loading />;
  if (game.status === 'cancelled') {
    return (
      <Screen>
        <Back label="לקבוצה" to={`/group/${game.group_id}`} />
        <Card style={{ gap: 8, marginTop: 12 }}>
          <Txt size={22} weight="black">{`${game.name} · בוטל`}</Txt>
          <Txt muted size={14}>הערב בוטל ולא נספר בליגה ובסטטיסטיקות. כל הרישומים נשמרו ביומן.</Txt>
          <Btn small kind="ghost" title="📜 יומן הערב" onPress={() => router.push(`/game/${id}/log`)} />
        </Card>
      </Screen>
    );
  }

  const nameOf = (pid: string) => g.seats.find(s => s.player_id === pid)?.display_name ?? '';
  const tot = (pid: string) => g.totals.find(t => t.playerId === pid)!;
  const n = g.seats.length;
  const oval = n <= 10 && width > 0;
  const W = width;
  const H = Math.round(W * 1.2);
  const pos = (i: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const rx = W / 2 - SEAT_W / 2 - 2;
    const ry = H / 2 - SEAT_H / 2 - 2;
    return { left: W / 2 + rx * Math.cos(a) - SEAT_W / 2, top: H / 2 + ry * Math.sin(a) - SEAT_H / 2 };
  };
  const rail = { x: Math.round(W * 0.2), y: Math.round(H * 0.1), w: Math.round(W * 0.6), h: Math.round(H * 0.8) };
  const inner = Math.min(rail.w - 32, W - 2 * SEAT_W - 8); // felt text never runs under the side seats
  const me = g.mySeat ? tot(g.mySeat.player_id) : null;
  const rebuysLeft = (pid: string) => (game.rebuy_policy === 'none' ? 0 : game.max_rebuys == null ? Infinity : game.max_rebuys - tot(pid).rebuys);
  const windowOpen = rebuyWindowOpen(game, g.levels, game.clock_anchor ? Date.parse(game.clock_anchor) : null, game.clock_paused_at ? Date.parse(game.clock_paused_at) : null, Date.now());
  /** Why the rules stop this player's rebuy right now (null = allowed). The banker may still go past it. */
  const rebuyBlocked = (pid: string): string | null =>
    game.rebuy_policy === 'none' ? 'בערב הזה אין ריבאיים'
      : !windowOpen ? 'חלון הריבאי נסגר'
      : rebuysLeft(pid) <= 0 ? 'הגיע למקסימום הריבאיים'
      : null;
  const hasAddon = (pid: string) => {
    const reversed = new Set(g.rows.filter(r => r.type === 'reversal').map(r => r.reverses_entry_id));
    return g.rows.some(r => r.player_id === pid && r.type === 'addon' && !reversed.has(r.id));
  };

  const seatCard = (pid: string, style: object) => {
    const s = g.seats.find(x => x.player_id === pid)!;
    const t = tot(pid);
    const mine = g.mySeat?.player_id === pid;
    const isBankerSeat = s.profile_id === game.banker_profile_id;
    const gone = t.counted || out(pid);
    return (
      <Pressable
        key={pid}
        disabled={!g.isBanker}
        onPress={() => { tap(); setSheet(pid); }}
        accessibilityLabel={`${s.display_name}, ${ils(t.totalIn)}`}
        style={[{ width: SEAT_W, height: SEAT_H, borderRadius: 14, backgroundColor: mine ? C.raised : C.surf, borderWidth: mine ? 2.5 : 1.5, borderColor: mine ? C.acc : C.line, alignItems: 'center', justifyContent: 'center', gap: 2, opacity: gone ? 0.55 : 1, borderStyle: gone ? 'dashed' : 'solid' }, style]}
      >
        <Row style={{ gap: 4, maxWidth: SEAT_W - 8 }}>
          <Avatar avatar={avatars.get(pid) ?? null} size={22} />
          <Txt weight="bold" size={14} numberOfLines={1} style={{ flexShrink: 1 }}>{s.display_name}</Txt>
          {t.rebuys > 0 && <Badge text={`×${t.rebuys + 1}`} />}
        </Row>
        <Row style={{ gap: 4 }}>
          <Num muted size={12}>{out(pid) ? 'בחוץ' : t.counted ? `יצא · ${ils(t.totalOut)}` : ils(t.totalIn)}</Num>
          {mine && <Badge solid text="אני" />}
          {!mine && isBankerSeat && <Badge text="בנקאי" />}
        </Row>
      </Pressable>
    );
  };

  const counting = game.status === 'counting';
  const tour = game.game_type === 'tournament';
  const out = (pid: string) => tour && !!g.seats.find(s => s.player_id === pid)?.eliminated_at;
  const alive = g.seats.filter(s => !s.eliminated_at).length;
  const split = game.payout_pct ?? [100];
  const prizes = tour && split.length <= Math.max(n, 1) ? [...tournamentPrizes(g.pot, split, split.map((_, i) => String(i))).values()] : [];
  const setOut = async (pid: string, v: boolean) => {
    const { error } = await supabase.from('game_players').update({ eliminated_at: v ? new Date().toISOString() : null }).eq('game_id', id).eq('player_id', pid);
    if (error) return g.setError(heError(error));
    setSheet(null);
    void g.reload();
  };

  return (
    <Screen
      footer={
        g.isBanker ? (
          tour ? (
            <Row>
              <Btn title="+ שחקן" kind="ghost" style={{ flex: 1 }} onPress={() => setAdding(true)} />
              <Btn title="🏆 סיום הטורניר" kind={alive <= 1 ? 'primary' : 'ghost'} style={{ flex: 2 }} disabled={g.unsynced > 0} onPress={() => router.push(`/game/${id}/finish`)} />
            </Row>
          ) : counting ? (
            <Btn title="להמשך הספירה" onPress={() => router.push(`/game/${id}/count`)} />
          ) : (
            <Row>
              <Btn title="+ שחקן" kind="ghost" style={{ flex: 1 }} onPress={() => setAdding(true)} />
              <Btn
                title="סוגרים חשבון"
                style={{ flex: 2 }}
                disabled={g.unsynced > 0}
                onPress={async () => {
                  const { error } = await supabase.from('games').update({ status: 'counting' }).eq('id', id);
                  if (error) return g.setError(heError(error));
                  router.push(`/game/${id}/count`);
                }}
              />
            </Row>
          )
        ) : tour ? (
          <Btn title="⏱ שעון הבליינדים" kind="ghost" onPress={() => router.push(`/game/${id}/clock`)} />
        ) : counting ? (
          <Btn title="לצפייה בספירה" kind="ghost" onPress={() => router.push(`/game/${id}/count`)} />
        ) : undefined
      }
    >
      {g.isBanker && <KeepAwake />}
      <Back label="הקבוצה" to={`/group/${game.group_id}`} />
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Txt size={24} weight="display" style={{ lineHeight: 30 }}>{game.name}</Txt>
          <Txt muted size={13}>
            {[tour ? '🏆 טורניר' : null, game.settlement_mode === 'cash_on_table' ? 'מזומן על השולחן' : 'רישום בביט', `כניסה ${ils(game.buy_in_ils)}`,
              tour ? rebuyRuleText(game) : game.rebuy_policy === 'none' ? 'בלי ריבאיים' : `עד ${game.max_rebuys} ריבאיים`,
              tour && game.addon_ils ? `תוספת ${ils(game.addon_ils)}` : null].filter((x): x is string => !!x).map(keep).join(' · ')}
          </Txt>
          {(g.hostName || ((g.isBanker || g.isAdmin) && game.status !== 'closed')) && (
            <Pressable disabled={!(g.isBanker || g.isAdmin) || game.status === 'closed'} onPress={() => setHostPick(true)}>
              <Txt size={13} color={g.hostName ? C.text : C.muted}>{g.hostName ? `🏠 אצל ${g.hostName}${g.isBanker || g.isAdmin ? ' ✎' : ''}` : '🏠 מארח: לא נקבע ✎'}</Txt>
            </Pressable>
          )}
          <Txt muted size={13}>{g.isBanker ? 'אתה הבנקאי' : `צפייה · בנקאי: ${g.seats.find(s => s.profile_id === game.banker_profile_id)?.display_name ?? '—'}`}</Txt>
        </View>
        <LivePill live={g.live} unsynced={g.unsynced} onRefresh={g.reload} />
      </Row>
      <ErrorBar text={g.error ? heError({ message: g.error }) : null} onClose={() => g.setError(null)} />
      <DealerDraw gameId={id} draws={g.draws} seats={g.seats} isBanker={g.isBanker} open={game.status === 'open'} onError={m => g.setError(m)} onDrawn={() => void g.reload()} />
      {tour && <ClockBar game={game} levels={g.levels} />}
      {tour && game.status === 'open' && game.rebuy_policy !== 'all_night' && (() => {
        // rebuy window on the table itself: open (and for how long) or closed
        const close = rebuyCloseMs(game, g.levels);
        const anchor = game.clock_anchor ? Date.parse(game.clock_anchor) : null;
        const elapsed = anchor == null ? null : (game.clock_paused_at ? Date.parse(game.clock_paused_at) : Date.now()) - anchor;
        const leftMin = close != null && elapsed != null ? Math.max(0, Math.ceil((close - elapsed) / 60_000)) : null;
        const text = game.rebuy_policy === 'none' ? 'בטורניר הזה אין ריבאיים'
          : !windowOpen ? (game.addon_ils ? 'חלון הריבאי נסגר · זמן תוספת (Add-on)' : 'חלון הריבאי נסגר')
          : `${game.rebuy_policy === 'until_level' ? `ריבאי פתוח עד סוף רמה ${game.rebuy_until_level}` : `ריבאי פתוח ${game.rebuy_until_min} דקות`}${leftMin != null ? ` · עוד ${leftMin} דק׳` : ' · מתחיל עם השעון'}`;
        return (
          <View style={{ alignSelf: 'flex-start', marginBottom: 8, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: windowOpen && game.rebuy_policy !== 'none' ? C.surf : '#3A2A2A', borderWidth: 1, borderColor: C.line }}>
            <Txt size={13} weight="bold" color={windowOpen && game.rebuy_policy !== 'none' ? C.text : '#FFB3A8'}>{text}</Txt>
          </View>
        );
      })()}
      {tour && (
        <Card style={{ marginBottom: 8, paddingVertical: 10, gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt weight="bold">{alive <= 1 && n > 1 ? '🏆 יש מנצח! אפשר לסיים את הטורניר' : `נשארו ${alive} מתוך ${n}`}</Txt>
            <Txt muted size={12}>{`${split.length} מקומות בפרסים`}</Txt>
          </Row>
          {prizes.length > 0 && <Txt muted size={13}>{prizes.map((p, i) => `${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} ${ils(p)}`).join('   ')}</Txt>}
        </Card>
      )}
      {counting && (
        <Card style={{ marginBottom: 10 }}>
          <Txt weight="bold">הספירה התחילה</Txt>
          <Txt muted size={13}>אי אפשר להוסיף כניסות בשלב הזה</Txt>
        </Card>
      )}
      {last && (
        <Card style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, marginBottom: 6 }}>
          <Txt size={13}>
            <Txt size={13} weight="bold">{nameOf(last.player_id)}</Txt>
            {` ${last.type === 'rebuy' ? 'נכנס שוב' : 'נכנס'} · `}
            <Txt size={13} weight="bold" color={C.acc}>{`+${last.amount_ils} ₪`}</Txt>
          </Txt>
          <Txt muted size={12}>{last.pending ? 'שומר…' : ago(last.created_at)}</Txt>
        </Card>
      )}

      <View onLayout={e => setWidth(Math.min(e.nativeEvent.layout.width, 440))} style={{ width: '100%', alignItems: 'center' }}>
        {oval ? (
          <View style={{ width: W, height: H, marginVertical: 8, borderRadius: 18, overflow: 'hidden' }}>
            <TableArt t={g.felt} w={W} h={H} rail={rail} />
            <View style={{ position: 'absolute', left: (W - inner) / 2, top: rail.y + 24, width: inner, height: rail.h - 48, alignItems: 'center', justifyContent: 'center', gap: 3 }}>
              {g.print.emblem ? <Txt size={30} center style={{ opacity: 0.55 }}>{g.print.emblem}</Txt> : null}
              {g.print.nightNo ? <Txt muted size={12} center>{`ערב #${g.print.nightNo}`}</Txt> : null}
              <Txt muted size={13} center style={{ marginTop: 4 }}>קופה</Txt>
              <Num size={fitSize(ils(g.pot), inner - 8, 36)} weight="black" color={C.acc} center numberOfLines={1}>{ils(g.pot)}</Num>
              <Txt muted size={12} center>{`${g.totals.reduce((s, t) => s + 1 + t.rebuys, 0)} כניסות`}</Txt>
              {g.print.group ? <Txt weight="display" size={15} center numberOfLines={1} fit color="#FFFFFF" style={{ opacity: 0.32, marginTop: 8 }}>{`דילר · ${g.print.group}`}</Txt> : null}
              {g.print.champion ? <Txt size={11} center numberOfLines={2} color={C.muted} style={{ opacity: 0.85 }}>{`👑 האלוף מהפעם הקודמת: ${g.print.champion}`}</Txt> : null}
            </View>
            {g.seats.map((s, i) => seatCard(s.player_id, { position: 'absolute', ...pos(i) }))}
          </View>
        ) : width > 0 ? (
          <View style={{ width: '100%', gap: 10 }}>
            <Card style={{ alignItems: 'center', backgroundColor: g.felt.felt }}>
              <Txt muted size={13} center>קופה</Txt>
              <Num size={36} weight="black" color={C.acc} center>{ils(g.pot)}</Num>
            </Card>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              {g.seats.map(s => seatCard(s.player_id, {}))}
            </View>
          </View>
        ) : null}
      </View>

      {!g.isBanker && me && (
        <Card accent style={{ marginTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ gap: 4 }}>
            <Txt muted size={13}>המצב שלי</Txt>
            <Txt weight="bold" size={17}>{tour ? (out(me.playerId) ? `בחוץ · נכנסתי ${ils(me.totalIn)}` : `במשחק · נכנסתי ${ils(me.totalIn)}`) : me.counted ? `יצאתי עם ${ils(me.totalOut)} · ${ils(me.net, true)}` : `נכנסתי ${ils(me.totalIn)} · ${me.rebuys + 1} כניסות`}</Txt>
          </View>
          {game.rebuy_policy !== 'none' && <Txt muted size={12}>{`נשארו ${Math.max(0, rebuysLeft(me.playerId))} ריבאיים`}</Txt>}
        </Card>
      )}
      {g.isBanker && !counting && <Txt muted size={12} center style={{ marginTop: 6 }}>{tour ? 'הקשה על שחקן: ריבאי, הדחה או תיקון' : 'הקשה על שחקן: כניסה חוזרת או תיקון'}</Txt>}
      {(g.isBanker || g.isAdmin) && (
        <Btn small kind="ghost" title="העברת תפקיד הבנקאי" style={{ marginTop: 14 }} onPress={() => setHanding(true)} />
      )}
      <Row style={{ marginTop: 10 }}>
        <Btn small kind="ghost" title="📜 יומן הערב" style={{ flex: 1 }} onPress={() => router.push(`/game/${id}/log`)} />
        <Btn small kind="ghost" title="🎨 עיצוב שולחן" style={{ flex: 1 }} onPress={() => setStyling(true)} />
      </Row>
      {(g.isBanker || g.isAdmin) && (
        <View style={{ marginTop: 24 }}>
          <ConfirmBtn
            kind="danger"
            title="ביטול הערב"
            confirmTitle="לבטל את הערב?"
            message={`"${game.name}" לא ייספר בליגה ובסטטיסטיקות, ואי אפשר יהיה להמשיך לרשום בו. שום רישום לא נמחק: הכול נשאר ביומן. מתאים לערב שנפתח בטעות. אי אפשר לבטל את הביטול.`}
            okTitle="כן, לבטל"
            disabled={g.unsynced > 0}
            onConfirm={async () => {
              const { error } = await supabase.rpc('cancel_game', { p_game: id });
              if (error) return g.setError(heError(error));
              router.replace(`/group/${game.group_id}`);
            }}
          />
        </View>
      )}
      <HostPicker open={hostPick} onClose={() => setHostPick(false)} groupId={game.group_id} current={game.host_player_id ?? null}
        onPick={async pid => {
          const { error } = await supabase.from('games').update({ host_player_id: pid }).eq('id', id);
          if (error) return g.setError(heError(error));
          setHostPick(false);
          void g.reload();
        }} />
      <Sheet open={styling} onClose={() => setStyling(false)}>
        <Txt size={22} weight="black">עיצוב השולחן אצלי</Txt>
        <Txt muted size={13}>רק בטלפון הזה. אצל השאר לא משתנה כלום.</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {([null, ...(Object.keys(THEMES) as ThemeKey[])] as (ThemeKey | null)[]).map(k => {
            const t = THEMES[k ?? g.groupTheme];
            const on = g.myTheme === k;
            return (
              <Pressable key={k ?? 'group'} onPress={() => { tap(); g.chooseTheme(k); }} style={{ width: 96, alignItems: 'center', gap: 6 }}>
                <View style={{ borderRadius: 12, borderWidth: 2, borderColor: on ? C.acc : 'transparent' }}><TableSwatch t={t} /></View>
                <Txt size={13} weight={on ? 'bold' : 'regular'} color={on ? C.acc : C.text} center>{k ? t.name : `של הקבוצה (${t.name})`}</Txt>
              </Pressable>
            );
          })}
        </View>
      </Sheet>

      <PlayerSheet
        open={!!sheet && g.isBanker}
        onClose={() => setSheet(null)}
        name={sheet ? nameOf(sheet) : ''}
        entries={g.rows.filter(r => r.player_id === sheet)}
        totalIn={sheet ? tot(sheet).totalIn : 0}
        left={sheet ? rebuysLeft(sheet) : 0}
        blocked={sheet ? rebuyBlocked(sheet) : null}
        addon={tour && game.addon_ils && game.addon_chips && sheet && !hasAddon(sheet)
          ? { ils: game.addon_ils, chips: game.addon_chips, early: ['until_level', 'until_minutes', 'until_time'].includes(game.rebuy_policy) && windowOpen }
          : null}
        onAddon={early => { enqueue({ game_id: id, player_id: sheet!, type: 'addon', amount_ils: game.addon_ils!, note: early ? 'לפני סגירת חלון הריבאי (החלטת בנקאי)' : null }); setSheet(null); }}
        onOverride={amt => { enqueue({ game_id: id, player_id: sheet!, type: 'rebuy', amount_ils: amt, over_limit: true, note: 'מעבר להגבלה' }); setSheet(null); }}
        quick={game.quick_rebuys}
        canRebuy={!counting && !(sheet && tot(sheet).counted) && !(sheet && out(sheet))}
        canLeave={!tour && !!sheet && !tot(sheet).counted}
        tour={tour}
        isOut={!!sheet && out(sheet)}
        onOut={v => sheet && setOut(sheet, v)}
        counting={counting}
        buyIn={game.buy_in_ils}
        stack={game.start_stack_chips ?? game.buy_in_ils}
        onLeave={chips => {
          enqueue({ game_id: id, player_id: sheet!, type: 'cash_out', amount_ils: chipsToIls(chips, game.buy_in_ils, game.start_stack_chips ?? game.buy_in_ils), chips_count: chips, note: counting ? null : 'יציאה באמצע הערב' });
          setSheet(null);
        }}
        onRebuy={amt => {
          enqueue({ game_id: id, player_id: sheet!, type: 'rebuy', amount_ils: amt });
          setSheet(null);
        }}
        onReverse={e => enqueue({ game_id: id, player_id: e.player_id, type: 'reversal', amount_ils: e.amount_ils, reverses_entry_id: e.id })}
      />
      <HandOver
        open={handing}
        onClose={() => setHanding(false)}
        groupId={game.group_id}
        current={game.banker_profile_id}
        seatedProfiles={g.seats.map(s => s.profile_id).filter((x): x is string => !!x)}
        unsynced={g.unsynced}
        onPick={async profileId => {
          const { error } = await supabase.from('games').update({ banker_profile_id: profileId }).eq('id', id);
          if (error) return g.setError(heError(error));
          setHanding(false);
          void g.reload();
        }}
      />
      <AddPlayer
        open={adding}
        onClose={() => setAdding(false)}
        groupId={game.group_id}
        seated={g.seats.map(s => s.player_id)}
        onAdd={async pid => {
          const s = await supabase.from('game_players').insert({ game_id: id, player_id: pid, seat_no: n + 1 });
          if (s.error) return g.setError(heError(s.error));
          enqueue({ game_id: id, player_id: pid, type: 'buy_in', amount_ils: game.buy_in_ils });
          setAdding(false);
          void g.reload();
        }}
      />
    </Screen>
  );
}

function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const kb = useKeyboardInset(); // lift the sheet above the keyboard, so what is typed stays visible
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: '#000a' }} onPress={onClose} />
      <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 28, gap: 12, maxHeight: '80%', width: '100%', maxWidth: 520, alignSelf: 'center', borderWidth: 1, borderColor: C.line, marginBottom: kb }}>
        {children}
      </View>
    </Modal>
  );
}

function PlayerSheet(p: {
  open: boolean; onClose: () => void; name: string; entries: Entry[]; totalIn: number; left: number; quick: number[];
  canRebuy: boolean; onRebuy: (n: number) => void; onReverse: (e: Entry) => void;
  blocked: string | null; onOverride: (n: number) => void; addon: { ils: number; chips: number; early: boolean } | null; onAddon: (early: boolean) => void;
  canLeave: boolean; counting: boolean; buyIn: number; stack: number; onLeave: (chips: number) => void;
  tour: boolean; isOut: boolean; onOut: (v: boolean) => void;
}) {
  const [other, setOther] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [chips, setChips] = useState('');
  useEffect(() => { if (!p.open) { setLeaving(false); setChips(''); } }, [p.open]);
  const n = chips ? ungrp(chips) : NaN;
  const value = Number.isFinite(n) ? chipsToIls(n, p.buyIn, p.stack) : 0;
  const reversed = new Set(p.entries.filter(e => e.type === 'reversal').map(e => e.reverses_entry_id));
  const live = p.entries.filter(e => e.type !== 'reversal' && !reversed.has(e.id));
  return (
    <Sheet open={p.open} onClose={p.onClose}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Txt size={22} weight="black">{p.name}</Txt>
        <Num weight="bold" color={C.acc}>{`נכנס ${ils(p.totalIn)}`}</Num>
      </Row>
      {!leaving && p.canRebuy ? (
        !p.blocked ? (
          <>
            <Txt muted size={13}>{Number.isFinite(p.left) ? `כניסה חוזרת · נשארו ${p.left}` : 'כניסה חוזרת · ללא הגבלה'}</Txt>
            {p.tour && <Txt muted size={12}>מקובל: ריבאי רק למי שנשאר בלי צ׳יפים</Txt>}
            <Row style={{ flexWrap: 'wrap' }}>
              {p.quick.map(q => <Btn key={q} small title={`+${q} ₪`} style={{ flex: 1, minWidth: 90 }} onPress={() => p.onRebuy(q)} />)}
            </Row>
            <Row>
              <View style={{ flex: 1 }}>
                <Field label="סכום אחר" value={other} onChangeText={t => setOther(t.replace(/\D/g, ''))} keyboardType="number-pad" />
              </View>
              <Btn small kind="ghost" title="הוספה" style={{ marginTop: 8 }} disabled={!parseInt(other, 10)} onPress={() => { p.onRebuy(parseInt(other, 10)); setOther(''); }} />
            </Row>
          </>
        ) : (
          <View style={{ gap: 6 }}>
            <Txt color={C.neg}>{p.blocked}</Txt>
            <ConfirmBtn kind="ghost" title={`ריבאי מעבר להגבלה · ${ils(p.buyIn)}`} confirmTitle="ריבאי מעבר להגבלה"
              message={`${p.blocked}. אפשר לרשום בכל זאת, כהחלטה של הבנקאי. הרישום יסומן ביומן כ"מעבר להגבלה" וכולם יראו אותו.`}
              okTitle="לרשום" onConfirm={() => p.onOverride(p.buyIn)} />
          </View>
        )
      ) : null}
      {!leaving && p.addon && p.canRebuy && (
        p.addon.early ? (
          // the add-on opens when the rebuy window closes; earlier is the banker's call, and the log says so
          <ConfirmBtn kind="ghost" title={`תוספת לפני הזמן · ${ils(p.addon.ils)}`} confirmTitle="תוספת לפני סגירת החלון"
            message={`התוספת נפתחת כשחלון הריבאי נסגר. אפשר לרשום אותה כבר עכשיו כהחלטה של הבנקאי: ${ils(p.addon.ils)} = ${grp(p.addon.chips)} צ׳יפים, והרישום יסומן ביומן.`}
            okTitle="לרשום" onConfirm={() => p.onAddon(true)} />
        ) : (
          <Btn small title={`+ תוספת (Add-on) · ${ils(p.addon.ils)} = ${grp(p.addon.chips)} צ׳יפים`} onPress={() => p.onAddon(false)} />
        )
      )}
      {p.tour && !leaving && (
        p.isOut ? (
          <Btn small kind="ghost" title="↩ החזרה לטורניר (הודח בטעות)" onPress={() => p.onOut(false)} />
        ) : (
          <Btn small kind="danger" title="❌ הודח מהטורניר" onPress={() => p.onOut(true)} />
        )
      )}
      {p.tour && !p.isOut && !leaving && <Txt muted size={12}>שחקן שעושה ריבאי לא מסמנים כמודח. מקומות נקבעים לפי סדר ההדחה.</Txt>}
      {p.canLeave && (
        leaving ? (
          <Card style={{ gap: 8, borderWidth: 1, borderColor: C.line }}>
            <Txt weight="bold">{p.counting ? 'ספירת צ׳יפים' : 'יציאה מהשולחן'}</Txt>
            <Row style={{ alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Field label="כמה צ׳יפים יש לו עכשיו" value={chips} onChangeText={t => setChips(grpInput(t))} keyboardType="number-pad" autoFocus
                  returnKeyType="done" onSubmitEditing={() => { if (chips !== '') p.onLeave(n); }} />
              </View>
              <Num weight="black" size={20} color={C.acc} style={{ marginBottom: 22 }}>{`= ${ils(value)}`}</Num>
            </Row>
            <Row>
              <Btn small kind="ghost" title="ביטול" style={{ flex: 1 }} onPress={() => { setLeaving(false); setChips(''); }} />
              <Btn small title={p.counting ? 'שמירת ספירה' : 'רישום יציאה'} style={{ flex: 2 }} disabled={chips === ''} onPress={() => p.onLeave(n)} />
            </Row>
            <Txt muted size={12}>נרשם עכשיו כספירה שלו. בסוף הערב הוא כבר יופיע כנספר. אפשר לבטל מההיסטוריה אם הוא חוזר.</Txt>
          </Card>
        ) : (
          <Btn small kind={p.counting ? 'primary' : 'ghost'} title={p.counting ? 'הזנת ספירה' : 'יציאה מהשולחן (ספירה עכשיו)'} onPress={() => setLeaving(true)} />
        )
      )}
      {!leaving && <>
      <Txt weight="bold" size={14}>היסטוריה</Txt>
      <ScrollView style={{ maxHeight: 220 }}>
        {live.length === 0 && <Txt muted size={13}>אין רישומים</Txt>}
        {live.map(e => (
          <Row key={e.id} style={{ justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
            <Txt size={14}>{`${e.type === 'cash_out' ? 'יציאה' : typeLabel[e.type]} · ${e.type === 'cash_out' && e.chips_count != null ? `${grp(e.chips_count)} צ׳יפים = ` : ''}${ils(e.amount_ils)}${e.pending ? ' · שומר…' : ''}`}</Txt>
            <Btn small kind="danger" title="ביטול" style={{ height: 36, paddingHorizontal: 12 }} onPress={() => p.onReverse(e)} />
          </Row>
        ))}
      </ScrollView>
      <Txt muted size={11}>ביטול לא מוחק: נרשמת שורת ביטול, וההיסטוריה נשמרת.</Txt>
      </>}
    </Sheet>
  );
}

function HandOver({ open, onClose, groupId, current, seatedProfiles, unsynced, onPick }: {
  open: boolean; onClose: () => void; groupId: string; current: string; seatedProfiles: string[]; unsynced: number; onPick: (profileId: string) => void;
}) {
  const [list, setList] = useState<{ profile_id: string; display_name: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    supabase.from('players').select('profile_id, display_name').eq('group_id', groupId).eq('status', 'active').not('profile_id', 'is', null).order('display_name')
      .then(({ data }) => {
        const rows = ((data ?? []) as { profile_id: string; display_name: string }[]).filter(p => p.profile_id && p.profile_id !== current);
        // players sitting at the table first
        rows.sort((a, b) => Number(seatedProfiles.includes(b.profile_id)) - Number(seatedProfiles.includes(a.profile_id)));
        setList(rows);
      });
  }, [open, groupId, current, seatedProfiles]);
  return (
    <Sheet open={open} onClose={onClose}>
      <Txt size={22} weight="black">העברת תפקיד הבנקאי</Txt>
      <Txt muted size={13}>כל מה שנרשם עד עכשיו נשמר. הבנקאי החדש ממשיך מאותה נקודה, וכולם רואים את ההחלפה.</Txt>
      {unsynced > 0 ? (
        <Txt color={C.neg}>{`יש ${unsynced} רישומים שעוד לא נשמרו בשרת. חכו ל"מעודכן" ואז נסו שוב.`}</Txt>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {list.map(p => (
            <Btn key={p.profile_id} small kind="ghost" title={`${p.display_name}${seatedProfiles.includes(p.profile_id) ? '' : ' · לא בשולחן'}`} onPress={() => onPick(p.profile_id)} />
          ))}
          {list.length === 0 && <Txt muted size={13}>אין עוד חברים עם חשבון באפליקציה. אורחים לא יכולים להיות בנקאים.</Txt>}
        </View>
      )}
    </Sheet>
  );
}

function AddPlayer({ open, onClose, groupId, seated, onAdd }: { open: boolean; onClose: () => void; groupId: string; seated: string[]; onAdd: (pid: string) => void }) {
  const [list, setList] = useState<{ id: string; display_name: string }[]>([]);
  const [guest, setGuest] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    supabase.from('players').select('id, display_name').eq('group_id', groupId).eq('status', 'active').order('display_name')
      .then(({ data }) => setList((data ?? []).filter(p => !seated.includes(p.id))));
  }, [open, groupId, seated]);
  return (
    <Sheet open={open} onClose={onClose}>
      <Txt size={22} weight="black">שחקן מצטרף</Txt>
      <ErrorBar text={err} onClose={() => setErr(null)} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {list.map(p => <Btn key={p.id} small kind="ghost" title={p.display_name} onPress={() => onAdd(p.id)} />)}
        {list.length === 0 && <Txt muted size={13}>כל חברי הקבוצה כבר בשולחן</Txt>}
      </View>
      <Field label="או אורח חדש" value={guest} onChangeText={setGuest} maxLength={40} />
      <Btn
        small
        title="הוספת אורח"
        disabled={!guest.trim()}
        onPress={async () => {
          const { data, error } = await supabase.from('players').insert({ group_id: groupId, display_name: guest.trim(), is_guest: true }).select('id').single();
          if (error) return setErr(heError(error));
          setGuest('');
          onAdd(data.id);
        }}
      />
    </Sheet>
  );
}

function HostPicker({ open, onClose, groupId, current, onPick }: { open: boolean; onClose: () => void; groupId: string; current: string | null; onPick: (pid: string | null) => void }) {
  const [list, setList] = useState<{ id: string; display_name: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    supabase.from('players').select('id, display_name').eq('group_id', groupId).eq('status', 'active').order('display_name')
      .then(({ data }) => setList((data ?? []) as { id: string; display_name: string }[]));
  }, [open, groupId]);
  return (
    <Sheet open={open} onClose={onClose}>
      <Txt size={22} weight="black">🏠 מי מארח הערב?</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {list.map(p => <Btn key={p.id} small kind={p.id === current ? 'primary' : 'ghost'} title={p.display_name} onPress={() => onPick(p.id)} />)}
        <Btn small kind={!current ? 'primary' : 'ghost'} title="בלי מארח" onPress={() => onPick(null)} />
      </View>
      <Txt muted size={12}>נקבע לערב הזה ונספר בטבלת האירוח. אחרי סגירת הערב כבר לא משתנה.</Txt>
    </Sheet>
  );
}
