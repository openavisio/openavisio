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
- **AI backend** — choose `ollama` (local), `vllm` (own server or a hosted endpoint), or `mock` (no GPU, for testing)
- **Ollama URL** — if using Ollama, the endpoint it's reachable at

Everything else (secrets, database password, CORS) is generated or derived automatically.

**TLS / HTTPS:** Caddy handles HTTP routing on port 80 only. For HTTPS, choose one of:

- **External reverse proxy (default)** — put [Nginx Proxy Manager](https://nginxproxymanager.com/) or any other proxy in front and point it at `http://<host>:80`.
- **Caddy automatic HTTPS (Let's Encrypt)** — change `http://{$DOMAIN}` to `{$DOMAIN}` in `deploy/Caddyfile`, expose ports 443/443-udp in `deploy/docker-compose.prod.yml`, and make sure port 443 is reachable from the internet (no upstream proxy intercepting TLS).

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
