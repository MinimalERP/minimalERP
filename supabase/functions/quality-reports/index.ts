// Trusted write path for item dimensional forms and quality certificates.
// Reads remain ordinary PostgREST queries protected by RLS; every write passes the verified actor to SQL.

import { createClient } from '@supabase/supabase-js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '7200',
};
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });
const refuse = (message: string) => answer({ ok: false, message });

type Body = Record<string, unknown>;
const ACTIONS: Record<string, (actor: string, body: Body) => { fn: string; args: Record<string, unknown> }> = {
  'dimensions-save': (actor, body) => ({
    fn: 'quality_item_dimensions_save',
    args: { p_actor: actor, p_company: body['companyId'], p_item: body['itemId'], p_characteristics: body['characteristics'] },
  }),
  'report-save': (actor, body) => ({
    fn: 'quality_report_save',
    args: { p_actor: actor, p_company: body['companyId'], p_report: body['report'] },
  }),
  'report-issue': (actor, body) => ({
    fn: 'quality_report_issue',
    args: { p_actor: actor, p_company: body['companyId'], p_id: body['reportId'] },
  }),
};

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return answer({ ok: false, message: 'POST only' }, 405);

  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  const { data, error: authError } = token ? await admin.auth.getUser(token) : { data: { user: null }, error: null };
  if (authError || !data.user) return answer({ ok: false, message: 'Sign in first' }, 401);

  let body: Body;
  try {
    body = await request.json() as Body;
  } catch {
    return refuse('The request was not JSON');
  }
  const action = ACTIONS[String(body['action'] ?? '')];
  if (!action) return refuse('Unknown quality report action');
  const call = action(data.user.id, body);
  const { data: value, error } = await admin.rpc(call.fn, call.args);
  if (error) return refuse(error.details || error.message || 'The quality report could not be saved');
  return answer({ ok: true, value });
});
