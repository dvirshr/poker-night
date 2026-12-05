// Opening-screen greeting: a line that fits the player's current title in the league, with his name.
// Tone rule: we only lift people up. A player on a losing streak gets encouragement, never a jab.

export type GreetKey = 'shark' | 'hot' | 'regular' | 'rebuys' | 'cold' | 'none' | 'new';

/** "{name}" is replaced by the player's name; a line without it gets "<name>, " in front. */
export const GREETINGS: Record<GreetKey, readonly string[]> = {
  shark: ['אתה הכריש. שמור על הכתר הערב 🦈', 'כולם באים לצוד אותך הערב. תן להם לנסות', 'המקום הראשון שלך. אל תשחרר'],
  hot: ['אתה על גל. אל תעצור עכשיו 🔥', 'הקלפים אוהבים אותך לאחרונה. נמשיך?', 'רצף כזה לא שוברים, ממשיכים'],
  regular: ['המתמיד הגיע. השולחן לא אותו דבר בלעדיך 🎯', 'עוד ערב, עוד פרק. שמור על הרצף', 'נוכחות מלאה. עכשיו גם הקופה'],
  rebuys: ['הערב בלי ריבאי. אולי...', 'מלך הריבאיים בשולחן. הקופה מחייכת'],
  cold: ['היו כמה ערבים קשים. המזל איתך היום', 'כל רצף נגמר מתישהו. למה לא הערב?', 'הערב מתחילים מאפס'],
  none: [
    'ערב טוב, {name}. בהצלחה ליד השולחן',
    'שב, תרגיש בבית. הקלפים כבר מחכים',
    'הערב אתה כותב את הסיפור',
    'שיהיה לך אחלה של ערב',
    'בהצלחה הערב, תן בראש 💪',
    'שהריבר יהיה בצד שלך הערב 🌊',
    'שהאסים יגיעו בזוגות ♠️♥️',
    'שהפלופ יאהב אותך',
    'שתגיע לשולחן הגמר 🏆',
  ],
  new: ['ברוך הבא לשולחן, {name}', 'ערב ראשון? תן להם לזכור אותך'],
};

const NAME_KEY = 'dealer.myName';
const STATUS_KEY = 'dealer.myStatus';
const LAST_KEY = 'dealer.lastGreeting';

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const del = (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

/** Remembered on this phone when the home screen loads the player's name, so the opening screen can greet him. */
export function rememberName(name: string) { if (name) set(NAME_KEY, name); }
export function rememberedName(): string | null { return get(NAME_KEY); }
export function forgetName() { del(NAME_KEY); del(STATUS_KEY); }

/** Remembered when a group screen computes the player's title; the next launch greets by it. */
export function rememberStatus(key: GreetKey) { set(STATUS_KEY, key); }
export function rememberedStatus(): GreetKey {
  const k = get(STATUS_KEY) as GreetKey | null;
  return k && k in GREETINGS ? k : 'none';
}

/** A line for this status, never the same as last time. */
export function pickGreeting(key: GreetKey = rememberedStatus(), rnd: () => number = Math.random, last = get(LAST_KEY)): string {
  const pool = GREETINGS[key];
  let i = Math.floor(rnd() * pool.length);
  if (pool.length > 1 && `${key}:${i}` === last) i = (i + 1) % pool.length;
  set(LAST_KEY, `${key}:${i}`);
  return pool[i];
}

/** The full line as shown: the name inside the text, or in front of it. */
export function greetingLine(text: string, name: string | null): string {
  if (text.includes('{name}')) return name ? text.replace('{name}', name) : text.replace(/,? ?\{name\}/, '');
  return name ? `${name}, ${text}` : text;
}
