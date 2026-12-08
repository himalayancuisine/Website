import Link from 'next/link';
import HeroVideo from '@/components/HeroVideo';
import HeroScene from '@/components/HeroScene';
import { DEFAULT_LAYER } from '@/lib/scene';
import { restaurantLd, ldScript } from '@/lib/schema';
import { oneLine } from '@/lib/site';
import FogReveal from '@/components/FogReveal';
import DishCard from '@/components/DishCard';
import GalleryGrid from '@/components/GalleryGrid';
import PostCard from '@/components/PostCard';
import ReviewCards from '@/components/ReviewCards';
import BookingTabs from '@/components/BookingTabs';
import ReservationForm from '@/components/ReservationForm';
import { readSchedule } from '@/lib/schedule';
import CateringForm from '@/components/CateringForm';
import ActionForm, { SubmitButton } from '@/components/ActionForm';
import Icon from '@/components/Icon';
import InfoList, { MapEmbed, directionsUrl } from '@/components/InfoList';
import { submitContact } from '@/app/actions';
import { createClient } from '@/lib/supabase/server';
import { getSettings } from '@/lib/settings';
import { telHref, todayISO, addDays, stars } from '@/lib/format';
import { media } from '@/lib/media';

export async function generateMetadata() {
  const s = await getSettings();
  const description = `Nepali and Indian restaurant at ${oneLine(s.address)}. Momos, curries, biryani and fresh tandoor naan. Eat in or order online for pickup.`;
  return { alternates: { canonical: '/' }, description, openGraph: { type: 'website', url: '/', siteName: 'Himalayan Nepalese & Indian Cuisine', locale: 'en_US', title: 'Himalayan Nepalese & Indian Cuisine | Restaurant in San Marcos, TX', description, images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Himalayan Nepalese & Indian Cuisine, San Marcos, TX' }] } };
}

export default async function Home() {
  const sb = await createClient();
  const s = await getSettings();
  const [{ data: cats }, { data: picked }, { data: reviews }, homeGallery, { count: galleryTotal }, homePosts, { count: postTotal }] = await Promise.all([
    sb.from('menu_categories').select('id,sort_order').eq('visible', true).order('sort_order'),
    sb.from('menu_items').select('*').eq('featured', true).order('sort_order'),
    sb.from('reviews').select('*').order('created_at', { ascending: false }),
    sb.from('gallery_items').select('*').eq('show_on_home', true).order('sort_order').order('created_at', { ascending: false }).limit(12),
    sb.from('gallery_items').select('id', { count: 'exact', head: true }),
    sb.from('posts').select('title,slug,excerpt,cover_url,cover_alt,published_at,body').eq('show_on_home', true).order('published_at', { ascending: false }).limit(3),
    sb.from('posts').select('id', { count: 'exact', head: true }),
  ]);
  // Before the blog update has been applied to the database, show the newest articles instead.
  let posts = homePosts.data;
  if (homePosts.error) ({ data: posts } = await sb.from('posts').select('title,slug,excerpt,cover_url,published_at,body').order('published_at', { ascending: false }).limit(3));
  // Before the gallery update has been applied to the database, fall back to the newest photos.
  let gallery = homeGallery.data;
  if (homeGallery.error) ({ data: gallery } = await sb.from('gallery_items').select('*').order('sort_order').order('created_at', { ascending: false }).limit(8));

  // Background behind the 3D food: the admin picks video, photo or plain. "auto" uses a video, else a photo, else plain.
  const h3 = s.hero3d || {};
  const bgMode = h3.bg || 'auto';
  const heroVideo = !!s.hero_video_url && ['auto', 'video'].includes(bgMode);
  const heroImage = !heroVideo && !!s.hero_image_url && ['auto', 'photo'].includes(bgMode);

  // The menu shown here is whatever the admin ticked "Show on home page" for. Until they pick, show the first few dishes.
  const order = Object.fromEntries((cats || []).map((c, i) => [c.id, i]));
  let dishes = (picked || []).filter((i) => order[i.category_id] !== undefined);
  if (!dishes.length) {
    const { data } = await sb.from('menu_items').select('*').order('sort_order').limit(24);
    dishes = (data || []).filter((i) => order[i.category_id] !== undefined).slice(0, 8);
  }
  dishes.sort((a, b) => order[a.category_id] - order[b.category_id] || a.sort_order - b.sort_order);

  const avg = reviews?.length ? reviews.reduce((n, r) => n + r.rating, 0) / reviews.length : 0;
  const today = todayISO();
  const ld = restaurantLd(s, {
    ...(reviews?.length ? {
      aggregateRating: { '@type': 'AggregateRating', ratingValue: avg.toFixed(1), reviewCount: reviews.length, bestRating: 5, worstRating: 1 },
    } : {}),
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={ldScript(ld)} />

      <HeroScene items={h3.enabled === false ? [] : (h3.items || [])} shape={h3.shape} layer={h3.layer === false ? null : (h3.layer_url || DEFAULT_LAYER)} strip={
        <div className="info-strip">
          <div className="wrap">
            <div><small>Hours</small>{s.hours.split('\n').map((l) => <span className="hours-line" key={l}>{l}</span>)}</div>
            <div><small>Address</small>{s.address.replace(/\n/g, ', ')}</div>
            <div className="strip-phone"><small>Phone</small><a className="num" href={telHref(s.phone)}>{s.phone}</a><a className="call-fab" href={telHref(s.phone)} aria-label={`Call ${s.phone}`}><Icon name="phone" size={22} /></a></div>
          </div>
        </div>
      } bg={<>
        {heroVideo ? <HeroVideo src={s.hero_video_url} poster={s.hero_image_url} /> : heroImage ? <img className="hero-video" src={media(s.hero_image_url, 1600)} alt="" /> : null}
        {(heroVideo || heroImage) && <div className="hero-shade" />}
      </>}>
        <div className="hero-main">
          <div className="wrap hero-content">
            <h1>{s.hero_title}</h1>
            {s.hero_subtitle && <p className="lede">{s.hero_subtitle}</p>}
            <div className="actions">
              <Link href="/menu" className="btn gold">Order Now</Link>
              {s.reservations_enabled && <Link href="/reservations" className="btn line">Make a Reservation</Link>}
            </div>
          </div>
        </div>
      </HeroScene>

      <section id="about" className="section">
        <div className="wrap">
          <div className="about-intro">
            <div className="sec-head"><h2>About Us</h2></div>
            <p className="lead">{s.story}</p>
            {s.philosophy && <p>{s.philosophy}</p>}
            <p><Link href="/about" className="more-link">More about us</Link> &middot; <Link href="/buffet" className="more-link">Our Buffet</Link></p>
          </div>
          <FogReveal src={s.about_image_url || '/about-restaurant.jpg'} alt="Inside Himalayan Nepalese & Indian Cuisine, San Marcos" />
        </div>
      </section>

      <section id="menu" className="section soft">
        <div className="wrap">
          <div className="sec-head">
            <h2>Our Menu</h2><p>Add your favorites and check out as a guest. You pay at the restaurant.</p>
          </div>
          <div className="dish-grid" style={{ marginTop: 0 }}>
            {dishes.map((i) => <DishCard key={i.id} item={i} canOrder={s.accepting_orders} />)}
          </div>
          {!s.accepting_orders && <div className="error" style={{ marginTop: '1.5rem' }}>We are not taking online orders right now. Please call {s.phone}.</div>}
          <div className="btn-row" style={{ justifyContent: 'center', marginTop: '2rem' }}><Link href="/menu" className="btn line">See more dishes</Link></div>
        </div>
      </section>

      <section id="gallery" className="section">
        <div className="wrap">
          <div className="sec-head"><h2>Gallery</h2></div>
          {gallery?.length ? <GalleryGrid items={gallery} filters={false} /> : <p className="lead">Photos of our food and restaurant are coming soon.</p>}
          {(galleryTotal || 0) > (gallery?.length || 0) && <div className="btn-row" style={{ justifyContent: 'center', marginTop: '2rem' }}><Link href="/gallery" className="btn line">Show more</Link></div>}
        </div>
      </section>

      <section id="reservation" className="section soft">
        <div className="wrap split" style={{ alignItems: 'start' }}>
          <div>
            <div className="sec-head"><h2>Reservations and Catering</h2></div>
            <p className="lead">Book a table for dinner, reserve space for an event, or ask us to cater yours.</p>
            <div className="info-item"><span className="icon-badge"><Icon name="clock" size={22} /></span><div><h3>Opening hours</h3><p className="pre">{s.hours}</p></div></div>
            <div className="info-item"><span className="icon-badge"><Icon name="phone" size={22} /></span><div><h3>Prefer to call?</h3><p><a href={telHref(s.phone)}>{s.phone}</a></p></div></div>
            <p className="muted">We confirm every reservation by phone or email. Your table is not held until you hear from us.</p>
          </div>
          <BookingTabs
            reserve={s.reservations_enabled
              ? <ReservationForm schedule={readSchedule(s)} minDate={today} maxDate={addDays(today, 180)} />
              : <div className="form-card"><h3>Online reservations are paused</h3><p className="muted">Please call <a href={telHref(s.phone)}>{s.phone}</a> and we will book you in.</p></div>}
            catering={s.catering_enabled
              ? <CateringForm minDate={today} />
              : <div className="form-card"><h3>Catering requests are paused</h3><p className="muted">Please call <a href={telHref(s.phone)}>{s.phone}</a>.</p></div>}
          />
        </div>
      </section>

      <section id="testimonials" className="section">
        <div className="wrap">
          <div className="sec-head center"><h2>Testimonials</h2><p>What our guests say about us.</p></div>
          {reviews?.length ? (
            <>
              <div className="score" style={{ justifyContent: 'center' }}><b>{avg.toFixed(1)}</b><div><span className="stars">{stars(Math.round(avg))}</span><div className="muted">{reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}</div></div></div>
              <ReviewCards reviews={reviews.slice(0, 6)} />
            </>
          ) : <p className="lead" style={{ textAlign: 'center', marginInline: 'auto' }}>Be the first to share your experience.</p>}
          <div className="btn-row" style={{ justifyContent: 'center', marginTop: '2rem' }}>
            {s.google_review_url && <a className="btn rust" href={s.google_review_url} target="_blank" rel="noopener noreferrer">Review us on Google</a>}
            <Link className="btn line" href="/review">Share feedback</Link>
          </div>
        </div>
      </section>

      <section id="blog" className="section soft">
        <div className="wrap">
          <div className="sec-head sec-row"><h2>From our blog</h2>{(postTotal || 0) > (posts?.length || 0) && <Link href="/blog" className="btn line sm">See more</Link>}</div>
          {posts?.length ? <div className="post-grid">{posts.map((p) => <PostCard key={p.slug} p={p} />)}</div> : <p className="lead">New stories are coming soon.</p>}
          {(postTotal || 0) > (posts?.length || 0) && <div className="btn-row" style={{ justifyContent: 'center', marginTop: '2rem' }}><Link href="/blog" className="btn rust">See more articles</Link></div>}
        </div>
      </section>

      <section id="contact" className="section">
        <div className="wrap split" style={{ alignItems: 'start' }}>
          <div>
            <div className="sec-head"><h2>Contact Us</h2></div>
            <InfoList s={s} />
            <div className="btn-row" style={{ marginTop: '1.5rem' }}>
              <a className="btn rust" href={directionsUrl(s)} target="_blank" rel="noopener noreferrer">Get directions</a>
              <a className="btn line" href={telHref(s.phone)}>Call us</a>
            </div>
            <div className="map-card"><MapEmbed s={s} /></div>
          </div>
          <ActionForm action={submitContact} className="form-card" resetOnSuccess>
            <h3 style={{ fontFamily: 'var(--font-display), serif', fontSize: '1.7rem', marginBottom: '1rem' }}>Send us a message</h3>
            <p className="req-note"><b>*</b> Required</p>
            <div className="form-grid">
              <div className="field"><label htmlFor="m-name">Name</label><input id="m-name" name="name" required autoComplete="off" placeholder="Your full name" /></div>
              <div className="field"><label htmlFor="m-phone">Phone (optional)</label><input id="m-phone" name="phone" type="tel" autoComplete="off" placeholder="(512) 555-0123" /></div>
              <div className="field full"><label htmlFor="m-email">Email</label><input id="m-email" name="email" type="email" required autoComplete="off" placeholder="you@example.com" /></div>
              <div className="field full"><label htmlFor="m-msg">Message</label><textarea id="m-msg" name="message" rows={4} required maxLength={2000} placeholder="How can we help?" /></div>
            </div>
            <input className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
            <SubmitButton className="btn rust" pendingText="Sending...">Send message</SubmitButton>
          </ActionForm>
        </div>
      </section>

    </>
  );
}
