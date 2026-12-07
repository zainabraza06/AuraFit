# Deployment

There are two deploy paths. **The one in use is the single ARM VM** (next section). The older x86 path (GHCR images over SSH, described
further down) is kept for a conventional x86 Docker host and is skipped unless `DEPLOY_HOST` is set.

## Single VM (Oracle Ampere A1, ARM): what is running

- Everything runs from [docker-compose.vm.yml](../docker-compose.vm.yml) layered on `docker-compose.yml`, built **on the VM** (so images are native ARM).
- Only Caddy publishes ports (80/443); it terminates HTTPS (certificate obtained automatically for `PUBLIC_HOST`, e.g. `aurafit-app.duckdns.org`) and routes `/api/*` and `/mcp` to the API and everything else to the Next.js container. The API, Kafka, RabbitMQ, Redis, MongoDB, Prometheus, Grafana and Alertmanager bind to `127.0.0.1` or stay on the internal Docker network.
- Server-side secrets live in `~/aurafit/.env` (`PUBLIC_HOST`, `ATLAS_MONGO_URI`, `JWT_SECRET`, `METRICS_TOKEN`, `GRAFANA_ADMIN_PASSWORD`) and `~/aurafit/backend/.env` (API keys). Neither is in git, and the automatic deploy never overwrites them.
- Oracle side: add an ingress rule for TCP 80 and 443 to the subnet's security list (22 is already open). Atlas side: allow the VM's public IP under Network Access.

Day-to-day (on the VM, in `~/aurafit`):

```bash
docker compose -f docker-compose.yml -f docker-compose.vm.yml ps
docker compose -f docker-compose.yml -f docker-compose.vm.yml logs -f --tail 100 api
docker compose -f docker-compose.yml -f docker-compose.vm.yml up -d --build api      # rebuild one service
```

### Automatic deploys (GitHub Actions)

[.github/workflows/deploy-vm.yml](../.github/workflows/deploy-vm.yml) runs after the CI workflow succeeds on `main` (or by hand: Actions -> Deploy to VM -> Run workflow).
It copies the tracked files to the VM, runs `docker compose ... up -d --build`, prunes old images, then checks `/api/health` on the VM and over public HTTPS.

One-time setup. Use a **separate, deploy-only key**, never your personal key:

```bash
ssh-keygen -t ed25519 -N "" -C aurafit-github-actions-deploy -f ./vm_deploy_key
# authorize its public half on the VM
ssh -i <your-admin-key> <user>@<vm-ip> 'cat >> ~/.ssh/authorized_keys' < ./vm_deploy_key.pub
# store the private half and the target as repository secrets / variables
gh secret set VM_SSH_KEY < ./vm_deploy_key
gh variable set VM_HOST --body <vm-ip>
gh variable set VM_USER --body <user>          # opc on Oracle Linux, ubuntu on Ubuntu
rm ./vm_deploy_key ./vm_deploy_key.pub         # the private key now only exists as the GitHub secret
```

Rotate by repeating this and removing the old line from `authorized_keys`. Keep your own admin SSH key outside the repository (for example `~/.ssh/`); the repo's `.gitignore` also blocks `*.key`, `*.pem` and `ssh-key-*`.

Limits: one VM is a single point of failure; the pipeline MongoDB volume is not backed up; a deploy rebuilds on the VM, so it takes a few minutes and the API restarts (about a minute before semantic search answers fast again while the models load).

## x86 Docker host via GHCR (older path)

Every push to `main` runs: **test -> build and publish images -> end-to-end crash test -> deploy**.
The deploy job SSHes to a Docker host, pulls the images built for that exact commit
(`ghcr.io/<owner>/<repo>/{api,pipeline}:<git sha>`), restarts the stack with
`docker-compose.prod.yml`, then smoke-tests `/api/health` and Prometheus.

## One-time setup

On any Linux server with Docker + the compose plugin (a small VPS is enough for the whole stack, ~4 GB RAM):

1. Open ports 5000 (API), 3000 (Grafana), 9090 (Prometheus). Restrict 9090 and 3000 to your IP if the server is public.
2. Create an SSH key pair, add the public key to the server user's `authorized_keys`.
3. In the GitHub repo: **Settings -> Secrets and variables -> Actions**
   - Variables: `DEPLOY_HOST` (server IP/hostname), `DEPLOY_USER`
   - Secrets: `DEPLOY_SSH_KEY` (the private key), `METRICS_TOKEN` (protects the API's `/metrics`), `GRAFANA_ADMIN_PASSWORD`.
     The deploy job refuses to run without the last two, so a server is never exposed with the dev defaults.
     Use alphanumeric values: Docker Compose interpolates `$` inside `.env` files.
4. Create a GitHub **Environment** named `production` (optionally with required reviewers).
5. Put app secrets (`JWT_SECRET`, API keys) in `~/aurafit/backend/.env` on the server and keep it out of git.

The deploy job is skipped, not failed, while `DEPLOY_HOST` is unset.

## Rollback

Re-run an earlier successful workflow, or on the server:
`IMAGE_PREFIX=ghcr.io/<owner>/<repo> TAG=<old sha> docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --no-build`

## Alerts and what to expose

Prometheus evaluates the rules in `observability/alerts.yml` and sends firing alerts to Alertmanager (in `docker-compose.yml`).
Alertmanager sends notifications only if you set one of these in the server's environment (for example in the deploy `.env`):

| Variable | Sends to |
|---|---|
| `ALERT_SLACK_WEBHOOK_URL` | a Slack channel (incoming webhook) |
| `ALERT_WEBHOOK_URL` | any HTTP endpoint (Alertmanager's JSON webhook payload; use it for Discord/Teams relays, PagerDuty adapters, your own handler) |

With neither set, alerts are still evaluated and visible at `:9093` and in Prometheus, but nothing is sent. Webhook delivery was verified with a
synthetic alert; Slack delivery was not (no workspace was available).

**Do not publish ports 9090 (Prometheus), 9093 (Alertmanager) or 3000 (Grafana) to the internet.** Prometheus and Alertmanager have no login; the compose
file maps them for local use. On a server, firewall them or bind them to `127.0.0.1` and reach them through an SSH tunnel or a reverse proxy with authentication.

## Memory: small hosts (Render free tier, 512 MB)

Measured process memory (RSS), `backend`:

| What is loaded | Memory |
|---|---|
| The API alone (Express, Mongoose, routes) | ~190 MB (115 MB right after boot with a database) |
| + Qwen3 text-embedding model (semantic search) | ~920 MB |
| + FashionCLIP image model (visual photo search) | ~1,120 MB |

A 512 MB instance cannot hold either model, so loading one gets the process killed ("exceeded available memory"). The API now checks its memory limit at startup
(container limit first, then machine RAM) and decides:

| Memory available | Search | Photo search |
|---|---|---|
| under 1,800 MB (Render free / starter 512 MB) | **keyword search** (the same results the site's search box uses) | description-based only |
| 1,800 MB or more | semantic (local Qwen3) | description-based |
| 2,400 MB or more | semantic | description + visual similarity (FashionCLIP) |

What it chose is logged at boot (`local_models`) and shown by `GET /api/health` (`search`, `photoSearchVisual`, `memoryLimitMB`, `rssMB`), so you can check a deployed instance without guessing.
Overrides: `LOCAL_MODELS=true|false` forces it; `MEMORY_LIMIT_MB=<n>` states the limit for a host that reports it wrongly.

Recommended for a small host: set `NODE_OPTIONS=--max-old-space-size=384` so V8 collects garbage before the host's limit is hit, and leave `SEARCH_WARMUP`/`LOCAL_MODELS` unset.
For semantic search in production use an instance with 2 GB or more (Render "Standard" and up), or run the embedding step on the weekly job's runner only (already the case: vectors are computed there) and accept keyword search at query time.

## Vector indexes (once per Atlas cluster)

Text and photo search use MongoDB Atlas Vector Search. After the catalog is loaded and embedded, run `cd backend && npm run vector:index` against the production `MONGO_URI`
(the database user must be allowed to create search indexes), then check `GET /api/health`: `vectorSearch.indexed` lists the catalogs served by Atlas.
A free cluster allows 3 search indexes (watches stay in-process). With no index at all, search still works through the in-process path. Details: [rag-architecture.md](rag-architecture.md).
