/*
 * Cloudflare Pages Function — authenticated proxy to the 8x8 AWS Lambda.
 * Route: /api/led  (POST for icon/power commands, GET ?current=1 for the current icon)
 *
 * This is the web-side equivalent of the three request(...) blocks in
 * modules/MMM-8x8/node_helper.js (lines 107-177). The secret X-Api-Key never reaches the
 * browser; it is injected here from the Pages environment.
 *
 * Required environment variables (set as Pages secrets, or in web/.dev.vars for local dev):
 *   LAMBDA_URL      e.g. https://1jojg18l96.execute-api.us-west-2.amazonaws.com/default/8x8_lambda
 *   LAMBDA_API_KEY  the X-Api-Key value
 */

function lambdaHeaders(env) {
  return {
    'X-Api-Key': env.LAMBDA_API_KEY,
    'Accept': 'application/json',
    'Content-Type': 'application/json'
  };
}

function missingConfig(env) {
  return !env.LAMBDA_URL || !env.LAMBDA_API_KEY;
}

export async function onRequestGet({ request, env }) {
  if (missingConfig(env)) {
    return new Response(JSON.stringify({ error: 'LAMBDA_URL/LAMBDA_API_KEY not configured' }), {
      status: 500, headers: { 'Content-Type': 'application/json' }
    });
  }
  const current = new URL(request.url).searchParams.get('current');
  const target = env.LAMBDA_URL + (current ? '?current=1' : '');
  const r = await fetch(target, { method: 'GET', headers: lambdaHeaders(env) });
  return new Response(await r.text(), {
    status: r.status, headers: { 'Content-Type': 'application/json' }
  });
}

export async function onRequestPost({ request, env }) {
  if (missingConfig(env)) {
    return new Response(JSON.stringify({ error: 'LAMBDA_URL/LAMBDA_API_KEY not configured' }), {
      status: 500, headers: { 'Content-Type': 'application/json' }
    });
  }
  const body = await request.text();   // forward the client's JSON body verbatim
  const r = await fetch(env.LAMBDA_URL, { method: 'POST', headers: lambdaHeaders(env), body });
  return new Response(await r.text(), {
    status: r.status, headers: { 'Content-Type': 'application/json' }
  });
}
