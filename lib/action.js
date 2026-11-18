// Wraps a server action so errors come back as messages instead of crashing the page.
// Works for forms using <ActionForm> (prevState, formData) and plain <form action> (formData).
export async function run(a, b, handler) {
  const fd = b ?? a;
  try {
    const r = await handler(fd);
    return r ?? { ok: true, message: 'Saved.' };
  } catch (e) {
    const d = String(e?.digest || '');
    if (d.startsWith('NEXT_REDIRECT') || d.startsWith('NEXT_NOT_FOUND')) throw e;
    console.error('[action]', e);
    // Messages written for people (thrown on purpose with new Error('...')) are shown. Anything unexpected,
    // such as a database or programming error, shows a general message and the details stay in the server log.
    const ours = e instanceof Error && e.constructor === Error && !e.code && !/\b(relation|column|violates|syntax|undefined|null|fetch|ECONN|JSON)\b/i.test(e.message);
    return { error: ours ? e.message : 'Something went wrong. Please try again, or call us if it keeps happening.' };
  }
}
