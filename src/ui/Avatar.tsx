import { useId, useMemo } from 'react';
import { Image, View, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { C } from '../lib/theme';
import { photoUrl, type AvatarRef } from '../lib/avatars';
import type { Title } from '../core/stats';
import { avatarByKey, BLANK_AVATAR } from './avatarArt';
import { Txt } from './kit';

/** Status bubble colours, by title. Positive titles warm, "cold" blue. */
const BUBBLE: Record<Title['key'], { bg: string; fg: string }> = {
  shark: { bg: '#1F3550', fg: '#fff' },
  hot: { bg: '#FF5A2B', fg: '#fff' },
  regular: { bg: '#2F8F6A', fg: '#fff' },
  rebuys: { bg: '#FFC53A', fg: '#3A2A08' },
  cold: { bg: '#2F8FE0', fg: '#fff' },
};

/** A player's face: his photo, his character, or the neutral figure. Round. */
export function Avatar({ avatar, size = 40, style }: { avatar: AvatarRef; size?: number; style?: ViewStyle }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const url = photoUrl(avatar);
  const xml = useMemo(() => {
    if (url) return null;
    const art = (avatar?.startsWith('av:') && avatarByKey(avatar.slice(3))) || BLANK_AVATAR;
    // gradient/clip ids must be unique on the page (several copies of the same character)
    return art.svg.replace(/\b([gc])_([a-z]+)\b/g, `$1_$2_${uid}`);
  }, [avatar, url, uid]);
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: C.raised }, style]}>
      {url ? (
        <Image source={{ uri: url }} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      ) : (
        <SvgXml xml={xml!} width={size} height={size} />
      )}
    </View>
  );
}

/** The status as a small pill: icon + label. */
export function StatusPill({ title, small }: { title: Title; small?: boolean }) {
  const b = BUBBLE[title.key];
  return (
    <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: b.bg, borderRadius: 999, paddingHorizontal: small ? 7 : 9, paddingVertical: small ? 1 : 3, borderWidth: small ? 0 : 2, borderColor: C.bg }}>
      <Txt size={small ? 11 : 13} weight="bold" color={b.fg}>{`${title.emoji} ${title.label}`}</Txt>
    </View>
  );
}

/** Player card: face, status bubble on its corner, name underneath. */
export function PlayerCard({ avatar, name, title, size = 96 }: { avatar: AvatarRef; name: string; title?: Title | null; size?: number }) {
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <View style={{ width: size, height: size }}>
        <Avatar avatar={avatar} size={size} />
        {title && (
          <View style={{ position: 'absolute', top: -6, end: -size * 0.2 }}>
            <StatusPill title={title} />
          </View>
        )}
      </View>
      <Txt weight="bold" size={size >= 80 ? 22 : 15} center numberOfLines={1} style={{ maxWidth: size + 40 }}>{name}</Txt>
    </View>
  );
}
