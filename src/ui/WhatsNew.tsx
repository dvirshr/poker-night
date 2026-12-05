import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import * as Updates from 'expo-updates';
import { WHATS_NEW } from '../lib/whatsnew';
import { C } from '../lib/theme';
import { Txt } from './kit';

const KEY = 'dealer.whatsnew.seen';
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (v: string) => { try { localStorage.setItem(KEY, v); } catch { /* ignore */ } };

/**
 * One-time card after the app updated itself. On the phone: only when running an over-the-air update
 * (a fresh APK has its own "what's new" banner). On the web: when the site changed since the last visit
 * (a first visit stays quiet).
 */
export function WhatsNew() {
  const [seen, setSeen] = useState(read);
  const native = Platform.OS !== 'web';
  const updated = native ? !Updates.isEmbeddedLaunch : seen != null;
  if (seen === WHATS_NEW.id) return null;
  if (!updated) {
    if (seen == null) write(WHATS_NEW.id); // first visit / fresh install: nothing to announce
    return null;
  }
  const close = () => { write(WHATS_NEW.id); setSeen(WHATS_NEW.id); };
  return (
    <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="סגירת מה חדש"
      style={{ backgroundColor: C.raised, borderRadius: 14, borderWidth: 1.5, borderColor: C.acc, padding: 14, marginBottom: 12, gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Txt weight="bold" color={C.acc}>האפליקציה עודכנה</Txt>
        <Txt muted size={13}>✕</Txt>
      </View>
      {WHATS_NEW.lines.map(l => <Txt key={l} size={14}>{l}</Txt>)}
    </Pressable>
  );
}
