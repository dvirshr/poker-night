// Player achievements: permanent badges, earned once and kept (unlike titles, which move).
// Built only from data the app already has: closed nights (net, rebuys, place) and hosting.
import type { Night } from './stats.ts';

export interface Achievement {
  key: string;
  emoji: string;
  label: string;
  why: string;
  color: string; // badge colour when earned
  got: boolean;
  progress?: string; // e.g. "3/5" while not earned
}

const order = (a: Night, b: Night) => a.playedOn.localeCompare(b.playedOn) || (a.closedAt ?? '').localeCompare(b.closedAt ?? '') || a.gameId.localeCompare(b.gameId);

/** Did this night's row win it? Tournament: 1st place. Cash: the top net of the night (ties all win), and above zero. */
function winners(all: Night[]): Set<string> {
  const byGame = new Map<string, Night[]>();
  for (const n of all) (byGame.get(n.gameId) ?? byGame.set(n.gameId, []).get(n.gameId)!).push(n);
  const out = new Set<string>();
  for (const [gid, rows] of byGame) {
    if (rows[0]?.gameType === 'tournament') {
      for (const r of rows) if (r.place === 1) out.add(`${gid}:${r.playerId}`);
    } else {
      const top = Math.max(...rows.map(r => r.net));
      if (top > 0) for (const r of rows) if (r.net === top) out.add(`${gid}:${r.playerId}`);
    }
  }
  return out;
}

const longest = (flags: boolean[]) => {
  let best = 0, cur = 0;
  for (const f of flags) { cur = f ? cur + 1 : 0; best = Math.max(best, cur); }
  return best;
};

export function achievements(playerId: string, all: Night[], hosted: number): Achievement[] {
  const mine = all.filter(n => n.playerId === playerId).sort(order);
  const won = winners(all);
  const wins = mine.map(n => won.has(`${n.gameId}:${n.playerId}`));
  const winStreak = longest(wins);
  const plusStreak = longest(mine.map(n => n.net > 0));
  const groupBest = all.length ? Math.max(...all.map(n => n.net)) : 0;
  const myBest = mine.length ? Math.max(...mine.map(n => n.net)) : 0;
  const tWin = mine.some(n => n.gameType === 'tournament' && n.place === 1);
  const comeback = mine.some(n => n.rebuys >= 1 && n.net > 0);
  const a = (key: string, emoji: string, label: string, why: string, color: string, got: boolean, progress?: string): Achievement =>
    ({ key, emoji, label, why, color, got, progress: got ? undefined : progress });
  return [
    a('first', '⭐', 'ניצחון ראשון', 'סיים ערב במקום הראשון', '#F4A62A', wins.some(Boolean)),
    a('streak3', '🔥', '3 ברצף', 'שלושה ערבים רצופים במקום הראשון', '#E2403A', winStreak >= 3, `${Math.min(winStreak, 3)}/3`),
    a('comeback', '📈', 'קאמבק מריבאי', 'עשה ריבאי וסיים ברווח', '#3FB86A', comeback),
    a('bignight', '💥', 'לילה גדול', 'הרווח הגדול ביותר בערב אחד בקבוצה', '#8E5CF0', mine.length > 0 && myBest > 0 && myBest === groupBest),
    a('host', '🏠', 'מארח זהב', 'אירח 5 ערבים', '#2F8FE0', hosted >= 5, `${Math.min(hosted, 5)}/5`),
    a('champ', '🏆', 'אלוף טורניר', 'מקום ראשון בטורניר', '#D9A21C', tWin, '0/1'),
    a('plus5', '📊', '5 בפלוס ברצף', 'חמישה ערבים רצופים ברווח', '#1FA5A0', plusStreak >= 5, `${Math.min(plusStreak, 5)}/5`),
    a('vet', '🎖', 'ותיק', '25 ערבים בקבוצה', '#C2477A', mine.length >= 25, `${Math.min(mine.length, 25)}/25`),
  ];
}
