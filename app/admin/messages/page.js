import Link from 'next/link';
import AutoRefresh from '@/components/AutoRefresh';
import DeleteButton from '@/components/admin/DeleteButton';
import { requireAdmin } from '@/lib/auth';
import { setMessageHandled, setFeedbackResolved, deleteMessage, deleteFeedback } from '../actions';
import { when, dateLong, telHref, stars } from '@/lib/format';

const STEP = 100;

export default async function Inbox({ searchParams }) {
  const { sb } = await requireAdmin();
  const sp = await searchParams;
  // Open items first, newest first. "Show more" loads the next 100 of each list.
  const nm = Math.min(Math.max(Number(sp.m) || STEP, STEP), 2000), nf = Math.min(Math.max(Number(sp.f) || STEP, STEP), 2000);
  const [{ data: m, count: mc }, { data: f, count: fc }] = await Promise.all([
    sb.from('messages').select('*', { count: 'exact' }).order('handled').order('created_at', { ascending: false }).limit(nm),
    sb.from('feedback').select('*', { count: 'exact' }).order('resolved').order('created_at', { ascending: false }).limit(nf),
  ]);
  const messages = m ?? [], feedback = f ?? [];
  return (
    <>
      <AutoRefresh seconds={60} />
      <h1 style={{ marginBottom: '1.5rem' }}>Inbox</h1>
      <h2 style={{ fontSize: '1.4rem', marginBottom: '.75rem' }}>Messages and catering requests <span className="muted" style={{ fontSize: '1rem' }}>({mc ?? messages.length})</span></h2>
      {!messages.length && <p className="muted">Nothing yet.</p>}
      {messages.map((x) => (
        <div className="order" key={x.id} style={{ opacity: x.handled ? .6 : 1 }}>
          <div className="order-top"><b>{x.name} <span className="badge">{x.kind === 'catering' ? 'Catering' : 'Message'}</span></b><span className="muted">{when(x.created_at)}</span></div>
          <div className="muted">{x.phone && <a href={telHref(x.phone)}>{x.phone}</a>} {x.email && <>&nbsp;<a href={`mailto:${encodeURIComponent(x.email)}`}>{x.email}</a></>}</div>
          {x.kind === 'catering' && <p style={{ margin: '.5rem 0 0' }}><b>{x.event_date && dateLong(x.event_date)}</b> &nbsp; {x.guests} guests</p>}
          <p style={{ margin: '.5rem 0 .75rem', whiteSpace: 'pre-wrap' }}>{x.message}</p>
          <div className="row">
            <form action={setMessageHandled}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="handled" value={String(x.handled)} />
              <button className="btn sm line">{x.handled ? 'Reopen' : 'Mark handled'}</button></form>
            <DeleteButton action={deleteMessage} id={x.id} confirmText="Delete this message for good? Use this for spam. This cannot be undone." />
          </div>
        </div>
      ))}
      {(mc || 0) > messages.length && <Link className="btn sm line" href={`/admin/messages?m=${nm + STEP}&f=${nf}`}>Show more messages</Link>}

      <h2 style={{ fontSize: '1.4rem', margin: '2.5rem 0 .75rem' }}>Private feedback <span className="muted" style={{ fontSize: '1rem' }}>({fc ?? feedback.length})</span></h2>
      {!feedback.length && <p className="muted">Nothing yet. Feedback from the /review page lands here.</p>}
      {feedback.map((x) => (
        <div className="order" key={x.id} style={{ opacity: x.resolved ? .6 : 1 }}>
          <div className="order-top"><b>{x.name || 'Anonymous'} {x.rating && <span className="stars">{stars(x.rating)}</span>}</b><span className="muted">{when(x.created_at)}</span></div>
          {x.email && <div className="muted"><a href={`mailto:${encodeURIComponent(x.email)}`}>{x.email}</a></div>}
          <p style={{ margin: '.5rem 0 .75rem', whiteSpace: 'pre-wrap' }}>{x.message}</p>
          <div className="row">
            <form action={setFeedbackResolved}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="resolved" value={String(x.resolved)} />
              <button className="btn sm line">{x.resolved ? 'Reopen' : 'Mark resolved'}</button></form>
            <DeleteButton action={deleteFeedback} id={x.id} confirmText="Delete this feedback for good? Use this for spam. This cannot be undone." />
          </div>
        </div>
      ))}
      {(fc || 0) > feedback.length && <Link className="btn sm line" href={`/admin/messages?m=${nm}&f=${nf + STEP}`}>Show more feedback</Link>}
    </>
  );
}
