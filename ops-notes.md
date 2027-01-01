# Ops Notes

Running log of production incidents, droplet issues, and operational
decisions for the RunLog droplet (`ubuntu-s-1vcpu-1gb-35gb-intel-syd1` —
hostname is stale; the droplet is now `ubuntu-s-2vcpu-8gb-35gb-intel-syd1` —
2 vCPU / 8GB RAM / 35GB disk, confirmed 2026-10-22 (it was 2 vCPU / 4GB on
2026-09-26, resized at least three times from the original 1vCPU/1GB plan;
DigitalOcean doesn't rename the hostname on resize).

Newest entries at the top. Read this at the start of any session where the
user mentions the droplet, an outage, high CPU/latency, or asks "did this
happen before."

---

## Backups — what exists (confirmed 2026-10-22)

- **DigitalOcean automated droplet backups are ON** (seen in the control panel,
  Backups tab): one whole-droplet backup **daily, taken between 4:00 PM and
  8:00 PM UTC (midnight to 4:00 AM Perth)**, **kept 7 days** (seven backups
  listed, newest 13 hours old at the time). **Update 2026-10-22 (reported by
  the owner, not seen by Claude): retention was changed from 7 to 30 days.**
  They cover the whole disk — the
  database files **and** the photo files in `uploads/` — and live off the
  droplet's own disk.
- **`deploy.sh` also takes a `mysqldump`** into `~/backups` before every deploy
  (a consistent logical copy of the database only; see the deploy section below
  for restoring it). It is a deploy-time safety copy, not a schedule, and it
  sits on the droplet's own disk.
- **Limits to remember:** (1) a droplet backup of a running database is
  "crash-consistent" (taken while the database is running): it normally
  recovers cleanly but is not a guaranteed-clean copy — the nightly dump below
  is the clean one; (2) **7 days was short** for an evidentiary system (now 30 days, see
  above) — a problem noticed after the retention period still cannot be
  recovered from these, so keep long-term copies if records must be kept for
  years; (3)
  restoring a droplet backup rolls the **whole server** back to that moment
  (all newer data is lost) — to recover one thing, create a *new* droplet from
  the backup and copy the data across; (4) DigitalOcean deletes a droplet's
  backups when the droplet itself is destroyed (take a manual snapshot first);
  (5) the encrypted WIPC data needs `WIPC_VAULT_KEY` — keep a copy of the key
  somewhere safe that is **not** only on the droplet; (6) a backup that has
  never been restored is untested — do one test restore.
- **Suggested next steps (not done):** a nightly `mysqldump` (a clean copy,
  ideally also off the droplet), one tested restore onto a spare droplet, a
  copy of `WIPC_VAULT_KEY` kept away from the droplet, and a log warning if the newest dump is
  more than about a day old.

## Monitoring — uptime and error alerts (screenshot seen 2026-10-22)

- **DigitalOcean Uptime check "RunLog Uptime Check"** (seen in a screenshot from the owner): HTTPS check of `https://runlog.com.au`, every 60 s, 10 s timeout, from four regions (USA West, USA East, Europe, Asia East — none in Australia). Alerts: **Site Speed down** (over 1000 ms for 2 min), **Downtime** (2 min wait), **SSL certificate expiry** (30 days). On the day: 30-day uptime 99.84 %, certificate expires 20 Dec 2026 (59 days), last outage 8 days earlier for 1 minute.
- **Observations.** (1) The Site Speed alert was already **Triggered**: the overseas regions measure 1.2–2.5 s against the 1000 ms threshold, so it is on all the time and will be ignored when it matters — raise it (for example to about 3–4 s) or base it on the Asia East region only. (2) The check fetches the page's HTML, so it **cannot see the database being down or a browser-side blank screen** (the 2026-09-06 incident was exactly that); a health address that touches the database would close the first gap (built in v2.19.2 — see below; `system.health` in `server/_core/systemRouter.ts` still only returns `ok: true` and is not used for this), and the e2e "main pages open" test guards the second before deploy. (3) 99.84 % over 30 days is about 70 minutes of downtime in total, more than the one-minute "last outage" shown — worth looking at the incident list on the Uptime page. (4) The certificate alert is only useful if the certificate renews itself; confirm renewal is automatic. (5) **Not seen:** a Droplet **disk-space** alert (photos add 5–7 GB a year to a 35 GB disk) and CPU / memory alerts (DigitalOcean → Monitoring → Alerts), and who receives the alerts.
- **`/healthz` (v2.19.2)** — an open address (`server/healthz.ts`, registered first in `server/_core/index.ts`, ahead of sign-in and the page fallback) that asks the database one `SELECT 1` and waits at most 3 s: **200 `{"ok":true}`** when it answers, **503 `{"ok":false}`** when it is down or too slow. It says nothing else (no version, no error text), and the answer is kept 5 s so many callers cost one query. **To use it:** DigitalOcean → Monitoring → Uptime → create a **second** check, type HTTPS, `https://runlog.com.au/healthz`, 60 s, the same regions, and copy the Downtime alert to the same people; keep the existing check (it tells "the site loads", this one "the database works"). After deploying, `curl -i https://runlog.com.au/healthz` should show `200` and `{"ok":true}`. Checked locally: 200 with the database up, 503 after exactly 3 s with it stopped, and back to 200 on its own when it returned; tests in `server/healthz.test.ts` and the e2e smoke test.
- The app has no alerting of its own. A health check runs at the end of `deploy.sh` (`curl localhost:3000`); the Intelligence slow-rebuild warning is a log line only (`pm2 logs runlog | grep "\[Intelligence\]"`).

## Standing check — Intelligence rebuild speed (added 2026-10-22)

The server logs one line after each rebuild of the Intelligence entity list:
`pm2 logs runlog --nostream | grep "\[Intelligence\]"`. A line ending in
**WARNING** means a rebuild now takes 3 s or more, or there are 20,000 or more
running sheet rows — time to start the planned redesign. The plan, the stages
and the yearly re-test are in `docs/features/dev-and-ops.md` ("Intelligence
redesign plan"). Expected: the warning at roughly month 3 of normal growth.

## 2026-09-26 — Switched droplet from `LocalAI` to `runlogtest`; deploy console dropped near the end but deploy had actually finished

Before switching, `runlogtest` was 73 commits behind `LocalAI` (it had
diverged early and only carried the in-app original-document-viewer
feature on top of an old base) — merged `LocalAI` into `runlogtest`
first (commit `d74550d`, v1.91.0) so the switch wouldn't roll production
back to a stale base. That merge hit its own instance of the
divergent-migration-authorship pattern from the 2026-09-23 entry below:
both branches had independently generated a migration at idx 104 for
unrelated changes. Resolved by keeping `LocalAI`'s `0104` as-is and
regenerating `runlogtest`'s own change (the new
`target_document_imports.sourceFileUrl` column) fresh against the merged
schema, landing at `0105`.

Ran the switch via the documented `deploy.sh`-style script (backup →
`git checkout runlogtest && git pull --ff-only` → `pnpm install
--frozen-lockfile` → `pnpm build` → `drizzle-kit migrate` → `pm2 restart`
→ polling `curl` health check) from the DO web console in the foreground
(not `nohup`'d) — the console dropped before the final `DEPLOY OK`/health
check output printed, exactly the failure mode the "Run it detached"
section further down already warns about. Reconnected and ran a read-only
diagnostic pass rather than blindly re-running the script: `git
branch --show-current` confirmed `runlogtest` at the right commit,
`pm2 status` showed `online` with a fresh restart count, `SHOW COLUMNS`
checks against all four schema changes introduced by migrations 102–105
(`scan_finding_dismissals` table, `targets.targetType`, the
`users.role`/`archivedAt`/`archivedByCIN`/`investigatorOperationIds`
group, and `target_document_imports.sourceFileUrl`) all came back
present, and `curl localhost:3000` returned `200`. Conclusion: the deploy
had fully succeeded — the dropped console only cost the final echo, not
any actual step.

**The `drizzle/0102_strong_vindicator.sql` untracked file flagged in the
2026-09-23 entry below is still present** — never got cleaned up as that
entry suggested. Confirmed again this time that it's inert (content-
identical to the now-git-tracked `0103_flat_mach_iv.sql`, and not
referenced by `_journal.json` so `migrate` never touches it), but it's
worth actually deleting next time someone's on the droplet
(`rm drizzle/0102_strong_vindicator.sql`) purely so `git status
--porcelain drizzle/` reads clean again per the 2026-08-06 entry's health
check, rather than requiring this same "is this actually a problem"
investigation every time.

**Reinforces the 2026-09-23 takeaway**: a branch switch on the droplet is
not just a deploy, it's a merge of two independently-evolved migration
histories, and needs the same care as a code merge — check for
migration-index collisions and verify the resulting schema directly
(`SHOW COLUMNS`/`SHOW TABLES`) rather than assuming `drizzle-kit migrate`
alone tells the whole story if a deploy run's outcome is ever unclear.

---

## 2026-09-23 — Deploy failed switching droplet to `LocalAI`: two branches independently generated migrations for the same schema change

Switched the droplet's working copy from `main` to `LocalAI` (`git checkout
LocalAI && git pull --ff-only`) to test the on-device AI document-import
assist. `deploy.sh`'s `drizzle-kit migrate` step failed:
`ER_DUP_FIELDNAME: Duplicate column name 'archivedAt'` on
`ALTER TABLE users ADD archivedAt bigint`. **Failed safely** — `deploy.sh`
runs `set -euo pipefail`, so it stopped before `pm2 restart`; production
kept serving the previous (old) build throughout, confirmed via
`pm2 status` (`online`) and `curl localhost:3000` (`200`) immediately after
the failure.

**Root cause**: the "reversible user archiving" feature (adds
`users.archivedAt`/`archivedByCIN`) was developed on `runlogtest`, then
merged into two different downstream branches at different times —
`main` got it via commit `fc20d7c`, which carried `drizzle-kit generate`'s
own auto-named migration file `0102_bouncy_red_wolf.sql`. Separately,
`LocalAI` picked up the same feature (bundled together with the
already-shared Investigator-role work) via its own independent
`drizzle-kit generate`, producing a _different_ file —
`0104_wide_hannibal_king.sql` — containing the identical
`ALTER TABLE users ADD archivedAt` statement (plus a `users.role` enum
widen and `investigatorOperationIds` column, both _also_ already covered
by earlier, already-applied migrations shared by both branches). Two
different files, two different auto-generated names, same real-world
schema change — exactly the divergent-migration-authorship risk the
2026-08-06 entry below describes, just triggered by a branch switch this
time instead of a droplet-authored `db:push`.

**Confirmed via the live schema** (not just git history) that every column/
enum value `0104` would add already existed — i.e. `0104`'s entire effect
was a no-op duplicate, safe to skip. Wrote a small read-only reconciliation
script (`drizzle/meta/_journal.json` entries vs. real SHA-256 file-content
hashes already recorded in `__drizzle_migrations`) to confirm `0104` was
the _only_ discrepancy among all 106 migration files, then inserted a
single `(hash, created_at)` row for it into `__drizzle_migrations` — no
data-table changes, matching exactly what a successful real run of that
migration would have recorded, just without re-running already-applied
DDL. Re-ran `drizzle-kit migrate` (now a clean no-op) and `pm2 restart` —
deploy completed successfully, droplet now running `LocalAI`.

Also noticed (not yet followed up): `git status --porcelain drizzle/`
showed an **untracked** file, `drizzle/0102_strong_vindicator.sql` — a
migration that exists only on the droplet's disk, not in any branch's git
history. Likely leftover from a past `db:push` (which includes
`drizzle-kit generate`) run directly on the droplet rather than `migrate`
— see the 2026-08-06 entry's own warning about why `generate` should never
run there. Didn't factor into this incident (not in `_journal.json`, so
`migrate` never touches it) but worth deleting/investigating next time
someone's on the droplet, to stop it confusing a future `git status`
check.

**Takeaway for next branch switch**: after `git checkout <branch> && git
pull`, before running `deploy.sh`, it's worth running the same
hash-vs-journal reconciliation check proactively when switching to a
branch that's had its own independent history for a while — cheaper than
finding out mid-deploy.

---

## 2026-09-18 — App down after deploy: crash-looping on missing `sharp` prebuilt binary, because the deploy command skipped `pnpm install`

After a routine deploy the app wouldn't come up. `pm2 status` showed
`online`, but the process was actually crash-looping (restart count
climbing) — `pm2 logs runlog --lines 50 --nostream` showed
`runlog-error.log` repeating: `Something went wrong installing the "sharp"
module` / `Cannot find module '../build/Release/sharp-linux-x64.node'`,
resolving `sharp@0.32.6` (no prebuilt binary for this platform/arch).

**Root cause:** `package.json` has pinned `"sharp": "^0.35.3"` via a
`pnpm.overrides` entry for a while (present since at least the last
`runlogtest`→`LocalAI` merge), but the deploy command given out this
session was the short form —
`git checkout <branch> && git pull origin <branch> && pnpm build && pm2
restart runlog` — which **never runs `pnpm install`**. The droplet's
`node_modules/sharp` was still whatever pre-override version had been
installed previously (`0.32.6`, missing its native binary), since nothing
ever told pnpm to re-resolve. `pnpm build` alone can't fix a `node_modules`
that's out of sync with `package.json`/the lockfile — only `pnpm install`
reconciles that.

This is **not** a code bug from this session's changes — the override was
already correct in the committed `package.json`/`pnpm-lock.yaml` (confirmed
`sharp@0.35.3` in the lockfile, no `0.32.6` reference anywhere in it). It's
purely a gap in the short deploy command used repeatedly this session,
which had drifted from the documented `/opt/runlog/deploy.sh` procedure
below (2026-08-06 entry) that always included `pnpm install
--frozen-lockfile`.

**Fix:** `cd /opt/runlog && pnpm install && pnpm build && pm2 restart
runlog`.

**Going forward: always include `pnpm install` in any deploy command given
out, not just `pnpm build`** — the short form is only safe when
`package.json`/the lockfile genuinely haven't changed since the droplet's
`node_modules` was last installed, which isn't easy to verify in the
moment and wasn't checked here. Prefer pointing at `/opt/runlog/deploy.sh`
(if still present on the droplet) over composing an ad-hoc command, since
it already encodes this plus the DB backup and health-check retry loop.

---

## 2026-09-06 — Correction: droplet is back on `claude/claude-md-docs-o4trnz`, not `main`

The 2026-08-16 entry below records the droplet being switched to track
`main`. That's no longer true (and may not have stayed true for long) —
confirmed today by direct evidence: `origin/main` is 12 commits behind
`origin/claude/claude-md-docs-o4trnz` (`git rev-list --left-right --count
origin/main...origin/claude/claude-md-docs-o4trnz` → `0	12`), yet this
session's deploys tonight fast-forwarded cleanly against
`claude/claude-md-docs-o4trnz` on the droplet (`git pull --ff-only`
succeeded, no divergence). If the droplet were still on `main` as
documented, tonight's pulls would have found nothing new to fetch (`main`
hasn't been touched since that merge) — instead they picked up every
commit pushed to the feature branch.

**Don't trust either this entry or the 2026-08-16 one blindly going
forward** — this is now the second time the tracked branch has changed
without a corresponding decision being logged here at the time it
happened. Always confirm directly before deploying or assuming:

```bash
cd /opt/runlog && git branch --show-current
```

Also updated the "RunLog Troubleshooter" artifact's Quick Reference to
stop hardcoding a branch name and instead flag this as something to
verify every time.

---

## 2026-09-06 — App-wide blank white screen after deploy: eager `extends google.maps.OverlayView` at module scope

Deploying commit `b20f1ce` (the `AdvancedMarkerElement` → `OverlayView` map
overlay migration, see CLAUDE.md's map-drift note) produced a **total blank
white screen for every user, on every device** — not a map-page issue, the
whole app. `pm2 status` showed `runlog` `online`, `curl localhost:3000`
returned `200`, and `pm2 logs` showed a completely clean startup — the
**Node server was never the problem**, which is why the deploy script's
health check passed and printed `DEPLOY OK`.

**Root cause:** `client/src/lib/divIconOverlay.ts` declared
`export class DivIconOverlay extends google.maps.OverlayView { ... }` at
module top level. `google.maps.OverlayView` only exists after the Google
Maps JS API `<script>` has finished loading — which happens lazily, inside
`components/Map.tsx`'s `useEffect` (`loadGoogleMaps()`), only once a map is
actually mounted. But `divIconOverlay.ts` is imported by
`pages/IntelligenceMapping.tsx`, which `App.tsx` imports **eagerly** (a
plain top-level `import`, not `React.lazy`) — and the whole client build is
one single ~2.9MB JS chunk (no route-level code splitting configured), so
that `extends` clause evaluated on **every page load of the app**, before
Maps had ever loaded, immediately throwing (`google`/`google.maps` is
`undefined` at that point) and crashing the entire bundle before React ever
called `render()`. Blank white screen, unconditionally, everywhere — a pure
client-side JS crash that `tsc`/`pnpm check` cannot catch, since it's a
runtime module-evaluation-order bug, not a type error.

**Fix:** don't declare the `class X extends google.maps.OverlayView` at
module scope at all. `divIconOverlay.ts` now builds that class lazily
inside a `getImplCtor()` function, called (and cached) only the first time
a `DivIconOverlay` is actually constructed — which can only happen from
inside a map-rendering effect, strictly after `mapReady`, i.e. strictly
after Maps has finished loading. The public `DivIconOverlay` export is now
a plain composition wrapper (holds the lazily-built instance, forwards
every property/method) rather than the `extends`-ing class itself, so none
of the 5 call sites in `IntelligenceMapping.tsx` needed to change. Verified
by building the production bundle locally and loading it in a real headless
browser (`pnpm exec vite build` + serve + Playwright) — confirmed the app
now mounts (renders the login screen) instead of crashing at module load,
before pushing the fix.

**Lesson for any future `google.maps.*` subclassing**: never write
`class X extends google.maps.<Anything>` at module top level in a file that
any eagerly-imported page might pull in — always defer the `extends` until
first use (or guard the whole module behind a dynamic `import()` that only
resolves after Maps has loaded). A `pnpm check`-clean, `pnpm test`-clean
diff can still take the entire app down instantly on deploy this way, and
the deploy script's own health check (`curl localhost:3000`) cannot detect
it, because the server-side HTML response is unaffected — the crash is
100% client-side, inside the browser, after the page has already loaded.

**Follow-up, same day:** the fix above got the app itself loading again,
but opening the Intelligence Mapping page then threw `RangeError: Maximum
call stack size exceeded at t.setMap` (visible to the user as a crash
screen specifically on that page, both desktop and mobile). Second bug in
the same new file: the class that actually extends
`google.maps.OverlayView` also defined its own `get map()`/`set map()`
accessor pair (for convenience, mirroring `AdvancedMarkerElement`'s API).
`OverlayView`'s real `setMap()`/`getMap()` implementation manages a
property internally that is also literally named `map` — defining a same-
named accessor on a subclass shadows that and creates infinite mutual
recursion the instant `setMap()` is called (`setMap` touches `this.map`
internally → invokes our setter → calls `setMap()` again → ...). **Fix:**
the OverlayView-extending class must never define its own `map` property;
it uses the inherited `setMap()`/`getMap()` methods directly everywhere
internally. The separate, non-OverlayView wrapper class that the rest of
the app actually interacts with (`DivIconOverlay` in
`lib/divIconOverlay.ts`) still exposes a `.map` getter/setter for API
compatibility with the old `AdvancedMarkerElement` call sites — it's just
implemented by calling `impl.getMap()`/`impl.setMap()` directly rather than
`impl.map`, which is safe since that wrapper class has no inheritance
relationship to `OverlayView` at all.

**General lesson reinforced:** never redeclare a property name on a
subclass of any Google Maps MVCObject-based class (`OverlayView`,
`Marker`, etc.) that the base class already uses for its own bindable
state — `map` is the one every `OverlayView` subclass will hit, but the
same trap applies to any other name the base class manages internally.

---

## 2026-08-16 — Droplet switched from tracking the feature branch to `main`

Up to this point the droplet's working copy tracked `claude/claude-md-docs-o4trnz`
directly — every deploy was `git pull` on that branch, `main` was never what
was actually running in production. On 2026-08-16 all outstanding work on
that branch was merged into `main` via PR #4, and the droplet was switched
over: `git checkout main && git pull --ff-only origin main`, then the normal
build/migrate/restart. Confirmed via `git log origin/main..origin/<branch>`
showing zero commits — `main` is a strict superset of the branch (plus a
few pre-existing `main`-only commits: a version bump to 1.0.4, a
faceRecognition native-binary fallback fix, and a saved brand-guide asset).

**Check which branch the droplet is actually on before assuming** —
`git branch --show-current` in `/opt/runlog` — since this has changed at
least once already and future work may or may not go straight to `main`
depending on how the user wants to work going forward.

---

## 2026-08-06 — Deploy procedure, and why `pnpm db:push` shouldn't run on the droplet

The deploy that had been used routinely up to this point:

```bash
cd /opt/runlog && git pull && pnpm install && pnpm db:push && pnpm build && pm2 restart runlog
```

It works, but `db:push` is `drizzle-kit generate && drizzle-kit migrate`
(see `package.json`), and the **`generate` half should never run on a
server**. It compares `drizzle/schema.ts` against the committed snapshots
and _writes a new migration file_ when they differ. Normally both come from
git so it's a no-op — but if a schema change is ever committed without its
migration, the droplet authors one itself. That file then exists only on the
droplet, with a random name that won't match the one a developer generates
later for the same change. Two consequences:

- the working tree goes dirty, so the **next `git pull` fails** with "local
  changes would be overwritten" — mid-deploy;
- when the developer's migration for that same change arrives, `migrate`
  tries to apply it on top of a column that already exists and dies with
  `ER_DUP_FIELDNAME`.

That second failure was reproduced in a dev sandbox while checking this
(sandbox DB showed 72 applied against 74 files, failing on
`ALTER TABLE users ADD colorPalette`). **Production was verified clean at
the same time** — see the baseline below — so this is a hazard to avoid,
not damage to repair.

### Health check — run before changing anything about migrations

```bash
cd /opt/runlog
ls drizzle/*.sql | wc -l
git status --porcelain drizzle/          # any output here = server-generated files = drift
node --input-type=module -e "
import 'dotenv/config';
import mysql from 'mysql2/promise';
const c = await mysql.createConnection(process.env.DATABASE_URL);
const [r] = await c.query('SELECT COUNT(*) AS applied FROM __drizzle_migrations');
console.log('applied migrations:', r[0].applied);
await c.end();
"
```

Reads `DATABASE_URL` from `.env`, so no credentials get typed or echoed.
Healthy = applied count equals file count, and `git status` on `drizzle/`
prints nothing.

**Baseline recorded 2026-08-06: 74 of 74 applied, `drizzle/` clean.**
If a future check shows applied < files with no pending deploy to explain
it, or untracked `.sql` files in `drizzle/`, the journal has drifted —
don't just re-run migrate, work out which migration was applied without
being recorded first.

### Preferred deploy — `/opt/runlog/deploy.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail
cd /opt/runlog

mkdir -p ~/backups
node --input-type=module -e "
import 'dotenv/config';
const u = new URL(process.env.DATABASE_URL);
console.log(\`-h\${u.hostname} -P\${u.port||3306} -u\${u.username} -p\${decodeURIComponent(u.password)} \${u.pathname.slice(1)}\`);
" | xargs mysqldump > ~/backups/runlog-$(date +%F-%H%M).sql
echo "backup written"

git pull --ff-only
pnpm install --frozen-lockfile
pnpm build
pnpm exec drizzle-kit migrate
pm2 restart runlog

for i in $(seq 1 15); do
  curl -fsS localhost:3000/ > /dev/null && { echo "DEPLOY OK"; exit 0; }
  sleep 2
done
echo "APP DID NOT COME UP"; pm2 logs runlog --lines 30 --nostream; exit 1
```

Why each difference from the old line, most important first:

1. **`mysqldump` first.** `drizzle-kit migrate` has no undo and this is an
   evidentiary system with certified, locked rows. Non-negotiable.
2. **`build` before `migrate`.** The build can fail on a typecheck or
   bundling error; if that happens after migrating, the schema has moved for
   a deploy that never landed. This way a bad build costs nothing.
3. **`drizzle-kit migrate`, not `db:push`.** Apply-only — it can't author a
   migration on the droplet. See above.
4. **`git pull --ff-only`.** Fails loudly instead of quietly creating a merge
   commit on the server if history diverged.
5. **`--frozen-lockfile`.** Refuses to resolve different versions if the
   lockfile and `package.json` disagree, rather than silently shipping them.
6. **The `curl` check.** `pm2 restart` reports success even when the process
   then crash-loops; this catches a failed boot instead of when an officer
   opens the app mid-shift. Adjust the port if nginx fronts something other
   than 3000.

Note there is no rollback for a bad migration other than the dump, hence
point 1. Restoring: `mysql ... running_sheet_app < ~/backups/runlog-<stamp>.sql`.

**2026-09-04: the health check used to be a flat `sleep 3` before the single
`curl`, and on this 1-CPU droplet that's not always enough** — a deploy
right after a heavy `pnpm build` (which alone can peg the CPU at ~100%) can
leave the box still loading TensorFlow/onnxruntime and the DB connection
pool at the 3-second mark, so the `curl` gets `Failed to connect ... after
0 ms` (connection refused — Node hadn't opened the port yet) even though
the app comes up cleanly a few seconds later. Confirmed harmless in this
instance: `pm2 status` right after showed `runlog` `online` on the new
version with a normal restart count, and it was serving fine moments after
the script exited 1. Replaced the flat sleep with a poll — up to 15 tries,
2s apart (30s total) — so the check only fails if the app genuinely never
comes up, not because it took longer than an arbitrary guess.

### Run it detached — the DO web console drops mid-deploy

Deploying from the DigitalOcean web console, the session frequently ends
before the deploy finishes, so there's no way to tell whether it worked or
to copy the output. Don't run the deploy in the foreground there. Run it
detached and log it:

```bash
cd /opt/runlog
nohup ./deploy.sh > ~/deploy.log 2>&1 &
```

Then, whenever the console comes back:

```bash
tail -40 ~/deploy.log        # did it finish? look for "DEPLOY OK"
pm2 status runlog            # is it actually up
pm2 logs runlog --lines 30 --nostream
```

`nohup ... &` means a dropped console can no longer kill the deploy
half-way — which matters most between `migrate` and `pm2 restart`, where
the schema has moved but the running code hasn't.

**If the console dies specifically during `pnpm build`, suspect the OOM
killer** rather than the console. The droplet has 2GB and the vite build is
the most memory-hungry step of the whole deploy. Check:

```bash
dmesg | grep -i "killed process" | tail -5
free -m
```

If it is OOM, the fix is a swap file (there is none by default on this
droplet):

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab   # persist across reboot
```

Building on the droplet at all is the underlying cause; the longer-term fix
is to build elsewhere and ship `dist/`, but swap is the cheap answer.

---

## 2026-07-30 (even later) — Doc Import upload failing: missing OCR model in production build

Uploading a document (especially HEIC) through CTO Roster's new "Doc
Import" feature failed with a client-side error: `Unexpected token '<',
"<html> <h"... is not valid JSON`. Two separate issues surfaced along
the way:

1. nginx's default `client_max_body_size` (1MB) was rejecting the
   base64-encoded upload body outright, returning nginx's own HTML error
   page — the tRPC client then failed to parse that HTML as JSON,
   producing the cryptic error. Fixed by adding `client_max_body_size
30M;` to the `server {}` block in `/etc/nginx/sites-available/runlog`
   (droplet-only config, not in this repo) and reloading nginx.
2. That fix alone didn't resolve it — `pm2 logs runlog` showed the real
   cause: `Error: ENOENT: no such file or directory, open
'/opt/runlog/dist/models/eng.traineddata.gz'`. The production build
   script only copied `server/faceRecognition/models` into `dist/models`,
   never `server/externalIntel/models` (the OCR feature's vendored
   Tesseract trained-data file) — esbuild bundles the whole server into
   one `dist/index.js`, so every module's `__dirname` resolves to the
   same `dist/` folder after bundling, meaning the missing copy step
   left the OCR worker with nothing to load. Fixed in `package.json`'s
   `build` script (commit on `claude/claude-md-docs-o4trnz`). Verified
   by running the actual production build locally and uploading through
   it end-to-end — dev mode (`tsx watch`) never goes through the
   bundling step, so this was invisible until a real deploy.

**Action needed**: pull latest + redeploy for the model-copy fix to take
effect — this ops-notes entry alone doesn't apply it.

---

## 2026-07-30 (later) — CPU 100% hang, root cause found and fixed: EA Compliance "Check"

User reported CPU 100% recurring — this morning, and again this evening —
and correctly identified the trigger both times: clicking **Check** on
CTO Roster → EA Compliance.

**Root cause:** `checkWeekendFrequency()` in `server/ctoRosterEbaEngine.ts`
had a `while (d <= endDate) { ...; d = addDays(d, 1); }` loop counting
weekend days between a member's first and last recorded shift **one day
at a time**, with no upper bound. Every other loop in that file is bounded
by an array length (safe); this was the only one driven by raw date
arithmetic. `addDays` constructs a full `Date` object and calls
`.toISOString()` per iteration — for a member whose shift history spans
years (or any shift record with a bad/out-of-range date — a typo, stray
seed/test data, etc.), this runs synchronously with **no `await`/yield
inside the loop**, fully blocking the single-threaded Node event loop for
the entire duration. That exactly matches the symptom: 100% CPU, server
unresponsive to all other requests, until restarted.

The default "Check" scope (`main`, no date range selected) queries a
member's _entire_ shift history with no date filter, so this was easy to
trigger without realizing it — no unusual input needed, just an
above-average shift history length for one member.

**Fix:** replaced the day-by-day loop with closed-form date-range
arithmetic (`countWeekendDaysInRange`) — O(1) regardless of range size,
verified against the old loop's output across several ranges (all
matched) including a 74-year synthetic range (instant vs. ~27k iterations
the old code would have run). Pushed to `claude/claude-md-docs-o4trnz`.

**Not yet done:** deploy to production (needs `/root/deploy.sh` — no
droplet access from this session) and `pm2 restart runlog` if it's still
hung when this lands.

Worth noting: this doesn't explain the _previous_ unexplained hang logged
below (2026-07-30, no request traffic in logs at all that time) — that
one had zero `[Auth]` entries since the prior deploy, meaning nothing hit
the server, so it can't be this same request-triggered bug. Two separate
issues, most likely — leaving the entry below as still unresolved rather
than retroactively closing it.

---

## 2026-07-30 — Unexplained CPU hang, ~50 min, root cause unknown

**What happened:** `runlog` PM2 process (PID 43173, started 16:38:56 UTC
during that evening's deploy) ran normally for ~6 hours, then pegged at
100% CPU (single vCPU box) starting ~22:41 UTC, sustained until restarted
at ~23:32 UTC. Confirmed via `curl localhost:3000` hanging indefinitely —
the Node event loop was fully blocked, not just under heavy load.

**Investigation:**

- `pm2 status` showed the process at 0% CPU while `top` showed 99.9% —
  PM2's own CPU column can be stale/lagged; `top` is the trustworthy source.
- Confirmed via `pm2 pid runlog` + `ss -ltnp | grep :3000` that the spiking
  PID _was_ the real, live app (not an orphaned duplicate process — that
  was our first, wrong theory).
- `pm2 logs runlog --lines 80` showed nothing: no errors, no new log lines
  at all after the 16:39 deploy startup sequence, and critically **no
  `[Auth]` request-handling entries since the deploy** — meaning no HTTP
  traffic hit the server the whole time, so whatever hung the event loop
  was NOT triggered by a request.
- A concurrent DigitalOcean status-page incident ("Response Degradation
  Impacting Kimi-K3") looked related at first but turned out to be
  DigitalOcean's separate AI/Model-hosting product (Agentic Inference
  Cloud) — unrelated to droplets/compute. Ruled out.
- Searched the codebase for `setInterval`, `node-cron`, and unbounded
  `while` loops — found nothing that runs unprompted, independent of a
  request, inside the running server process.

**Resolution:** `pm2 restart runlog`. Came back healthy immediately
(200 OK in ~14ms, CPU back to idle, load average dropping normally).

**Root cause: unresolved.** No smoking gun in static code review, and a
silent hang with zero logged activity is very hard to diagnose after the
fact. If this happens again:

1. Don't just restart immediately if you can spare a couple of minutes —
   grab `pm2 status`, `top -bn1`, and ideally a CPU profile _while it's
   still hanging_, since that's the only way to actually identify what's
   looping.
2. Check `free -h` / `top`'s memory line for signs of GC thrashing
   (V8 pinning CPU near 100% under memory pressure) — memory looked normal
   this time (~333MB of 2GB) but worth ruling out explicitly next time.
3. Consider whether it's tied to the TensorFlow.js/face-recognition
   backend doing something pathological — untested theory, no evidence
   either way yet.

## 2026-07-29 — Droplet spec correction

Droplet was resized from 1GB to 2GB RAM at some point; the hostname
(`...1gb-35gb...`) was never updated by DigitalOcean and still reads the
old size. Not a bug, just a label mismatch — don't mistake it for the
droplet still being under-provisioned.

## 2026-08-18 — "APP DID NOT COME UP" is usually a false alarm

`deploy.sh` printed `APP DID NOT COME UP` on two consecutive deploys.
Both times the app was **fine** — `curl` returned 200 immediately after,
`pm2 list` showed `online`, and the logs showed the usual clean startup
(`Server running on http://localhost:3000/`, shortcuts seeded, DB pool
created).

**Cause:** the health check curls `localhost:3000` with no startup grace
period, firing the instant `pm2 restart` returns. The failure line gives
it away — `Failed to connect to localhost port 3000 after 0 ms` / `after
1 ms`. The server needs several seconds to bind (it loads TensorFlow and
builds the DB pool first), so the check is simply racing the boot.

**Before investigating an "outage", confirm it's real:**

```bash
curl -sS -o /dev/null -w 'HTTP %{http_code}\n' http://localhost:3000/
pm2 list
```

A 200 means the deploy succeeded and the message was noise.

**Red herrings in the logs when you go looking:**

- `Error: ENOENT ... dist/public/index.html` — timestamped from an
  _earlier_ run, logged while `dist` was mid-rebuild. Check the
  timestamp before treating it as current.
- `[OAuth] ERROR: OAUTH_SERVER_URL is not configured!` — expected and
  harmless. Auth is local username/password against the `users` table;
  the OAuth scaffolding is dead Manus template code (see CLAUDE.md).
- `[Auth] Missing session cookie` — normal for unauthenticated requests.

**Fix (not yet applied — `deploy.sh` is not tracked in this repo, it
lives only on the droplet):** replace the single curl with a retry loop
so a genuine failure actually means something:

```bash
for i in $(seq 1 30); do
  if curl -sf -o /dev/null http://localhost:3000/; then
    echo "APP UP (after ${i}s)"; break
  fi
  [ "$i" = 30 ] && { echo "APP DID NOT COME UP"; pm2 logs runlog --lines 30 --nostream; exit 1; }
  sleep 1
done
```

## 2026-08-18 — Droplet deploy key is read-only

`git push` from `/opt/runlog` fails with _"The key you are authenticating
with has been marked as read only."_ That is deliberate — the droplet
pulls, it never pushes. Merges to `main` have to happen on GitHub (or
from a machine with a write key), and the droplet only ever runs:

```bash
git checkout main && git pull --ff-only origin main
```

A related trap: `git merge` there also fails first with _"Committer
identity unknown"_ because git has no `user.email`/`user.name` on the
droplet. Don't fix that identity error and retry — the push would fail
anyway. Merge somewhere else.

## Security check script (2026-11-02)

`scripts/ops/security-check.sh` is a **read-only** audit of the droplet, written so
the "not covered, confirm on the live server" list in the security inventory can be
answered without giving anyone access to the server. It checks: pending security
updates and auto-updates, SSH settings and which keys can log in, fail2ban, the
firewall and every listening port, nginx (TLS versions, redirects, headers, body
size), the certificate and renewal, the app's folder/`.env` permissions and that the
signing and vault keys are set (lengths only, never values), who runs the app,
where the database listens, the backup folder (age, encryption, off-server copy),
and logging. It changes nothing and prints no secret. **To use it:** on the droplet,
`sudo bash scripts/ops/security-check.sh --domain runlog.com.au --out ~/security-report.txt`
(add `--app-dir /opt/runlog` if different), then paste the output. Lines are marked
`[OK]`, `[CHECK]`, `[INFO]`, `[NOPE]` (could not read it, usually needs sudo).
Things it cannot see: the DigitalOcean cloud firewall, two-factor on the hosting and
Apple accounts, who receives the alerts, and whether a copy of the vault key is kept
off the server — those are answered from the control panels and by the owner.

### Security check results — first run on the droplet (2026-11-02, v2.49.3)

**Fine:** `ufw` active, default deny, only 22/80/443 allowed (IPv4 and IPv6); SSH
password login off (key only, one key); automatic security updates on and none
waiting; HTTP redirects to HTTPS; certificate (Let's Encrypt) valid to 20 Dec 2026
with a certbot renewal timer; TLS 1.3 negotiated, old protocols refused; HSTS,
nosniff, frame and referrer headers sent; JWT secret 64 characters, WIPC key 64
characters; `/healthz` answers 200; the app uses the **DigitalOcean managed MySQL**
over its private address (a separate local MySQL also runs, listening on 127.0.0.1).

**To act on (in rough order):** (1) `.env` is mode 644 — `chmod 600`; (2) `/root/backups`
holds 298 plain-text SQL dumps (1.1 GB), directory 755 and files 644, never pruned,
no copy off the server — tighten permissions, prune to ~14, encrypt, copy off-server;
(3) the app and pm2 run as **root** and root is the only login account — create a
normal account, run the app as it, then set `PermitRootLogin no`; (4) `Server: nginx/1.24.0`
shows the version — `server_tokens off;`; (5) a **reboot is pending** (new kernel; up
5 weeks); (6) no `fail2ban` (1,215 failed SSH logins on file, harmless with key-only
login but noisy); (7) `do-agent` not running, so no droplet CPU/disk graphs or alerts;
(8) the app listens on `*:3000` (ufw blocks it, but bind to 127.0.0.1); (9) SSH
X11 forwarding on; (10) no Content-Security-Policy or Permissions-Policy header;
(11) the database connection does not verify the server certificate
(`rejectUnauthorized: false`, server/db/core.ts).

**Script false alarms found by this run (fixed in v2.49.4):** it counted commented-out
nginx lines (`# server_tokens off;`) and the old http-level `ssl_protocols` line as
live settings, and listed the backup folder twice.

**Also seen:** `.env` has a variable named `ORT` (likely a typo for `PORT`; harmless as
the port defaults to 3000); `NODE_ENV` is not in `.env` (check pm2 sets it). Logins in
the last week came from DigitalOcean-range addresses (the web console). Still to
check in the control panels: managed-database Trusted sources and daily backups, the
cloud firewall, two-factor sign-in on the DigitalOcean and Apple accounts, who gets
the alerts, and whether a copy of the vault key is kept off the server.

## Row history hardening — stop anyone editing audit entries in the database (2027-01-01)

The app only ever **adds** to `audit_logs` and `row_history` (and deletes a sheet's entries when the sheet is
permanently purged); it never edits an entry. Two triggers make the database refuse any `UPDATE` of an entry,
so an edit made with the app's own database login or a raw SQL session fails. Run once, as the database admin
(root), on the `runlog` database — it is **not** in a migration because creating a trigger needs the TRIGGER
privilege and a deploy must not fail for lack of it:

```sql
CREATE TRIGGER row_history_no_update BEFORE UPDATE ON row_history
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'row_history entries cannot be changed';
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
  FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs entries cannot be changed';
```

Checked locally (MariaDB): `UPDATE audit_logs SET …` → `ERROR 1644 (45000) audit_logs entries cannot be changed`;
the whole app (certify, edit, photos, history page, smoke tests) works with the triggers on. **Limits, say so
plainly in court:** a database admin can drop a trigger, and deleting entries from the very end of a sheet's chain
cannot be seen from the database alone. So: (1) keep the app's login out of the admin/root role if it is not
already separate; (2) when a sheet goes to court, print the **Sheet history** and keep the page with the
"checksum of the last entry" with the exhibit (or email it to the officer in charge) — a later print with a
different checksum, or a "History check FAILED" banner, shows the record was altered. The owner-only **Zero
data** tool clears both tables (`DELETE`, not `UPDATE`), as before — it is for test data only.

