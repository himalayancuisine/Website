import ActionForm, { SubmitButton } from '@/components/ActionForm';
import FoodCutouts from '@/components/admin/FoodCutouts';
import MediaUpload from '@/components/admin/MediaUpload';
import { requireAdmin } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { closedDays } from '@/lib/format';
import PasswordForm from '@/components/PasswordForm';
import ConfirmButton from '@/components/admin/ConfirmButton';
import { saveSettings, cleanUploads, deleteOldRecords, makePrintKey } from '../actions';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const H = { fontSize: '1.4rem', margin: '2.25rem 0 1rem' };

export default async function AdminSettings() {
  const { sb } = await requireAdmin();
  const s = await getSettings();
  const priv = await sb.from('private_settings').select('*').eq('id', 1).maybeSingle();
  const printKey = priv.error ? '' : (priv.data?.print_key || '');
  const alerts = priv.error ? (s.hero3d?.alerts || '') : (priv.data?.alert_emails || '');
  const closed = closedDays(s.closed_days);
  return (
    <>
      <h1 style={{ marginBottom: '1rem' }}>Settings</h1>
      <ActionForm action={saveSettings}>
        <div style={{ maxWidth: 700 }}>
          <h2 style={{ ...H, marginTop: 0 }}>Home page</h2>
          <div className="field"><label htmlFor="hero_title">Headline</label><input id="hero_title" name="hero_title" defaultValue={s.hero_title} maxLength={80} /></div>
          <div className="field"><label htmlFor="hero_subtitle">Line under the headline</label><input id="hero_subtitle" name="hero_subtitle" defaultValue={s.hero_subtitle} maxLength={120} /></div>
          <MediaUpload name="hero_video_url" label="Background video (optional)" kind="video" initial={s.hero_video_url} hint="Use an H.264 MP4 (or WebM), 10 to 20 second loop, 1080p, under 15 MB. Videos recorded on an iPhone (HEVC / .mov) may not play, so export as H.264 MP4. It plays muted and starts by itself. Set Background behind the food (below) to Automatic or Background video." />
          <MediaUpload name="hero_image_url" label="Background photo (used when there is no video)" kind="image" initial={s.hero_image_url} hint="A wide, dark-ish food or restaurant photo works best. Without a video or photo the hero is plain dark brown." />
          <div className="panel" style={{ margin: '1rem 0 1.5rem' }}>
            <h3 style={{ fontFamily: 'var(--font-body), sans-serif', fontSize: '1.05rem', marginBottom: '.25rem' }}>3D food scroll</h3>
            <p className="hint" style={{ marginTop: 0 }}>The top of the home page shows a restaurant table in front of your background photo or video. Dishes slide across the table from right to left as the visitor scrolls. Phones and tablets get a lighter version, and visitors who prefer reduced motion see a still picture.</p>
            <label className="check-row" style={{ marginTop: 0, marginBottom: '1rem' }}><input type="checkbox" name="hero3d_enabled" defaultChecked={(s.hero3d || {}).enabled !== false} /><span>Show the 3D food scroll</span></label>
            <label className="check-row" style={{ marginTop: 0, marginBottom: '1rem' }}><input type="checkbox" name="hero3d_layer" defaultChecked={(s.hero3d || {}).layer !== false} /><span>Show the restaurant table picture (dishes slide across it)</span></label>
            <MediaUpload name="hero3d_layer_url" label="Table picture (optional, replaces the built-in one)" kind="image" keepAlpha initial={(s.hero3d || {}).layer_url} hint="A wide PNG or WebP with a transparent top, about 1800 px wide. The table sits at the bottom and the background photo or video shows through the transparent part. Leave empty to use the built-in picture." />
            <FoodCutouts initial={(s.hero3d || {}).items || []} />
            <div className="grid2">
              <div className="field"><label htmlFor="hero_bg">Background behind the food</label>
                <select id="hero_bg" name="hero_bg" defaultValue={(s.hero3d || {}).bg || 'auto'}>
                  <option value="auto">Automatic (video, else photo, else plain)</option>
                  <option value="video">Background video</option>
                  <option value="photo">Background photo</option>
                  <option value="plain">Plain dark brown</option>
                </select></div>
              <div className="field"><label htmlFor="hero3d_shape">Image style</label>
                <select id="hero3d_shape" name="hero3d_shape" defaultValue={(s.hero3d || {}).shape || 'cutout'}>
                  <option value="cutout">Cut-out (transparent background)</option>
                  <option value="round">Round plate (crops any photo to a circle)</option>
                </select></div>
            </div>
          </div>
          <MediaUpload name="about_image_url" label="Restaurant photo (About section, revealed from behind fog as visitors scroll)" kind="image" initial={s.about_image_url} hint="A wide photo of your restaurant, 1600 px or more across, landscape. Until you add one, a built-in terrace picture is shown." />

          <h2 style={H}>Ordering and bookings</h2>
          <div className="checks">
            <label><input type="checkbox" name="accepting_orders" defaultChecked={s.accepting_orders} /> <b>Accept online orders</b></label>
            <label><input type="checkbox" name="reservations_enabled" defaultChecked={s.reservations_enabled} /> Accept reservations</label>
            <label><input type="checkbox" name="catering_enabled" defaultChecked={s.catering_enabled} /> Accept catering requests</label>
          </div>
          <div className="grid2">
            <div className="field"><label htmlFor="tax_percent">Sales tax %</label><input id="tax_percent" name="tax_percent" type="number" step="0.01" defaultValue={(Number(s.tax_rate) * 100).toFixed(2)} /></div>
            <div className="field"><label htmlFor="announcement">Banner across the top</label><input id="announcement" name="announcement" defaultValue={s.announcement} placeholder="Closed Thursday for a private event" /></div>
          </div>

          <h2 style={H}>Restaurant details</h2>
          <div className="grid2">
            <div className="field"><label htmlFor="business_name">Business name</label><input id="business_name" name="business_name" defaultValue={s.business_name} /></div>
            <div className="field"><label htmlFor="phone">Phone</label><input id="phone" name="phone" defaultValue={s.phone} /></div>
          </div>
          <div className="field"><label htmlFor="email">Email shown on the website</label><input id="email" name="email" type="email" defaultValue={s.email} /></div>
          <div className="field"><label htmlFor="alerts">Send alerts to</label><input id="alerts" name="alerts" maxLength={400} defaultValue={alerts} placeholder="kitchen@gmail.com, owner@gmail.com" /><p className="hint">New orders, reservations, messages and feedback are emailed to these addresses (up to 5, separated by commas). Leave empty to use the email above. Use a real inbox here: an address that only forwards to the Gmail the website sends from will not show the email.</p></div>
          <div className="field"><label htmlFor="address">Address</label><textarea id="address" name="address" rows={2} defaultValue={s.address} /></div>
          <div className="field"><label htmlFor="hours">Hours shown on the website</label><textarea id="hours" name="hours" rows={3} defaultValue={s.hours} /></div>
          <div className="grid2">
            <div className="field"><label htmlFor="open_time">Opens (for reservation times)</label><input id="open_time" name="open_time" type="time" defaultValue={s.open_time} /></div>
            <div className="field"><label htmlFor="close_time">Closes</label><input id="close_time" name="close_time" type="time" defaultValue={s.close_time} /></div>
          </div>
          <div className="field"><label htmlFor="closed_dates">Closed on specific dates (holidays, private events)</label><input id="closed_dates" name="closed_dates" defaultValue={s.closed_dates} placeholder="2026-12-25, 2027-01-01" /><span className="hint">Format 2026-12-25, separated by commas. Guests cannot reserve on these dates.</span></div>
          <div className="field"><span className="lbl">Closed on</span>
            <div className="checks">{DAYS.map((d, i) => <label key={d}><input type="checkbox" name="closed" value={i} defaultChecked={closed.includes(i)} /> {d}</label>)}</div></div>

          <h2 style={H}>Story</h2>
          <div className="field"><label htmlFor="story">Our story</label><textarea id="story" name="story" rows={5} defaultValue={s.story} /></div>
          <div className="field"><label htmlFor="philosophy">Philosophy (About page)</label><textarea id="philosophy" name="philosophy" rows={3} defaultValue={s.philosophy} /></div>

          <h2 style={H}>Links</h2>
          <div className="field"><label htmlFor="google_review_url">Google review link</label><input id="google_review_url" name="google_review_url" type="url" defaultValue={s.google_review_url} placeholder="https://g.page/r/..." /><span className="hint">Guests who give 5 stars on the /review page and on the buffet feedback form are sent here. Anyone giving 1 to 4 stars is thanked and their note goes privately to the kitchen. Find the link in your Google Business Profile under &ldquo;Ask for reviews&rdquo;.</span></div>
          <div className="grid2">
            <div className="field"><label htmlFor="instagram_url">Instagram</label><input id="instagram_url" name="instagram_url" type="url" defaultValue={s.instagram_url} /></div>
            <div className="field"><label htmlFor="facebook_url">Facebook</label><input id="facebook_url" name="facebook_url" type="url" defaultValue={s.facebook_url} /></div>
          </div>
          <div className="field"><label htmlFor="doordash_url">DoorDash store link (optional)</label><input id="doordash_url" name="doordash_url" type="url" defaultValue={s.doordash_url} /></div>
          <SubmitButton className="btn">Save settings</SubmitButton>
        </div>
      </ActionForm>
      <div className="panel" id="password" style={{ maxWidth: 700, marginTop: '2.5rem' }}><PasswordForm heading="Change your password" /></div>
      <div className="panel" id="printing" style={{ maxWidth: 700, marginTop: '2.5rem' }}>
        <h2 style={{ fontSize: '1.5rem', marginBottom: '.5rem' }}>Tablet printing</h2>
        <p className="muted">The Himalayan tablet app uses this key to fetch new orders and confirmed reservations and print them. Enter it once in the app under Printer settings. Keep it private: anyone with the key can see incoming orders.</p>
        {printKey
          ? <p><b>Printing key:</b> <code style={{ userSelect: 'all', wordBreak: 'break-all', background: 'var(--soft)', padding: '.2rem .4rem', borderRadius: 6 }}>{printKey}</code></p>
          : <p className="muted"><b>No key yet.</b> {priv.error ? 'Run supabase/update_v9.sql in Supabase first.' : 'Make one below.'}</p>}
        <ConfirmButton action={makePrintKey} label={printKey ? 'Make a new key' : 'Make a printing key'} confirmText={printKey ? 'Make a new key? The tablet will stop printing until you enter the new key in the app.' : ''} />
      </div>
      <div className="panel" style={{ maxWidth: 700, marginTop: '2.5rem' }}>
        <h2 style={{ fontSize: '1.5rem', marginBottom: '.5rem' }}>Maintenance</h2>
        <p className="muted">Unused files: photos and videos you replaced or removed still take up storage. This removes the ones no page uses any more (files added in the last 24 hours are always kept).</p>
        <ConfirmButton action={cleanUploads} label="Remove unused photos and videos" confirmText="Remove every uploaded photo and video that the website no longer uses? This cannot be undone." />
        <p className="muted">Old records: the Privacy Policy says orders and reservations are kept for 4 years and messages and feedback for 2 years. Press this about once a year.</p>
        <ConfirmButton action={deleteOldRecords} label="Delete records past their keep time" confirmText="Delete orders and reservations older than 4 years, and messages and feedback older than 2 years? This cannot be undone." />
      </div>
    </>
  );
}
