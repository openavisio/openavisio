# Self-hosting

Clone, configure, start — that's it.

```bash
cd /opt
git clone https://codeberg.org/openavisio/openavisio.git
cd openavisio
./setup.sh
docker compose up -d
```

`setup.sh` checks prerequisites, generates all secrets, and asks a handful of questions. The first visit to your domain or IP redirects to `/setup` to create the organization and admin account.

---

### Requirements

| | |
|---|---|
| OS | Ubuntu 22.04 / 24.04 or Debian 12 |
| CPU | 2 cores minimum |
| RAM | 4 GB minimum (8 GB recommended if running Ollama locally) |
| Disk | 20 GB minimum |
| Docker | 24+ with Compose plugin |
| Proxmox LXC | Container must be **privileged** — enable via Proxmox web UI: Container → Options → Features → check **nesting** and **keyctl** |

### 1. Get a Docker-ready machine

**Option A — Proxmox LXC (recommended for homelab):**
Run the [Proxmox community scripts](https://community-scripts.org/scripts/docker) from the Proxmox shell. This creates a privileged Ubuntu LXC with Docker already installed — skip to step 2.

**Option B — existing Ubuntu / Debian server:**

```bash
apt update && apt install -y ca-certificates curl git
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg \
  -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt update && apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
```

### 2. Clone and run setup

```bash
cd /opt
git clone https://codeberg.org/openavisio/openavisio.git
cd openavisio
./setup.sh --start
```

`setup.sh` will ask for:
- **Domain or IP** — used to set `NEXTAUTH_URL` and CORS origins
- **Who handles HTTPS** — a reverse proxy in front of this machine, or Caddy itself with Let's Encrypt (not asked for an IP address or `localhost`)
- **AI backend** — choose `ollama` (local), `vllm` (own server or a hosted endpoint), or `mock` (no GPU, for testing)
- **Ollama URL** — if using Ollama, the endpoint it's reachable at

Everything else (secrets, database password, CORS) is generated or derived automatically.

**TLS / HTTPS:** never run OpenAvisio over plain HTTP outside your own network. `setup.sh` asks who has the certificate and writes the answer to `SITE_ADDRESS` in `.env`:

- **A reverse proxy in front** (`SITE_ADDRESS=http://${DOMAIN}`, the default) — point [Nginx Proxy Manager](https://nginxproxymanager.com/) or any other proxy at `http://<host>:80` and let it terminate TLS. It must pass the visitor on in `X-Forwarded-For`; NPM does. Turn on HSTS there too, Caddy does not set it in this mode.
- **Caddy with Let's Encrypt** (`SITE_ADDRESS=${DOMAIN}`, `TRUSTED_PROXIES=127.0.0.1/32`) — nothing in front. The domain must point at this machine, with ports 80 and 443 open to the internet. Caddy gets and renews the certificate and redirects HTTP to HTTPS.

An `.env` without `SITE_ADDRESS` keeps working as `http://<domain>`. To switch later, edit `.env` and run `docker compose up -d caddy`.

The backend logs a warning at startup when `APP_URL` is a public `http://` address. It defaults to `https://<domain>`.

### 3. Ollama (local AI)

Ollama runs **outside** the Docker Compose stack so it can access the GPU directly.

**Proxmox: run Ollama on the host**, not the LXC:

```bash
# On the Proxmox host:
curl -fsSL https://ollama.com/install.sh | sh

# Allow LXC containers to connect:
mkdir -p /etc/systemd/system/ollama.service.d
cat > /etc/systemd/system/ollama.service.d/override.conf <<EOF
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
EOF
systemctl daemon-reload && systemctl restart ollama
```

Set `OLLAMA_URL` to the Proxmox host IP when `setup.sh` asks (e.g. `http://192.168.1.10:11434`).

Pull models before configuring them in the admin UI:

```bash
ollama pull qwen3.6:27b-mtp-q4_K_M   # extraction + classification + chat (one model, ~18 GB)
ollama pull glm-ocr:Q8_0             # vision OCR (image-only PDFs, ~1.6 GB)
ollama pull qwen3-embedding:4b       # embeddings (required for AI Health Assistant, ~2.5 GB)
```

After first login, go to **Admin → Ollama / AI Backend** to assign each model to its task.

### Updating

```bash
git pull
docker compose pull
docker compose up -d --build
```

Migrations run automatically on backend startup.
