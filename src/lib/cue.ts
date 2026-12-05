import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

/** Short beep + vibration at level change while this screen is open (web has no lock-screen alerts). */
export function cue() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  if (Platform.OS !== 'web') return;
  try {
    navigator.vibrate?.([400, 200, 400]);
    const Ctx = (window as any).AudioContext ?? (window as any).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.35, 0.7].forEach(t => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.3);
    });
  } catch { /* no audio */ }
}

