# Handoff — review Play review driver account + provision script

**Repo:** `Estudio-Nomade/software-lifty`  
**Scope:** Google Play Console **App access** for **Lifty Conductor** (`com.lifty.conductor`).  
**Do not** mix passenger app. **Do not** commit or paste passwords into the PR body / chat logs if avoidable.

## Goal

Verify that:

1. The lab driver user for Google Play review **exists and works against prod**.
2. The one-shot provision script is safe, idempotent-enough, and OK to merge.
3. Play Console “App access” can be filled with English instructions (no OTP trap, pre-approved).

## Context (already done)

- Auth is **Supabase cloud** `wabddbkwugepkwrgzhpk` (same as mobile + VPS API).
- Prod API: `https://api.liftyviajes.com/api`.
- Local `apps/backend/.env` has `DATABASE_URL=localhost` but **same** `SUPABASE_URL` / secret as cloud → script uses **Supabase Auth + PostgREST service role**, then checks **prod** HTTP.
- Account email: `play.review.conductor@liftyviajes.com`
- Credentials file (local only, mode 600, **outside monorepo git**):
  `/home/marti/Documentos/LIfty/docs-socios/play-console/play-review-conductor-credentials.txt`
- Script: `scripts/provision-play-review-conductor.ts`
- Last smoke (do not rotate password unless broken):
  - `signInWithPassword` OK
  - `GET /api/drivers/me/status` → `200`, `status=approved`, `can_go_online=true`, district Villa de las Rosas
  - vehicle + docs best-effort approved; identification `issued`; no debt/fraud block

## What to review (checklist)

### A. Account health (prod)

```bash
export PATH="$HOME/.bun/bin:$PATH"
cd ~/Documentos/LIfty/software-lifty/apps/backend
NODE_PATH=./node_modules bun -e '
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "fs";
function loadEnv(p){const e={};for(const l of readFileSync(p,"utf8").split("\n")){const t=l.trim();if(!t||t.startsWith("#")||!t.includes("="))continue;const i=t.indexOf("=");let v=t.slice(i+1).trim();if((v.startsWith("\"")&&v.endsWith("\""))||(v.startsWith("'\''")&&v.endsWith("'\''")))v=v.slice(1,-1);e[t.slice(0,i).trim()]=v;}return e;}
const env=loadEnv(".env");
const cred=readFileSync("/home/marti/Documentos/LIfty/docs-socios/play-console/play-review-conductor-credentials.txt","utf8");
const email=cred.match(/Username\/email: (.+)/)?.[1]?.trim();
const password=cred.match(/^Password: (.+)$/m)?.[1]?.trim();
const c=createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const {data,error}=await c.auth.signInWithPassword({email,password});
if(error) throw error;
const r=await fetch("https://api.liftyviajes.com/api/drivers/me/status",{headers:{Authorization:"Bearer "+data.session.access_token}});
const j=await r.json();
console.log({http:r.status, status:j.status, step:j.step, can_go_online:j.can_go_online, district:j.district?.name, docs_pending:j.documents_pending_review, id_status:j.identification_status});
if(r.status!==200||j.status!=="approved"||j.can_go_online!==true) process.exit(2);
'
```

Expect: `approved` + `can_go_online: true`.

Optional: `GET /api/auth/me` with same token → email matches, role driver.

### B. Script quality

Read `scripts/provision-play-review-conductor.ts`:

- [ ] No secrets hardcoded (loads `apps/backend/.env`).
- [ ] Password written **only** to local credentials file under `docs-socios/play-console/` (not monorepo tracked).
- [ ] Creates/updates Auth user with `email_confirm: true` (no OTP gate for reviewer).
- [ ] Upserts `users` + `drivers` approved + vehicle + docs best-effort.
- [ ] Verifies **prod** API after sign-in.
- [ ] Re-run rotates password (document that Play Console must be updated if re-run).
- [ ] `biome check scripts/provision-play-review-conductor.ts` clean.
- [ ] Running via `NODE_PATH=./node_modules bun ../../scripts/...` from `apps/backend` (or improve package resolution if you want).

### C. Play Console copy (English)

Confirm App access form can use:

- Name: `Driver review account`
- Email: `play.review.conductor@liftyviajes.com`
- Password: from credentials file only
- Other info: password login; pre-approved KYC/docs/vehicle; no Didit redo; location may be requested for ONLINE; no IAP/QR gate; UI may be Spanish.

Tick “full access” only if smoke above still green.

### D. Out of scope / do not regress

- Do **not** put password in git, PR description, or commit message.
- Do **not** change passenger listing / feature graphic / icons in this review unless asked.
- Do **not** weaken prod driver gates for all users — this is a **lab row**, not a permanent bypass flag in code.
- Battery audit / store copy without battery % is separate.

## Deliverable from reviewing agent

1. PASS/FAIL on smoke A.
2. Notes on script B (bugs, safer defaults, path resolution).
3. If FAIL: fix script or re-provision (update credentials file + tell human to update Play).
4. If PASS: short “OK for Play App access” blurb for Martina.

## Related paths

- Script: `software-lifty/scripts/provision-play-review-conductor.ts`
- Creds: `~/Documentos/LIfty/docs-socios/play-console/play-review-conductor-credentials.txt`
- Skill notes: `lifty-play-console` (store listing conductor; App access English)
- Feature graphic conductor (unrelated to this PR): `docs-socios/play-console/store-listing-conductor/`
