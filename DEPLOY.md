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
| Baaki sab | **staging** ki values (staging DB, Razorpay test keys) — production ki nahi |

**4. DNS + Caddy** — DNS record admin banata hai (`aws.kruti.io` → box IP). Phir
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
cd /srv/apps/kruti && git pull && docker compose up -d --build
```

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

1. `.env` me **production** values; `NEXTAUTH_URL` / `NEXT_PUBLIC_SITE_URL` = `https://kruti.io`; `STAGING_GATE_*` hatao; box `main` branch pe.
2. `docker compose up -d --build`
3. Caddyfile me:
   ```
   kruti.io {
   	reverse_proxy kruti:3000
   }
   www.kruti.io {
   	redir https://kruti.io{uri} permanent
   }
   ```
4. Admin: pehle DNS TTL kam, phir `kruti.io` + `www` → box IP.
5. **Pehle** Vercel → Settings → Cron Jobs → Disable. **Phir** `.env` me `CRON_ENABLED=true` → `docker compose up -d`.
6. LinkedIn redirect URL aur Razorpay webhook ka domain `kruti.io` hi rehta hai, to wahan kuch badalna nahi — bas ek login aur ek webhook delivery check karo.

**Rollback:** `CRON_ENABLED` khaali → `docker compose up -d` → Vercel crons enable → DNS wapas Vercel.

## Jab kuch gadbad ho

| Dikha | Dekho |
|---|---|
| `unhealthy` | `docker compose logs --tail=100 kruti` |
| Har page 401 | `STAGING_GATE_*` — browser me wahi user/password |
| Build beech me mar gaya | `free -h` — RAM; koi aur build saath me to nahi |
| Designed images fail | Dockerfile ka `COPY lib/fonts` |
| Cron chup | `docker compose logs cron` — `DISABLED`? `FAILED ... 401`? |
| Disk bhar gayi | `df -h`, phir `docker image prune -f` |
