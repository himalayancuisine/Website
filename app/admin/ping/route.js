// Called by the dashboard when the signed-in person clicks or types, so the middleware records activity.
// Returns nothing; the work happens in middleware.js.
export function POST() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
