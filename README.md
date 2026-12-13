<p align="center">
  <a href="https://openavisio.org"><img src="frontend/public/logo.png" alt="OpenAvisio" width="110"></a>
</p>

<h1 align="center">OpenAvisio</h1>

<p align="center">
  <b>A privacy-first personal health record for families.</b><br>
  Upload doctors' letters, lab reports and discharge summaries. OpenAvisio reads them<br>
  and turns them into a structured record, on your own server, with your own AI.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-155e6b?style=flat-square" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/openavisio/openavisio/tags"><img src="https://img.shields.io/github/v/tag/openavisio/openavisio?style=flat-square&label=release&color=155e6b" alt="Latest release"></a>
  <a href="https://github.com/openavisio/openavisio/stargazers"><img src="https://img.shields.io/github/stars/openavisio/openavisio?style=flat-square&color=155e6b" alt="GitHub stars"></a>
  <a href="docs/self-hosting.md"><img src="https://img.shields.io/badge/self--hosted-Docker-155e6b?style=flat-square&logo=docker&logoColor=white" alt="Self-hosted with Docker"></a>
  <a href="docs/development.md#ai"><img src="https://img.shields.io/badge/AI-local%20(Ollama%20%2F%20vLLM)-155e6b?style=flat-square" alt="Local AI"></a>
</p>

<p align="center">
  <a href="https://demo.openavisio.org"><b>Live demo</b></a> &nbsp;&bull;&nbsp;
  <a href="https://openavisio.org">Website</a> &nbsp;&bull;&nbsp;
  <a href="#get-started">Get started</a> &nbsp;&bull;&nbsp;
  <a href="docs/self-hosting.md">Docs</a> &nbsp;&bull;&nbsp;
  <a href="docs/security.md">Security</a> &nbsp;&bull;&nbsp;
  <a href="https://codeberg.org/openavisio/openavisio">Codeberg</a>
</p>

<p align="center">
  <img src="docs/screenshots/overview.png" alt="Patient overview: diagnoses, medications, upcoming appointments and recent documents" width="100%">
</p>

---

OpenAvisio is a personal health record you host yourself. It was built by a father managing
his daughter's rare-disease paperwork: a folder of scans becomes a record you can read, with
every entry pointing back to the letter it came from. Everything runs on **your own server**,
including the AI. Nothing leaves your house.

## Why OpenAvisio?

- **Your server, your data.** AGPL-3.0, self-hosted, per-patient envelope encryption.
  Erasing a patient destroys their key: crypto-shredding that reaches the backups.
- **Local AI or none.** OCR, classification and extraction run against your own
  Ollama or vLLM. No cloud egress unless you deliberately switch it on.
- **The paperwork is included.** DPIA, RoPA, GDPR checklist, breach-response runbook
  and an AVV template ship in [`docs/`](docs/): the documents a family, a Verein or a
  care home actually needs to run this legally.
- **Not a medical device, deliberately.** The software transcribes documents; it does
  not diagnose, grade or predict. See [regulatory positioning](docs/regulatory-positioning.md).

## What it does

- **Reads your documents.** Upload a PDF, a scan or a phone photo. OCR, classification
  and extraction turn it into diagnoses, medications, measurements and lab results, with
  a summary and the recommendations the letter makes. You confirm before anything counts.
- **Keeps the record.** Diagnoses with their source documents, medications with dosage
  and period, lab values with reference ranges, incidents, appointments on a timeline,
  and a daily health log.
- **Answers questions.** An assistant searches the whole record and the documents behind
  it: "When was the last EEG, and what did it say?"
- **Tracks what care costs.** Invoices become expenses you confirm; the overview shows
  what was paid, reimbursed and still open, and exports as CSV for the insurer or the tax return.
- **Shares on your terms.** Give a therapist or a grandparent access to one patient, send
  a specialist a link to selected documents, or consent file by file to a study.
- **Works for more than one family.** Coordinators, caregivers and groups for care homes
  and associations; passkeys, audit log, backups and five interface languages built in.

<p align="center">
  <img src="docs/screenshots/documents.png" alt="Documents with extracted insights" width="49%">
  <img src="docs/screenshots/conditions.png" alt="Diagnoses with their source documents" width="49%">
</p>

## Try the demo

**https://demo.openavisio.org** needs no signup:

| Login | Password | Role |
|---|---|---|
| `caregiver@demo.openavisio.org` | `Demo123!Care` | Caregiver |

Synthetic data (one fictional patient, six documents), reset every night. The assistant
answers with a real language model, so please type nothing personal into it.

### Your own test instance

The demo shows the idea; your own documents show whether it helps. If you would like to
try OpenAvisio without installing anything, write to
[info@openavisio.app](mailto:info@openavisio.app). We set up an instance for you by hand
and send you the link. No order form, no payment details.

## Get started

On a machine with Docker (2 cores, 4 GB RAM, 20 GB disk):

```bash
git clone https://codeberg.org/openavisio/openavisio.git
cd openavisio
./setup.sh
docker compose up -d
```

`setup.sh` checks the prerequisites, generates all secrets and asks a handful of
questions. The first visit to your domain or IP opens `/setup`, where you create the
organization and the admin account. AI is optional: point it at your own Ollama or vLLM,
or leave it off.

Requirements, reverse proxy, Ollama and updating: **[Self-hosting guide](docs/self-hosting.md)**.

## Documentation

| | |
|---|---|
| [Self-hosting](docs/self-hosting.md) | Install, reverse proxy, local AI, updates |
| [Development](docs/development.md) | Run from source, stack, architecture, API, tests |
| [Security](docs/security.md) | Secrets, document encryption, authentication, audit log |
| [Backup and restore](docs/backup-restore.md) | What is backed up and how to get it back |
| [Models](docs/models.md) | Which models to run and what each GPU size costs in quality |
| [GDPR paperwork](docs/gdpr-checklist.md) | Checklist, [DPIA](docs/dpia.md), [RoPA](docs/ropa.md), [AVV template](docs/avv-vorlage.md), [breach response](docs/breach-response.md) |
| [Decisions](docs/adr/) | Why things are the way they are, one record per decision |
| [Glossary](GLOSSARY.md) | The words the project uses, and what they mean here |

## Editions

| Tier | License required | Patients | Users |
|---|---|---|---|
| Personal (default) | None, AGPL | up to 10 | up to 3 |
| Commercial | Valid license file | Unlimited | Unlimited |

A commercial license that expires enters a 30-day grace period before falling back to the
Personal limits. See [license format](docs/license-format.md).

A license file is issued by the project. To get one, write to
[info@openavisio.app](mailto:info@openavisio.app) and say roughly how many patients and
users you expect.

## Contributing

Bug reports and ideas are welcome as issues on
[Codeberg](https://codeberg.org/openavisio/openavisio/issues) or
[GitHub](https://github.com/openavisio/openavisio/issues). The public repositories receive
one snapshot per release, so please open an issue before starting on a larger change.
[Development](docs/development.md) explains how to run the project from source.

## License

[AGPL-3.0](LICENSE). You may run, study, change and share OpenAvisio; if you offer a
changed version to others over a network, you share your changes too.
