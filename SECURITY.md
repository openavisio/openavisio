# Security policy

OpenAvisio stores health data. If you found a way to reach data you should not see, or to
get around a protection, please tell us privately first.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting:
**<https://github.com/openavisio/openavisio/security/advisories/new>**

<!-- TODO: contact e-mail, pending Martin -->

Please **do not open a public issue** or pull request for it, and do not post details
elsewhere until a fixed release is out.

Helpful to include: the version (tag), what an attacker needs (an account, which role, network
access), the steps to reproduce it, and what it gives them. Use made-up data only, never real
patient data.

You can expect a first answer **within 7 days**. We then keep you posted on the fix, agree with
you on when to publish, and credit you in the release notes if you like.

## Supported versions

OpenAvisio is pre-1.0. Only the **latest release** gets security fixes; there are no backports.

| Version | Supported |
|---|---|
| Latest release | Yes |
| Anything older | No, please update |

## Scope

In scope:

- the application: `backend/`, `frontend/`, `aiservice/`
- the deployment files: `setup.sh`, `compose.yml`, `deploy/`

Out of scope:

- vulnerabilities in third-party software without a way to exploit them through OpenAvisio;
  please report those upstream
- installations run by other people: test only against your own
- denial of service by sheer volume, and social engineering

## Running OpenAvisio securely

For operators: [docs/security.md](docs/security.md) covers the security model, secrets, encryption,
HTTPS, backups and what to do after a breach.
