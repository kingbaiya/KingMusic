import { readHTTPS } from '../lx/lx-request.mjs';
import { artworkURL } from '../../shared/theme.mjs';
let active = 0;
export async function coverSample(body, read = readHTTPS) {
  const url = artworkURL(body?.url);
  if (!url || active >= 3) return {};
  active++;
  try {
    const r = await read(url, { includeRaw: true, limit: 2 * 1024 * 1024 });
    if (r.statusCode !== 200) return {};
    const raw = r.raw,
      head = Buffer.from(raw.slice(0, 20), 'base64');
    const mime = raw.startsWith('/9j/')
      ? 'jpeg'
      : raw.startsWith('iVBORw0KGgo')
        ? 'png'
        : head.toString('ascii', 0, 4) === 'RIFF' &&
            head.toString('ascii', 8, 12) === 'WEBP'
          ? 'webp'
          : null;
    return mime ? { image: 'data:image/' + mime + ';base64,' + raw } : {};
  } catch {
    return {};
  } finally {
    active--;
  }
}
