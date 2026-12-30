/*
 * Vercel function: gives the game short-lived logins for a relay (TURN) server, so Friend Room also works
 * on networks that block direct connections, such as mobile data. The provider's secret stays on the server.
 *
 * Set one of these pairs in Vercel under Settings > Environment Variables, then redeploy:
 *   Cloudflare:  TURN_KEY_ID + TURN_KEY_API_TOKEN     Metered:  METERED_DOMAIN (you.metered.live) + METERED_API_KEY
 * With neither set it answers { relay: false } and the game only tries direct connections.
 */
const TTL = 6 * 3600; // seconds; long enough to wait for a friend and play

async function relayServers(env) {
  const opt = { signal: AbortSignal.timeout(4000) };
  if (env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID.trim())}/credentials/generate-ice-servers`, {
      ...opt, method: 'POST', body: JSON.stringify({ ttl: TTL }),
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN.trim()}`, 'Content-Type': 'application/json' },
    });
    if (!r.ok) throw new Error('Cloudflare answered ' + r.status);
    return (await r.json()).iceServers;
  }
  if (env.METERED_DOMAIN && env.METERED_API_KEY) {
    const r = await fetch(`https://${env.METERED_DOMAIN.trim()}/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_API_KEY.trim())}`, opt);
    if (!r.ok) throw new Error('Metered answered ' + r.status);
    return r.json();
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const from = req.headers['sec-fetch-site']; // keeps other websites from using this relay allowance
  if (req.method !== 'GET' || (from && from !== 'same-origin' && from !== 'none')) return res.status(403).json({ relay: false });
  try {
    const iceServers = await relayServers(process.env);
    return res.status(200).json(Array.isArray(iceServers) ? { relay: true, iceServers } : { relay: false });
  } catch (e) {
    console.error('Relay login failed:', e.message);
    return res.status(200).json({ relay: false, error: true });
  }
}
