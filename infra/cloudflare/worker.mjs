export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return Response.json({ ok: true, service: 'devcourt-cloud-gateway', version: '0.8.0' });
    if (url.pathname === '/ready') {
      const configured = Boolean(env.DEVCOURT_DATABASE_URL && env.DEVCOURT_EVIDENCE_BUCKET);
      return Response.json({ ready: configured, components: { database: Boolean(env.DEVCOURT_DATABASE_URL), evidence: Boolean(env.DEVCOURT_EVIDENCE_BUCKET) } }, { status: configured ? 200 : 503 });
    }
    return new Response('DevCourt Cloud gateway skeleton', { status: 404 });
  }
};
