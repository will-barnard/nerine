// Image URL for a content key, same rules as the storefront's site store:
//   uploads/…            photos added in petal hq, always from the bucket
//   <uuid>/<file>        imported Squarespace photos: their CDN until the
//                        archive is copied to the bucket and the mode flipped
export function mediaUrl(key, source, width = 300) {
  if (!key) return '';
  if (/^https?:/.test(key)) return key;
  if (key.startsWith('uploads/')) return `/api/media/${key}`;
  if (source?.mode === 'bucket') return `/api/media/sqsp/${key}`;
  return `${source?.imageBase || ''}${key}?format=${width}w`;
}

export const cents = (c) => (c == null ? '—' : `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`);
