// Bank pomysłów – Worker (szkielet; aplikację buduje agent według CLAUDE.md i zgłoszenia #1)
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/zdrowie') return Response.json({ ok: true });
    return env.ASSETS.fetch(request);
  },
};
