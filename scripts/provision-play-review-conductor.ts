/**
 * One-shot: create/update Google Play review driver on cloud Supabase + verify prod API.
 * Writes credentials to docs-socios/play-console/play-review-conductor-credentials.txt (600).
 *
 * From apps/backend (needs @supabase/supabase-js on NODE_PATH):
 *   PATH="$HOME/.bun/bin:$PATH" NODE_PATH=./node_modules bun ../../scripts/provision-play-review-conductor.ts
 *
 * Re-run rotates the password — update Play Console App access if re-run.
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnv(path: string) {
  const env: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[t.slice(0, i).trim()] = v;
  }
  return env;
}

const env = loadEnv(resolve(import.meta.dir, '../apps/backend/.env'));
const url = env.SUPABASE_URL;
const serviceKey = env.SUPABASE_SECRET_KEY;
const anon = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
if (!url || !serviceKey || !anon) throw new Error('missing SUPABASE_URL/SECRET/PUBLISHABLE');

const EMAIL = 'play.review.conductor@liftyviajes.com';
const PASSWORD = `LiftyRev!${randomBytes(6).toString('base64url')}`;
const API = 'https://api.liftyviajes.com/api';
const FULL_NAME = 'Play Review Driver';

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let userId: string;
{
  const list = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (list.error) throw list.error;
  const existing = list.data.users.find((u) => (u.email || '').toLowerCase() === EMAIL);
  if (existing) {
    userId = existing.id;
    const upd = await admin.auth.admin.updateUserById(userId, {
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: FULL_NAME, role: 'driver' },
    });
    if (upd.error) throw upd.error;
    console.log('auth: updated existing', userId);
  } else {
    const created = await admin.auth.admin.createUser({
      email: EMAIL,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: FULL_NAME, role: 'driver' },
    });
    if (created.error) throw created.error;
    userId = created.data.user!.id;
    console.log('auth: created', userId);
  }
}

{
  const { error } = await admin.from('users').upsert(
    {
      id: userId,
      email: EMAIL,
      full_name: FULL_NAME,
      role: 'driver',
      kyc_status: 'approved',
      terms_accepted_at: new Date().toISOString(),
      terms_version: 'play-review',
      privacy_version: 'play-review',
      document_number: '00000000',
      document_number_last4: '0000',
      verified_name: FULL_NAME,
    },
    { onConflict: 'id' },
  );
  if (error) throw new Error(`users upsert: ${error.message}`);
  console.log('db users: ok');
}

let districtId: string | null = null;
{
  const { data, error } = await admin.from('districts').select('id,name').limit(5);
  if (error) console.warn('districts:', error.message);
  else if (data?.length) {
    districtId = data[0].id as string;
    console.log('district:', (data[0] as { name?: string }).name || districtId);
  } else console.warn('no districts rows');
}

let driverId: string;
{
  const { data: existing } = await admin
    .from('drivers')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();
  const payload: Record<string, unknown> = {
    user_id: userId,
    status: 'approved',
    kyc_status: 'approved',
    admin_review_status: 'approved',
    admin_reviewed_at: new Date().toISOString(),
    admin_review_notes: 'Google Play review lab account',
    approved_at: new Date().toISOString(),
    documents_pending_review: false,
    is_online: false,
    platform_debt: 0,
    commission_fraud_block: false,
    identification_status: 'issued',
    identification_issued_at: new Date().toISOString(),
    municipality_status: 'operational',
    license_category: 'B',
    license_professional_status: 'not_required',
    address_line: 'Play Review Lab',
    address_resolved_city: 'Villa Dolores',
    address_resolved_province: 'Córdoba',
  };
  if (districtId) payload.district_id = districtId;

  if (existing?.id) {
    driverId = existing.id as string;
    const { error } = await admin.from('drivers').update(payload).eq('id', driverId);
    if (error) throw new Error(`drivers update: ${error.message}`);
    console.log('drivers: updated', driverId);
  } else {
    const { data, error } = await admin.from('drivers').insert(payload).select('id').single();
    if (error) throw new Error(`drivers insert: ${error.message}`);
    driverId = data.id as string;
    console.log('drivers: inserted', driverId);
  }
}

{
  const { data: v } = await admin
    .from('vehicles')
    .select('id')
    .eq('driver_id', driverId)
    .maybeSingle();
  if (!v) {
    const { error } = await admin.from('vehicles').insert({
      driver_id: driverId,
      brand: 'Toyota',
      model: 'Corolla',
      year: 2020,
      color: 'Blanco',
      plate: 'REV001',
      vehicle_type: 'auto',
    });
    if (error) throw new Error(`vehicles: ${error.message}`);
    console.log('vehicles: inserted');
  } else console.log('vehicles: exists');
}

// App GO hard-gate: approved drivers need ≥1 payout method.
{
  const { data: existingPm } = await admin
    .from('payout_methods')
    .select('id')
    .eq('driver_id', driverId)
    .limit(1);
  if (!existingPm?.length) {
    const { error } = await admin.from('payout_methods').insert({
      driver_id: driverId,
      method_type: 'cbu',
      account_number: '0000003100010000000001',
      titular_name: FULL_NAME,
      wallet: 'play.review.lab',
    });
    if (error) throw new Error(`payout_methods: ${error.message}`);
    console.log('payout_methods: inserted');
  } else console.log('payout_methods: exists');
}

{
  const docs = ['license', 'insurance', 'vtv', 'dni_front', 'dni_back', 'background_check'];
  for (const doc_type of docs) {
    const { data: rows } = await admin
      .from('driver_documents')
      .select('id,status')
      .eq('driver_id', driverId)
      .eq('doc_type', doc_type)
      .neq('status', 'superseded')
      .limit(1);
    const ex = rows?.[0];
    if (ex) {
      await admin.from('driver_documents').update({ status: 'approved' }).eq('id', ex.id);
    } else {
      const { error } = await admin.from('driver_documents').insert({
        driver_id: driverId,
        doc_type,
        file_url: 'https://web.liftyviajes.com/privacidad',
        status: 'approved',
      });
      if (error) console.warn('doc', doc_type, error.message);
    }
  }
  console.log('docs: best-effort approved');
}

const userClient = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sign = await userClient.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
if (sign.error) throw new Error(`signIn: ${sign.error.message}`);
const token = sign.data.session?.access_token;
if (!token) throw new Error('no access token');
console.log('signIn: ok');

const authHeader = `Bearer ${token}`;

const statusRes = await fetch(`${API}/drivers/me/status`, {
  headers: { Authorization: authHeader, Accept: 'application/json' },
});
const statusBody = await statusRes.text();
console.log('prod status HTTP', statusRes.status);
console.log('prod status body', statusBody.slice(0, 600));

const meRes = await fetch(`${API}/auth/me`, {
  headers: { Authorization: authHeader, Accept: 'application/json' },
});
console.log('prod me HTTP', meRes.status, (await meRes.text()).slice(0, 300));

const payRes = await fetch(`${API}/drivers/me/payment-methods`, {
  headers: { Authorization: authHeader, Accept: 'application/json' },
});
const payBody = await payRes.text();
console.log('prod payment-methods HTTP', payRes.status, payBody.slice(0, 200));

const outDir = resolve('/home/marti/Documentos/LIfty/docs-socios/play-console');
mkdirSync(outDir, { recursive: true });
const secretPath = resolve(outDir, 'play-review-conductor-credentials.txt');
writeFileSync(
  secretPath,
  `Lifty Conductor — Google Play review access (CONFIDENTIAL)
Created: ${new Date().toISOString()}
Do NOT commit. Do NOT share outside Play Console + internal ops.

Play Console fields (English):
Name: Driver review account
Username/email: ${EMAIL}
Password: ${PASSWORD}

Device gates for GO (online) — cannot seed in DB:
1) Allow LOCATION precise/exact when prompted (hard gate: no GPS fix → cannot GO).
2) Background location "Allow all the time" is SOFT — reviewer can Continue and still GO with app open.
3) Allow NOTIFICATIONS (hard gate on store/preview APK for push registration).
4) Lab account has fake CBU/payout so payout gate does not block GO.
5) Reviewer GPS can be anywhere; trip matching may be empty outside AR service area — OK for access review.

Internal:
auth_user_id=${userId}
driver_id=${driverId}
district_id=${districtId}
prod_status_http=${statusRes.status}
prod_status_body=${statusBody.replace(/\n/g, ' ').slice(0, 400)}
prod_payment_methods_http=${payRes.status}
`,
  { mode: 0o600 },
);
chmodSync(secretPath, 0o600);
console.log('credentials file:', secretPath);
console.log('EMAIL', EMAIL);
