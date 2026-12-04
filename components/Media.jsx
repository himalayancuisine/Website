import { media } from '@/lib/media';

// The admin's photo when one is uploaded, otherwise whatever fallback the page provides.
export default function Media({ src, alt, fallback = null }) {
  return src ? <img className="media" src={media(src, 960)} alt={alt} loading="lazy" decoding="async" /> : fallback;
}
