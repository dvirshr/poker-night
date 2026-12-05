import { useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from './supabase';

/** What a profile stores: "av:<key>" (built-in character), "img:<uid>/<ms>.jpg" (own photo) or null. */
export type AvatarRef = string | null;

const BUCKET = 'avatars';
const SIZE = 256; // px, square; ~20 KB as JPEG

export const photoUrl = (ref: AvatarRef) =>
  ref?.startsWith('img:') ? supabase.storage.from(BUCKET).getPublicUrl(ref.slice(4)).data.publicUrl : null;

// ---------- avatars of a group's players, shared by every screen ----------
// player id -> avatar of the account behind it (guests: none). Loaded per group, kept for the session.
const cache = new Map<string, Map<string, AvatarRef>>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

async function loadGroup(groupId: string) {
  const { data, error } = await supabase.from('players').select('id, profile:profiles(avatar)').eq('group_id', groupId);
  if (error) return; // offline: keep what we have
  const m = new Map<string, AvatarRef>();
  for (const r of (data ?? []) as any[]) m.set(r.id, (Array.isArray(r.profile) ? r.profile[0]?.avatar : r.profile?.avatar) ?? null);
  cache.set(groupId, m);
  emit();
}

/** Avatars of a group's players by player id. */
export function useGroupAvatars(groupId: string | undefined): Map<string, AvatarRef> {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick(t => t + 1);
    listeners.add(l);
    if (groupId) void loadGroup(groupId);
    return () => { listeners.delete(l); };
  }, [groupId]);
  return (groupId && cache.get(groupId)) || new Map();
}

/** After I change my avatar: refresh every group already loaded. */
function refreshAll() {
  for (const g of cache.keys()) void loadGroup(g);
}

// ---------- my own avatar ----------
export async function myAvatar(uid: string): Promise<AvatarRef> {
  const { data } = await supabase.from('profiles').select('avatar').eq('id', uid).maybeSingle();
  return (data?.avatar as AvatarRef) ?? null;
}

/** Built-in character or none. Removes my previous photo, if any. */
export async function setMyAvatar(uid: string, ref: AvatarRef, previous: AvatarRef): Promise<string | null> {
  const { error } = await supabase.from('profiles').update({ avatar: ref }).eq('id', uid);
  if (error) return error.message;
  if (previous?.startsWith('img:') && previous !== ref) await supabase.storage.from(BUCKET).remove([previous.slice(4)]);
  refreshAll();
  return null;
}

/**
 * Pick (or take) a photo, crop the middle square, shrink to 256 px, upload to my folder and set it.
 * Returns the new ref, null when the player cancelled, or throws with a message.
 */
export async function pickMyPhoto(uid: string, previous: AvatarRef, source: 'library' | 'camera'): Promise<AvatarRef> {
  if (source === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error('אין הרשאה למצלמה. אפשר לאשר בהגדרות הטלפון');
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];

  const side = Math.min(a.width, a.height);
  const ctx = ImageManipulator.manipulate(a.uri);
  if (a.width !== a.height) ctx.crop({ originX: Math.floor((a.width - side) / 2), originY: Math.floor((a.height - side) / 2), width: side, height: side });
  ctx.resize({ width: SIZE, height: SIZE });
  const img = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  if (!img.base64) throw new Error('התמונה לא עובדה. לנסות תמונה אחרת');

  const path = `${uid}/${Date.now()}.jpg`;
  const up = await supabase.storage.from(BUCKET).upload(path, base64ToBytes(img.base64), { contentType: 'image/jpeg', upsert: false });
  if (up.error) throw new Error(up.error.message);
  const ref = `img:${path}`;
  const err = await setMyAvatar(uid, ref, previous);
  if (err) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw new Error(err);
  }
  return ref;
}

/** Before deleting the account: remove my photos (the database row forgets the avatar by itself). */
export async function removeMyPhotos(uid: string) {
  const { data } = await supabase.storage.from(BUCKET).list(uid);
  if (data?.length) await supabase.storage.from(BUCKET).remove(data.map(f => `${uid}/${f.name}`));
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^,]+,/, '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) | ((B64.indexOf(clean[i + 2]) & 63) << 6) | (B64.indexOf(clean[i + 3]) & 63);
    out[o++] = (n >> 16) & 255;
    if (clean[i + 2] !== undefined) out[o++] = (n >> 8) & 255;
    if (clean[i + 3] !== undefined) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}
