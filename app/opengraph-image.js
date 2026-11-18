import { ImageResponse } from 'next/og';
import { getSettings } from '@/lib/settings';
import { oneLine } from '@/lib/site';

export const alt = 'Himalayan Nepalese & Indian Cuisine, San Marcos, TX';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 3600; // picks up a changed address within the hour

// Default share card for every page that has no image of its own.
export default async function Image() {
  const s = await getSettings();
  const where = oneLine(s.address).replace(/,?\s*TX\s*\d{5}.*$/, ', TX');
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', background: '#2b1810', padding: 80, color: '#fff', borderBottom: '16px solid #ffd21a' }}>
        <div style={{ display: 'flex', fontSize: 110, fontWeight: 700 }}>Himalayan</div>
        <div style={{ display: 'flex', fontSize: 38, letterSpacing: 8, color: '#ffd21a', textTransform: 'uppercase', marginTop: 8 }}>Nepalese &amp; Indian Cuisine</div>
        <div style={{ display: 'flex', fontSize: 36, color: '#e6d9cf', marginTop: 48 }}>Momos, curries, biryani and tandoor naan · {where}</div>
      </div>
    ),
    size
  );
}
