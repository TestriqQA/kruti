# Deploy — AWS box

Kruti AWS ke ek shared EC2 box pe Docker Compose se chalta hai. Box ki details
(IP, access, rules) admin ke docs me hai — **repo me commit nahi hoti**.

```
Internet ──443──► Caddy (box ka shared reverse proxy, SSL apne aap)
                    │  web network
                    ▼
                  kruti:3000   (app — compose service `kruti`)
                    ▲
                    │  project network
                  cron         (compose service `cron` — Vercel Cron ki jagah)

DB: Supabase (pehle jaisa)      Files: Vercel Blob (pehle jaisa)
```

| File | Kaam |
|---|---|
| `compose.yaml` | app + cron service, memory limits, healthchecks, log rotation |
| `Dockerfile` | 3-stage image, `output: "standalone"` (`DOCKER_BUILD=1` se) |
| `docker/cron-runner.mjs` | `vercel.json` ke schedules UTC me chalata hai |
| `docker/healthcheck.mjs` | `/login` render check, staging gate ke credentials ke saath |

## Pehli baar setup

Sab box pe, `/srv/apps/kruti` me. Ye folder admin ne pehle se banaya hai
(`.env.db` usme hai), isliye **`git clone` fail hoga** — neeche wala tareeka use karo.

**1. Deploy key** (read-only, sirf ek baar)
```bash
ssh-keygen -t ed25519 -f ~/.ssh/deploy_kruti -N "" -C "box deploy kruti"
cat ~/.ssh/deploy_kruti.pub
```
GitHub → `TestriqQA/kruti` → Settings → Deploy keys → Add. **"Allow write access" tick mat karo.**
```bash
cat >> ~/.ssh/config <<'EOF'

Host github-kruti
    HostName github.com
    User git
    IdentityFile ~/.ssh/deploy_kruti
    IdentitiesOnly yes
EOF
ssh -T git@github-kruti      # "Hi TestriqQA/kruti! You've successfully authenticated..."
```

**2. Code**
```bash
cd /srv/apps/kruti
git init
git remote add origin git@github-kruti:TestriqQA/kruti.git
git fetch origin
git checkout <branch>        # test ke dauraan feature branch, cutover ke baad main
```

**3. `.env`** — naam `.env.example` se, values unke source se (Vercel ke 🔒 Sensitive
variables dobara dikhte nahi).
```bash
nano .env
chmod 600 .env
```
- Kisi value me `$` ho to use **single quotes** me likho (`KEY='va$lue'`), warna compose use variable samajh ke badal deta hai.
- `NEXT_PUBLIC_SITE_URL` aur `NEXT_PUBLIC_RAZORPAY_KEY_ID` build ke time image me pak jaate hai — badlo to rebuild (neeche wali deploy command yahi karti hai).
- `.env.db` (RDS) ko compose **load nahi karta** — Kruti abhi Supabase pe hai. Kyun: `compose.yaml` ka comment.

Test environment (`aws.kruti.io`) ke liye:

| Variable | Value |
|---|---|
| `NEXTAUTH_URL`, `NEXT_PUBLIC_SITE_URL` | `https://aws.kruti.io` |
| `STAGING_GATE_USER`, `STAGING_GATE_PASSWORD` | set (site lock rahe) |
| `CRON_ENABLED` | khaali |
| `IMAGE_CLEANUP_ENABLED` | khaali (cutover step 5 tak; neeche "Image cleanup") |
| Baaki sab | **staging** ki values (staging DB, Razorpay test keys) — production ki nahi |

**4. DNS + Caddy** — pehle DNS record (`aws.kruti.io` → box IP; kruti.io ka DNS Vercel DNS
pe hai). Jab `dig +short aws.kruti.io @1.1.1.1` box IP dikhaye, **tab**
`/srv/caddy/conf/Caddyfile` me:
```
aws.kruti.io {
	reverse_proxy kruti:3000
}
```
```bash
docker compose -f /srv/caddy/compose.yaml exec caddy caddy reload --config /etc/caddy/Caddyfile
```
Caddy me timeout mat lagao — image/carousel requests 40s+ lete hai.

**5. Build + start**
```bash
free -h                       # build ~2-3 GB leta hai; doosri app ka build saath me mat chalao
docker compose up -d --build
docker compose ps             # dono services "healthy" honi chahiye (~1 min)
```

**6. LinkedIn login** — LinkedIn developer app → Authorized redirect URLs me
`https://aws.kruti.io/api/auth/callback/linkedin` jodo. Iske bina test domain pe sign-in fail hoga; baaki sab chalta hai.

## Roz ka deploy

```bash
cd /srv/apps/kruti && git pull && docker compose up -d --build && docker image prune -f
```
`prune -f` sirf purani, bina naam wali images hatata hai (har code-change deploy ~150-300 MB
chhod jaata hai, aur disk doosri apps ke saath shared hai). Chalu `kruti:latest` aur build
cache ko nahi chhoota, to agla build phir bhi tez rehta hai.

Deploy pe app 90s tak chal rahe requests poore hone deta hai (`stop_grace_period`) — idle
ho to ~5s me band. Us beech site pe kuch second 502 aa sakta hai; isliye bade deploy
traffic kam ho tab karo.

## Cron

- Schedules **`vercel.json` se padhe jaate hai** (copy nahi), UTC me — box IST pe ho tab bhi.
- `CRON_ENABLED=true` ke bina kuch call nahi hota. Ek waqt pe **ek hi** scheduler chalna chahiye.
- Agla run kab hai: `docker compose exec cron node docker/cron-runner.mjs --next`
- Logs: `docker compose logs -f cron` — har failure `FAILED` se shuru hoti hai.
- Ek route haath se chalana (secret print nahi hota):
```bash
docker compose exec cron node -e "fetch('http://kruti:3000/api/cron/support-cleanup',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}}).then(async r=>console.log(r.status, await r.text()))"
```

## Cutover (kruti.io: Vercel → box)

Production DNS **admin ke saath** badalta hai. Order yahi rakho — **DNS pehle, Caddy baad
me**. Caddy ko `kruti.io` ka block DNS se pehle mila to Let's Encrypt ka challenge Vercel pe
jaayega, fail hoga, aur Caddy agli koshish 10-30 min baad karega; us beech kruti.io pe HTTPS
error (HSTS ki wajah se user click karke aage bhi nahi ja sakte).

0. **Ek din pehle:** `kruti.io` + `www` ke DNS records ka TTL kam karo (jaise 60s). Naya
   TTL tabhi lagta hai jab purana TTL beet jaaye — isliye pehle se.
1. `.env` me **production** values; `NEXTAUTH_URL` / `NEXT_PUBLIC_SITE_URL` = `https://kruti.io`; `STAGING_GATE_*` hatao; box `main` branch pe.
2. `docker compose up -d --build` → `docker compose ps` me dono `healthy`.
3. DNS: `kruti.io` + `www` → box IP. Ruko jab tak ye box IP na dikhaye:
   ```bash
   dig +short kruti.io @1.1.1.1
   dig +short www.kruti.io @1.1.1.1
   ```
4. **Ab** Caddyfile me (aur `aws.kruti.io` wala block **hata do** — test env ab nahi, wahi
   container ab production hai aur bina lock ke ek doosre naam pe dikhta):
   ```
   kruti.io {
   	reverse_proxy kruti:3000
   }
   www.kruti.io {
   	redir https://kruti.io{uri} permanent
   }
   ```
   ```bash
   docker compose -f /srv/caddy/compose.yaml exec caddy caddy reload --config /etc/caddy/Caddyfile
   docker compose -f /srv/caddy/compose.yaml logs --since 5m caddy | grep -i "kruti.io"   # "certificate obtained successfully"
   curl -sI https://kruti.io | head -1
   ```
   Blocks galti se DNS se pehle add ho gaye the? DNS aane ke baad wahi reload `--force` ke
   saath chalao — config same ho to Caddy normal reload skip kar deta hai.
5. **Pehle** Vercel → Settings → Cron Jobs → Disable. **Phir** `.env` me `CRON_ENABLED=true` →
   `docker compose up -d --no-deps cron`. (`--no-deps` ke bina compose app ko bhi restart
   karta hai, kyunki dono ek hi `.env` padhte hai.)
   Phir neeche "Image cleanup" ki shart dekh kar `IMAGE_CLEANUP_ENABLED=true` → `docker compose up -d --no-deps kruti` (ye app
   padhta hai, cron service nahi).
6. LinkedIn redirect URL aur Razorpay webhook ka domain `kruti.io` hi rehta hai, to wahan kuch badalna nahi — bas ek login aur ek webhook delivery check karo.

**Rollback:** `CRON_ENABLED` khaali → `docker compose up -d --no-deps cron` → Vercel crons enable → DNS wapas Vercel.
Image cleanup wapas Vercel pe chahiye to wahan Production env me `IMAGE_CLEANUP_ENABLED=true` + redeploy.

### Image cleanup

The nightly cleanup (03:00 UTC, 08:30 IST) deletes files that are more than 7 days old and
that **its own** database does not link. A file any post still links is never deleted, published
or not: the image, carousel slides, the whole image history and the PDF. If two databases share
one file store, cleanup would delete the other one's files, so it is **off** by default:

- `IMAGE_CLEANUP_ENABLED=true` **sirf** live box ki `.env` me. Laptop, Vercel preview aur
  staging pe kabhi nahi.
- Set karne se **pehle** pakka karo ki koi aur live database (`app.kruti.io`) isi store me
  files nahi rakhta. Rakhta ho to khaali hi rehne do, jab tak live ka apna store na ho.
- With S3 switched on, a deletion removes the file from S3 **and** its Blob copy. Leave cleanup
  off for as long as the Blob files are the rollback copy.
- Deployments on older code (`app.kruti.io`, staging) have no such switch and ignore image
  history. Keep Vercel Cron Jobs disabled, and never trigger cleanup there by hand
  (`POST /api/admin/system` or `/api/scheduler`).

```bash
docker compose up -d --no-deps kruti                              # .env badalne ke baad
docker compose logs --since 24h kruti cron | grep -i "cleanup"
```

| Log me | Matlab |
|---|---|
| `turned OFF on this deployment` / `[Cleanup] Skipped` | flag set nahi hai, kuch nahi kiya |
| `FAILED ... Image cleanup refused` / `[Cleanup] REFUSED` | zyada-tar files is database se judi nahi mili, to **koi file nahi mitayi** |

REFUSED har raat dobara aayega. Pehle `DATABASE_URL` aur store ka token check karo. Dono sahi
hon aur files sach me bekaar hon, to log wali ginti `IMAGE_CLEANUP_APPROVED_COUNT` me likho,
ek raat chalne do, phir khaali kar do.

### File storage (Vercel Blob → S3)

Images, uploads, PDFs aur support screenshots [lib/storage.ts](lib/storage.ts) se guzarte hai.
**Nayi** file `STORAGE_PROVIDER` wale store me jaati hai (khaali = `blob`). **Purani** file apne
address se padhi aur mitayi jaati hai, to dono store saath chalte hai.

Har `.env` badlav ke baad `docker compose up -d --no-deps kruti` (`restart` nayi `.env` nahi
padhta). `migrate` neeche ek chhota shortcut hai: **har nayi SSH session me** ye block pehle
chalao, agle din aur rollback me bhi. Reports box pe repo ke bahar rehti hai.

```bash
cd /srv/apps/kruti
mkdir -p ~/kruti-storage
migrate() { docker compose run --rm --no-deps -T -u "$(id -u)" -v ~/kruti-storage:/out kruti node docker/storage-migrate.mjs "$@"; }
```

**Switch — ek hi din me, isi kram me:**

0. Jab tak Vercel wali copy rollback ke liye rakhi hai: usme bhi yahi code ho (`main` redeploy).
   Wahan S3 ki values **nahi** — Vercel ke paas S3 ki ijazat nahi hai. Us waqt bhi S3 ki images
   dikhengi aur nayi Blob me jayengi; bas S3 ki files wahan se mitengi nahi, to rollback chhota rakho.
1. `.env` me `S3_BUCKET`, `S3_REGION=ap-south-1`, `S3_PUBLIC_BASE_URL=https://media.kruti.io` aur
   `STORAGE_PROVIDER=s3`. **Koi key nahi** — box ka IAM role ijazat deta hai (EC2 metadata hop
   limit 2, taaki container tak pahunche). `IMAGE_CLEANUP_ENABLED` khaali.
   Pehli upload pe log: `docker compose logs kruti | grep "\[Storage\]"` → `via the default AWS credentials`.
2. Ek nayi image banao: address `https://media.kruti.io/...` ho, aur purani images bhi dikhein.
3. `migrate status`
4. `migrate copy --out /out` (sirf ginti), phir `migrate copy --out /out --apply`
5. `migrate links --out /out` (sirf ginti), phir `migrate links --out /out --apply`
6. `migrate status` → Blob wale links **0**.
7. Agle din step 4-6 dobara: khule editor tab se purana address wapas aa sakta hai.
8. Only once the Blob files are no longer needed for rollback, and the conditions under
   "Image cleanup" above are met: `IMAGE_CLEANUP_ENABLED=true`.

`--apply` ke bina kuch nahi badalta. `copy` har file wapas padh kar milata hai; `links` tab tak
nahi chalta jab tak har file naye address pe na khule. Blob se kuch nahi mitta.

**Rollback** — dono me sabse pehle `IMAGE_CLEANUP_ENABLED` khaali karo, aur jab tak provider
`blob` hai khaali hi rakho: Blob store me doosre databases ki files bhi hai.

| Kab | Kya |
|---|---|
| `links` se pehle | `STORAGE_PROVIDER=blob` |
| `links` ke baad | `migrate undo-links --out /out --apply`, phir `STORAGE_PROVIDER=blob` |

Dono me `S3_*` values aur box ka role **lage rehne do** — switch ke baad bani files sirf S3 me hai. Is feature se
purani Docker image (ya purane Vercel deploy) pe wapas mat jao: wo `media.kruti.io` ki images
nahi dikhata.

## Reviewer login (Razorpay website review)

Razorpay ko test account ka email + password chahiye, aur Kruti me sirf LinkedIn login hai.
Isliye ek env-only reviewer account hai ([lib/review-login.ts](lib/review-login.ts)). **Sirf
review pending ho tab tak on rakho.**

**Enable**
1. `.env` me `REVIEW_LOGIN_EMAIL` (koi bhi inbox, par `@testriq.com` / `@cinutedigital.com`
   **nahi** — woh lifetime-free hai, hamesha Content Pro rahega, upgrade/checkout dikhega hi nahi) aur `REVIEW_LOGIN_PASSWORD`
   (kam se kam 16 characters, 8+ alag characters, random). Password chat/email me plain mat bhejo — Razorpay ke form me hi daalo.
2. `docker compose up -d --no-deps kruti` (env process start pe padha jaata hai). Vercel pe:
   env add karke redeploy.
3. Logs me `[review-login] Disabled: ...` dikhe to value galat hai — message wajah batata hai.

**Verify** (incognito window me)
1. `/login` pe LinkedIn button ke neeche "Reviewer login" box dikhna chahiye.
2. Email + password se login → `/subscribe` (pricing page) pe "Subscribe" dabane se Razorpay
   checkout khulta hai. Payment karne ki zaroorat nahi.
3. Reviewer account Free plan pe hai: koi lock nahi, saare pages khulte hai; Content Pro feature
   (jaise image generation) upgrade ka message dikhata hai.
4. Galat password 5 baar → "Too many attempts" (15 min, per IP; sab IPs milake 20).

**Disable** (approval ke baad)
1. Dono `REVIEW_LOGIN_*` `.env` se hatao → `docker compose up -d --no-deps kruti`
   (Vercel: env hatao + redeploy). Form aur provider dono gayab.
2. Pehle se khula reviewer session 24h tak chal sakta hai (JWT maxAge). Turant band karna ho
   to us email ka User row delete karo (`npm run db:studio`; admin panel me delete nahi hai) —
   jwt callback agli request pe hi session invalid kar deta hai.

Account khud koi LinkedIn link nahi rakhta, kisi asli LinkedIn/admin account ka email set
kiya to login refuse hota hai, aur agar reviewer ne sach me pay kar diya to uski `active`
subscription dobara login pe overwrite nahi hoti.

## Jab kuch gadbad ho

| Dikha | Dekho |
|---|---|
| `unhealthy` | `docker compose logs --tail=100 kruti` |
| Har page 401 | `STAGING_GATE_*` — browser me wahi user/password |
| Build beech me mar gaya | `free -h` — RAM; koi aur build saath me to nahi |
| Designed images fail | Dockerfile ka `COPY lib/fonts` |
| Cron chup | `docker compose logs cron` — `DISABLED`? `FAILED ... 401`? |
| Disk bhar gayi | `df -h`, phir `docker image prune -f` |
