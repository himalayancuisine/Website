import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createPublicClient } from '@/lib/supabase/public';
import { readSchedule, hoursLines } from '@/lib/schedule';
import { todayISO } from '@/lib/format';

const fallback = {
  business_name: 'Himalayan Nepalese & Indian Cuisine',
  phone: '(512) 748-0104', email: '',
  address: '102 Wonder World Drive Suite 201\nSan Marcos, TX 78666',
  hours: 'Monday to Saturday: 12:00 PM to 9:00 PM\nSunday: Closed',
  open_time: '12:00', close_time: '21:00', closed_days: '0',
  story: '', philosophy: '',
  hero_title: 'Himalayan flavors, made from scratch.',
  hero_subtitle: 'Nepali and Indian cooking in San Marcos.',
  hero_video_url: null, hero_image_url: null, about_image_url: null,
  instagram_url: '', facebook_url: '', google_review_url: '', doordash_url: '',
  announcement: '', closed_dates: '', connect: {}, hero3d: {}, tax_rate: 0.0825,
  accepting_orders: true, reservations_enabled: true, catering_enabled: true,
};

// Settings change rarely, so they are kept for 5 minutes instead of being read on every page view.
// Saving anything in the dashboard clears this right away (revalidateTag('settings') in app/admin/actions.js).
const readSettings = unstable_cache(async () => {
  const { data, error } = await createPublicClient().from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error; // not cached, so the next visit tries again
  return data || {};
}, ['site-settings'], { revalidate: 300, tags: ['settings'] });

export const getSettings = cache(async () => {
  try {
    const s = { ...fallback, ...(await readSettings()) };
    if (s.schedule) s.hours = hoursLines(readSchedule(s), todayISO()).join('\n');
    return s;
  } catch {
    return fallback;
  }
});
