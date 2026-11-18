import Link from 'next/link';
import PageHero from '@/components/PageHero';
import { getSettings } from '@/lib/settings';
import { pageMeta, oneLine } from '@/lib/site';
import { telHref } from '@/lib/format';

export const metadata = pageMeta({ title: 'Privacy Policy', description: 'How Himalayan Nepalese & Indian Cuisine collects, uses and protects the information you share on our website.', path: '/privacy' });

const UPDATED = 'November 18, 2026';

export default async function Privacy() {
  const s = await getSettings();
  const contact = s.email
    ? <>email <a href={`mailto:${encodeURIComponent(s.email)}`}>{s.email}</a> or call <a href={telHref(s.phone)}>{s.phone}</a></>
    : <>call <a href={telHref(s.phone)}>{s.phone}</a></>;
  return (
    <>
      <PageHero title="Privacy Policy" sub={`Last updated ${UPDATED}`} />
      <section className="section">
        <div className="wrap prose" style={{ maxWidth: 760 }}>
          <p>This policy explains what information {s.business_name} (&quot;we&quot;) collects through this website, why, and what you can ask us to do with it. We are a restaurant at {oneLine(s.address)}.</p>

          <h2>What we collect</h2>
          <ul>
            <li><b>Online orders:</b> your name, phone number, email address if you give one, the dishes you choose, your pickup time and any note for the kitchen.</li>
            <li><b>Reservations and catering requests:</b> your name, phone number, email address if you give one, the date, time, number of guests and any notes.</li>
            <li><b>Messages and feedback:</b> what you write to us, your star rating, and your name and email address if you choose to give them.</li>
            <li><b>Technical information:</b> to stop abuse, such as automated fake orders, we keep a scrambled (one-way encoded) form of your device identifier, network address, phone number and email address for up to 2 days. It cannot be turned back into the original details.</li>
          </ul>
          <p>We do not take payments online, so we never see or store card details. You pay at the restaurant.</p>

          <h2>How we use it</h2>
          <ul>
            <li>To prepare your order and contact you if there is a problem with it.</li>
            <li>To send you one confirmation email for an order or reservation, if you gave an email address.</li>
            <li>To answer your messages, plan catering and improve our food and service.</li>
            <li>To keep the website safe from spam and abuse.</li>
          </ul>
          <p>We do not sell your information, and we do not send you marketing emails.</p>

          <h2>Cookies and storage on your device</h2>
          <ul>
            <li><b>Your cart</b> is kept in your browser so it is still there when you come back. If you tick &quot;Save my details on this device&quot;, your name, phone and email are kept in your browser too. You can clear them at any time by unticking the box or clearing your browser data.</li>
            <li><b>A device cookie</b> (a random code) helps us limit how many orders and forms can be sent from one device. It lasts one year.</li>
            <li>We do not use advertising or tracking cookies.</li>
          </ul>

          <h2>Who helps us run the website</h2>
          <p>We use a small number of service providers who process information on our behalf: Vercel (website hosting), Supabase (our database and file storage) and Google (Gmail, which sends our emails). The map on our website is provided by Google Maps; when you view it, Google receives your request as it would for any website that shows a map.</p>

          <h2>How long we keep it</h2>
          <p>We keep order and reservation records for up to 4 years for our business and tax records, and messages and feedback for up to 2 years. After that they are deleted.</p>

          <h2>Your choices</h2>
          <p>You can ask us to show you, correct or delete the information we hold about you. To do so, {contact}. We may need to keep some order records where the law requires it.</p>

          <h2>Children</h2>
          <p>Our website is not meant for children under 13, and we do not knowingly collect their information.</p>

          <h2>Changes</h2>
          <p>If we change this policy we will update this page and the date at the top.</p>

          <p style={{ marginTop: '2rem' }}><Link href="/" className="btn line">Back to the website</Link></p>
        </div>
      </section>
    </>
  );
}
