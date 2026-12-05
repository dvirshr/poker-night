import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase, heError } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { C, ils, grp, grpInput, ungrp } from '../../lib/theme';
import { Screen, H1, Card, Txt, Num, Btn, Field, Seg, ErrorBar, Row, Back, tap } from '../../ui/kit';
import { BlindEditor, PayoutEditor, levelsValid, payoutValid } from '../../ui/tournament';
import { autoStructure, paceInfo, suggestedPayout, type Level } from '../../core/clock';
import { blinds } from '../../lib/theme';
import { nextHost } from '../../core/hosting';

type Player = { id: string; display_name: string; profile_id: string | null; role: string };
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

type TPolicy = 'all_night' | 'until_level' | 'until_minutes' | 'none';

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

export default function NewGame() {
  const { group } = useLocalSearchParams<{ group: string }>();
  const { userId } = useAuth();
  const [mode, setMode] = useState<'opener_is_banker' | 'admin_assigns'>('opener_is_banker');
  const [players, setPlayers] = useState<Player[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState(`ערב ${DAYS[new Date().getDay()]}`);
  const [buyIn, setBuyIn] = useState(120);
  const [custom, setCustom] = useState('');
  const [chipsPerBuyIn, setChipsPerBuyIn] = useState('');
  const [settle, setSettle] = useState<'ledger' | 'cash_on_table'>('ledger');
  const [policy, setPolicy] = useState<'all_night' | 'none'>('all_night');
  const [maxRebuys, setMaxRebuys] = useState(3);
  // tournament rebuy rules (kept apart from cash: each comes from the group's last game of its kind)
  const [tPolicy, setTPolicy] = useState<TPolicy>('all_night');
  const [tLevel, setTLevel] = useState(4);
  const [tMinutes, setTMinutes] = useState(60);
  const [tMax, setTMax] = useState<number | null>(null); // null = no limit
  const [addonOn, setAddonOn] = useState(false);
  const [addonIls, setAddonIls] = useState('');
  const [addonChips, setAddonChips] = useState('');
  const [seatDraw, setSeatDraw] = useState(false);
  const [banker, setBanker] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copiedFrom, setCopiedFrom] = useState<string | null>(null);
  const [type, setType] = useState<'cash' | 'tournament'>('cash');
  const [levels, setLevels] = useState<Level[]>(() => autoStructure({ stack: 5000, players: 6, hours: 3, minutes: 20 }));
  const [hours, setHours] = useState(3);
  const [lvlMin, setLvlMin] = useState(20);
  const [autoLv, setAutoLv] = useState(true); // off once the banker edits a level by hand
  const [payout, setPayout] = useState<number[] | null>(null); // null = follow the number of players
  const [tStack, setTStack] = useState('5,000');
  const [hosting, setHosting] = useState<{ on: boolean; rotation: string[] }>({ on: false, rotation: [] });
  const [host, setHost] = useState<string>(''); // '' = no host

  useEffect(() => {
    (async () => {
      const [g, p] = await Promise.all([
        supabase.from('groups').select('*').eq('id', group).single(),
        supabase.from('players').select('id, display_name, profile_id, role').eq('group_id', group).eq('status', 'active').order('display_name'),
      ]);
      if (g.data) setMode(g.data.banker_mode);
      // hosting rotation: tonight's host = next in turn
      if (g.data?.hosting_enabled) {
        const rot = ((g.data.host_rotation ?? []) as string[]);
        setHosting({ on: true, rotation: rot });
        const past = await supabase.from('games').select('id, played_on, created_at, host_player_id, status').eq('group_id', group);
        const nx = nextHost(rot.filter(pid => (p.data ?? []).some((x: { id: string }) => x.id === pid)),
          ((past.data ?? []) as { id: string; played_on: string; created_at: string; host_player_id: string | null; status: string }[])
            .map(r => ({ gameId: r.id, playedOn: r.played_on, createdAt: r.created_at, hostId: r.host_player_id, status: r.status })));
        if (nx) setHost(nx);
      }
      const list = (p.data ?? []) as Player[];
      setPlayers(list);
      setPicked(list.filter(x => x.profile_id === userId).map(x => x.id));
      setBanker(userId ?? '');

      // same as last time: settings and players of the group's previous game
      const last = await supabase
        .from('games')
        .select('id, name, played_on, game_type, buy_in_ils, start_stack_chips, settlement_mode, rebuy_policy, max_rebuys, seat_draw')
        .eq('group_id', group)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (last.data) {
        const L = last.data as any;
        if ([50, 100, 120, 150, 200, 300].includes(L.buy_in_ils)) setBuyIn(L.buy_in_ils);
        else setCustom(String(L.buy_in_ils));
        setType(L.game_type);
        if (L.game_type === 'cash' && L.start_stack_chips && L.start_stack_chips !== L.buy_in_ils * 10) setChipsPerBuyIn(grp(L.start_stack_chips));
        setSettle(L.settlement_mode);
        if (L.game_type === 'cash') {
          setPolicy(L.rebuy_policy === 'none' ? 'none' : 'all_night');
          if (L.max_rebuys >= 3) setMaxRebuys(L.max_rebuys);
        }
        setSeatDraw(!!L.seat_draw);
        const seats = await supabase.from('game_players').select('player_id').eq('game_id', L.id);
        const ids = new Set((seats.data ?? []).map((r: { player_id: string }) => r.player_id));
        const again = list.filter(x => ids.has(x.id) || x.profile_id === userId).map(x => x.id);
        if (again.length) setPicked(again);
        setCopiedFrom(new Date(L.played_on).toLocaleDateString('he-IL'));
      }
      // tournament settings from the group's last tournament (even if the last game was cash)
      const lt = await supabase.from('games').select('id, start_stack_chips, payout_pct, rebuy_policy, rebuy_until_level, rebuy_until_min, max_rebuys, addon_ils, addon_chips').eq('group_id', group).eq('game_type', 'tournament')
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (lt.data) {
        const T = lt.data as { id: string; start_stack_chips: number | null; payout_pct: number[] | null; rebuy_policy: string; rebuy_until_level: number | null; rebuy_until_min: number | null; max_rebuys: number | null; addon_ils: number | null; addon_chips: number | null };
        setTPolicy((['all_night', 'until_level', 'until_minutes', 'none'] as const).includes(T.rebuy_policy as TPolicy) ? (T.rebuy_policy as TPolicy) : 'all_night');
        if (T.rebuy_until_level) setTLevel(T.rebuy_until_level);
        if (T.rebuy_until_min) setTMinutes(T.rebuy_until_min);
        setTMax(T.max_rebuys != null && T.max_rebuys <= 3 ? T.max_rebuys : null);
        if (T.addon_ils && T.addon_chips) { setAddonOn(true); setAddonIls(String(T.addon_ils)); setAddonChips(grp(T.addon_chips)); }
        if (T.start_stack_chips) setTStack(grp(T.start_stack_chips));
        if (T.payout_pct) setPayout(T.payout_pct);
      }
    })();
  }, [group, userId]);

  const amount = custom ? parseInt(custom, 10) || 0 : buyIn;
  const tour = type === 'tournament';
  const stack = tour ? ungrp(tStack) : ungrp(chipsPerBuyIn) || amount * 10;
  const split = payout ?? suggestedPayout(picked.length);
  // blinds follow the game: stack, players, rebuys and the planned length
  useEffect(() => {
    if (!tour || !autoLv || stack <= 0) return;
    setLevels(autoStructure({ stack, players: Math.max(2, picked.length), hours, minutes: lvlMin, rebuys: tPolicy !== 'none' }));
  }, [tour, autoLv, stack, picked.length, hours, lvlMin, tPolicy]);
  const pace = paceInfo(levels, stack, hours * 60);
  const quick = useMemo(() => [...new Set([Math.round(amount / 2), amount, amount * 2])].filter(n => n > 0), [amount]);
  const accounts = players.filter(p => p.profile_id);
  const addonOk = !addonOn || (ungrp(addonIls) > 0 && ungrp(addonChips) > 0);
  const ok = amount > 0 && picked.length >= 2 && name.trim().length > 0
    && (!tour || (stack > 0 && levelsValid(levels) && payoutValid(split, picked.length) && addonOk && (tPolicy !== 'until_level' || tLevel <= levels.length)));

  const toggle = (id: string) => {
    tap();
    setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  };

  const open = async () => {
    setBusy(true);
    setErr(null);
    try {
      // 1. the game, with me as banker for the setup
      const g = await supabase
        .from('games')
        .insert({
          group_id: group, name: name.trim(), game_type: type, buy_in_ils: amount, start_stack_chips: stack, settlement_mode: settle,
          ...(tour
            ? { rebuy_policy: tPolicy, max_rebuys: tMax, rebuy_until_level: tPolicy === 'until_level' ? tLevel : null, rebuy_until_min: tPolicy === 'until_minutes' ? tMinutes : null,
                addon_ils: addonOn ? ungrp(addonIls) : null, addon_chips: addonOn ? ungrp(addonChips) : null }
            : { rebuy_policy: policy, max_rebuys: maxRebuys }),
          seat_draw: seatDraw, quick_rebuys: tour ? [amount] : quick, banker_profile_id: userId,
          payout_pct: tour ? split : null,
          ...(hosting.on && host ? { host_player_id: host } : {}),
        })
        .select('id')
        .single();
      if (g.error) throw g.error;
      const gameId = g.data.id as string;
      // 2. seats
      const ordered = seatDraw ? shuffle(players.filter(p => picked.includes(p.id))) : players.filter(p => picked.includes(p.id));
      const s = await supabase.from('game_players').insert(ordered.map((p, i) => ({ game_id: gameId, player_id: p.id, seat_no: i + 1 })));
      if (s.error) throw s.error;
      // 3. everyone's first buy-in
      const b = await supabase.from('ledger_entries').insert(ordered.map(p => ({ game_id: gameId, player_id: p.id, type: 'buy_in', amount_ils: amount })));
      if (b.error) throw b.error;
      // 3b. blind structure (while I am still the banker)
      if (tour) {
        const bl = await supabase.from('blind_levels').insert(levels.map((l, i) => ({ game_id: gameId, level_no: i + 1, small_blind: l.small_blind, big_blind: l.big_blind, duration_min: l.duration_min })));
        if (bl.error) throw bl.error;
      }
      // 4. hand the bank over if the admin picked someone else
      if (mode === 'admin_assigns' && banker && banker !== userId) {
        const h = await supabase.from('games').update({ banker_profile_id: banker }).eq('id', gameId);
        if (h.error) throw h.error;
      }
      router.replace(seatDraw ? `/game/${gameId}/seats` : `/game/${gameId}`);
    } catch (e) {
      setErr(heError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Btn title={`פותחים שולחן · ${picked.length === 1 ? 'שחקן אחד' : `${picked.length} שחקנים`}`} onPress={open} disabled={!ok} busy={busy} />}>
      <Back />
      <H1 sub={tour ? 'טורניר · כולם מתחילים עם אותה כמות צ׳יפים, הפרסים לפי מקומות' : 'קאש · כל שחקן נכנס עם הסכום שנקבע'}>ערב חדש</H1>
      <Seg label="סוג משחק" value={type} onChange={setType} options={[{ v: 'cash', t: '💵 קאש' }, { v: 'tournament', t: '🏆 טורניר' }]} />
      {copiedFrom && (
        <Card style={{ marginBottom: 12, paddingVertical: 10 }}>
          <Txt size={13}>{`↻ מוגדר כמו הערב הקודם (${copiedFrom}): אותם שחקנים, כניסה והגדרות. אפשר לשנות.`}</Txt>
        </Card>
      )}
      <ErrorBar text={err} onClose={() => setErr(null)} />

      <Field label="שם הערב" value={name} onChangeText={setName} maxLength={40} />

      <Seg
        label="סכום כניסה"
        value={custom ? -1 : buyIn}
        onChange={v => { setCustom(''); if (v > 0) setBuyIn(v); }}
        options={[50, 100, 120, 150, 200, 300].map(v => ({ v, t: `${v} ₪` }))}
      />
      <Field label="או סכום אחר (₪)" value={custom} onChangeText={t => setCustom(t.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="למשל 80" />
      {tour ? (
        <Field label="צ׳יפים בתחילת הטורניר (וגם בכל ריבאי)" value={tStack} onChangeText={t => setTStack(grpInput(t))} keyboardType="number-pad" placeholder="5,000" />
      ) : (
        <>
          <Field
            label={`צ׳יפים לכל כניסה (ברירת מחדל ${grp(amount * 10)})`}
            value={chipsPerBuyIn}
            onChangeText={t => setChipsPerBuyIn(grpInput(t))}
            keyboardType="number-pad"
            placeholder={grp(amount * 10)}
          />
          <Txt muted size={12} style={{ marginTop: -8, marginBottom: 14 }}>{`${grp(stack)} צ׳יפים = ${ils(amount)}`}</Txt>
        </>
      )}

      <Seg
        label="התחשבנות בסוף"
        value={settle}
        onChange={setSettle}
        options={[{ v: 'ledger', t: 'רישום בלבד · העברות בביט' }, { v: 'cash_on_table', t: 'מזומן על השולחן' }]}
      />
      {!tour && (
        <>
          <Seg label="כניסות חוזרות" value={policy} onChange={setPolicy} options={[{ v: 'all_night', t: 'כל הערב' }, { v: 'none', t: 'בלי' }]} />
          {policy === 'all_night' && (
            <Seg label="מקסימום ריבאיים לשחקן" value={maxRebuys} onChange={setMaxRebuys} options={[3, 4, 5, 6, 7].map(v => ({ v, t: String(v) }))} />
          )}
        </>
      )}
      {tour && (
        <>
          <Seg label="ריבאי בטורניר: עד מתי" value={tPolicy} onChange={setTPolicy}
            options={[{ v: 'all_night', t: 'כל הטורניר' }, { v: 'until_level', t: 'עד סוף רמה' }, { v: 'until_minutes', t: 'לפי דקות' }, { v: 'none', t: 'בלי' }]} />
          {tPolicy === 'until_level' && (
            <Seg label={`עד סוף רמה (מתוך ${levels.length})`} value={Math.min(tLevel, levels.length)} onChange={setTLevel}
              options={Array.from({ length: Math.min(levels.length, 10) }, (_, i) => ({ v: i + 1, t: String(i + 1) }))} />
          )}
          {tPolicy === 'until_minutes' && (
            <Seg label="דקות משעון הטורניר (עצירות לא נספרות)" value={tMinutes} onChange={setTMinutes} options={[30, 45, 60, 90, 120].map(v => ({ v, t: String(v) }))} />
          )}
          {tPolicy !== 'none' && (
            <>
              <Seg label="ריבאיים לשחקן" value={tMax ?? 0} onChange={v => setTMax(v || null)} options={[{ v: 1, t: '1' }, { v: 2, t: '2' }, { v: 3, t: '3' }, { v: 0, t: 'ללא הגבלה' }]} />
              <Txt muted size={12} style={{ marginTop: -8, marginBottom: 14 }}>מקובל: ריבאי רק למי שנשאר בלי צ׳יפים. הבנקאי יכול לחרוג מההגבלה, והחריגה נרשמת ביומן.</Txt>
            </>
          )}
          <Seg label="תוספת (Add-on): קנייה אחת לשחקן" value={addonOn ? 'on' : 'off'} onChange={v => setAddonOn(v === 'on')} options={[{ v: 'off', t: 'בלי' }, { v: 'on', t: 'עם תוספת' }]} />
          {addonOn && (
            <Row style={{ gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="מחיר (₪)" value={addonIls} onChangeText={t => setAddonIls(t.replace(/\D/g, '').slice(0, 5))} keyboardType="number-pad" placeholder={String(amount)} /></View>
              <View style={{ flex: 1 }}><Field label="צ׳יפים" value={addonChips} onChangeText={t => setAddonChips(grpInput(t))} keyboardType="number-pad" placeholder={grp(stack)} /></View>
            </Row>
          )}
        </>
      )}
      <Seg label="סדר ישיבה" value={seatDraw ? 'draw' : 'free'} onChange={v => setSeatDraw(v === 'draw')} options={[{ v: 'free', t: 'יושבים איפה שבא' }, { v: 'draw', t: '🎲 הגרלת מקומות' }]} />

      {tour && (
        <>
          <Txt weight="bold" size={16} style={{ marginTop: 6, marginBottom: 8 }}>חלוקת פרסים</Txt>
          <Txt muted size={12} style={{ marginBottom: 8 }}>אפשר לשנות גם בסוף, לפני הסגירה</Txt>
          <PayoutEditor value={split} onChange={setPayout} players={Math.max(picked.length, 1)} pot={amount * picked.length} />
          <Txt weight="bold" size={16} style={{ marginTop: 18, marginBottom: 8 }}>מבנה בליינדים</Txt>
          <Seg label="כמה זמן הטורניר אמור להימשך" value={hours} onChange={v => { setHours(v); setAutoLv(true); }}
            options={[2, 3, 4, 5].map(v => ({ v, t: `${v} שעות` }))} />
          <Seg label="דקות לכל רמה" value={lvlMin} onChange={v => { setLvlMin(v); setAutoLv(true); }}
            options={[10, 15, 20, 30].map(v => ({ v, t: `${v}` }))} />
          <Card style={{ gap: 4, marginBottom: 12 }} accent={autoLv}>
            <Txt weight="bold" size={14}>{autoLv ? '✓ מחושב לפי הערב' : 'מבנה ידני'}</Txt>
            <Txt size={13}>{`פתיחה ${levels[0] ? blinds(levels[0].small_blind, levels[0].big_blind) : ''} · ${pace.startDepth} ביג לכל שחקן`}</Txt>
            {pace.atEnd && <Txt size={13}>{`אחרי ${hours} שעות: ${blinds(pace.atEnd.small_blind, pace.atEnd.big_blind)} · הסטאקים קצרים והטורניר נסגר`}</Txt>}
            <Txt muted size={12}>{`לפי ${Math.max(2, picked.length)} שחקנים × ${grp(stack)} צ׳יפים${policy === 'all_night' ? ' + ריבאיים' : ''}. משתנה אוטומטית כשמשנים שחקנים, צ׳יפים או זמן.`}</Txt>
            {!autoLv && <Btn small kind="ghost" title="↻ חזרה לחישוב לפי הערב" style={{ marginTop: 6 }} onPress={() => setAutoLv(true)} />}
          </Card>
          <BlindEditor hideQuick levels={levels} onChange={l => { setAutoLv(false); setLevels(l); }} />
          <View style={{ height: 18 }} />
        </>
      )}

      {hosting.on && (
        <Seg
          label="🏠 מארח הערב"
          value={host}
          onChange={setHost}
          options={[
            ...[...hosting.rotation.filter(pid => players.some(p => p.id === pid)), ...players.filter(p => !hosting.rotation.includes(p.id)).map(p => p.id)]
              .map(pid => ({ v: pid, t: players.find(p => p.id === pid)!.display_name })),
            { v: '', t: 'בלי מארח' },
          ]}
        />
      )}

      {mode === 'admin_assigns' && accounts.length > 0 && (
        <Seg label="בנקאי הערב" value={banker} onChange={setBanker} options={accounts.map(p => ({ v: p.profile_id!, t: p.display_name }))} />
      )}

      <Row style={{ justifyContent: 'space-between', marginTop: 6, marginBottom: 10 }}>
        <Txt weight="bold" size={16}>מי משחק</Txt>
        <Num muted size={13}>{`${picked.length} מתוך ${players.length}`}</Num>
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {players.map(p => {
          const on = picked.includes(p.id);
          return (
            <Pressable key={p.id} onPress={() => toggle(p.id)} style={{ height: 48, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1.5, borderColor: on ? C.acc : C.line, backgroundColor: on ? C.raised : 'transparent', justifyContent: 'center' }}>
              <Txt weight="bold" color={on ? C.text : C.muted}>{`${on ? '✓ ' : ''}${p.display_name}`}</Txt>
            </Pressable>
          );
        })}
      </View>
      {players.length < 2 && (
        <Card style={{ marginTop: 12 }}>
          <Txt muted size={13}>צריך לפחות 2 שחקנים. אפשר להוסיף אורחים בעמוד הקבוצה, בלשונית "שחקנים".</Txt>
        </Card>
      )}
    </Screen>
  );
}
