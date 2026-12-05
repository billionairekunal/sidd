// A share that arrives before the service worker is running lands here: open Add Expense without the photo.
export function POST(req) {
  return Response.redirect(new URL("/expenses/add?shared=0", req.url), 303);
}
