import type { BlobInput } from 'cortico/core/types.ts';
import { record, type ObjectData } from './town.ts';

type ImageKind = 'sprite' | 'place';
export type TownImage = { url: string; label: string; kind: ImageKind };

const HOSTS = ['fishbowltown.com', 'www.fishbowltown.com', 'api.fishbowltown.com'];

function townMediaUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || !value) return;
  try {
    const url = new URL(value, 'https://fishbowltown.com');
    if (url.protocol === 'https:' && HOSTS.includes(url.hostname) && !url.username && !url.password
      && !url.port && !url.search && !url.hash) return url;
  } catch { /* Invalid URL. */ }
}

export function safeSpriteImageUrl(value: unknown): string | undefined {
  const url = townMediaUrl(value);
  const match = url?.pathname.match(/^\/town\/api\/outside\/look\/img\/([\w.~:%-]+)\/([\w.~:%-]+)\/(full|face|angles)\.webp$/u);
  if (url?.hostname !== 'fishbowltown.com' || !match) return;
  try {
    if (match.slice(1, 3).every((part) => /^[\w.~:-]+$/u.test(decodeURIComponent(part)))) return url.href;
  } catch { /* Invalid encoded segment. */ }
}

function placeUrl(value: unknown): string | undefined {
  const url = townMediaUrl(value);
  if (url && /^\/town\/api\/outside\/isle\/pic\/[a-f0-9]{12}\.(jpg|png)$/u.test(url.pathname)) return url.href;
}

export function placeImages(data: ObjectData, redact: (text: string) => string): TownImage[] {
  if (!Array.isArray(data.pics)) return [];
  return data.pics.slice(0, 2).flatMap((item, index) => {
    const url = placeUrl(record(item) ? item.url : item);
    const label = record(item) && typeof item.alt === 'string' ? redact(item.alt).slice(0, 160) : `岛上图片 ${index + 1}`;
    return url ? [{ url, label, kind: 'place' }] : [];
  });
}

async function fetchImage(image: TownImage, signal: AbortSignal): Promise<Extract<BlobInput, { bytes: Uint8Array }> | undefined> {
  const url = image.kind === 'sprite' ? safeSpriteImageUrl(image.url)
    : image.kind === 'place' ? placeUrl(image.url) : undefined;
  if (!url) return;
  const cap = image.kind === 'sprite' ? 128 * 1024 : 2 * 1024 * 1024;
  const allowed = image.kind === 'sprite' ? ['image/webp'] : ['image/jpeg', 'image/png', 'image/webp'];
  try {
    const response = await fetch(url, {
      headers: { Accept: allowed.join(', ') },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(4_000)]),
    });
    const mime = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (!response.ok || !mime || !allowed.includes(mime) || Number(response.headers.get('content-length')) > cap) {
      await response.body?.cancel();
      return;
    }
    const reader = response.body?.getReader();
    if (!reader) return;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cap) {
        await reader.cancel();
        return;
      }
      chunks.push(value);
    }
    if (size) return { bytes: Buffer.concat(chunks, size), mime, fallbackText: image.label };
  } catch { /* Text and captions remain available if a picture fails. */ }
}

export async function imageFiles(images: TownImage[], signal: AbortSignal) {
  return (await Promise.all(images.map((image) => fetchImage(image, signal)))).filter((image) => image !== undefined);
}

export async function panelImage(image: TownImage, signal: AbortSignal): Promise<ObjectData> {
  const picture = await fetchImage(image, signal);
  return picture ? { $binary: { mime: picture.mime, base64: Buffer.from(picture.bytes).toString('base64') } }
    : { message: '图片暂时无法加载。' };
}
