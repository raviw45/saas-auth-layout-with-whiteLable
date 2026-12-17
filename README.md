# auth-platform

Multi-tenant auth and authorization layer for SaaS products, as a small set of services behind one gateway.
Clone it, delete what you do not need, and put your own domain services (hotel, admissions, ...) next to `demo-service`.

```
browser ──► api-gateway :8080 ──► auth-service :4000   login, sessions, orgs, roles, plans, claims
                  │   (verifies who + what they may do, signs the result)
                  └────────────► demo-service :4010    sample CRUD service, its own database
```

| Path | What it is |
| --- | --- |
| `apps/api-gateway` | Only public entry. `/auth`, `/orgs`, `/platform` go to auth-service as-is. `/api/<module>/*` is authenticated, checked against the org's plan, then forwarded with **signed claims**. No body parsing. |
| `apps/auth-service` | Users, sessions, organization tree, memberships, domains, modules/plans/subscriptions, roles and permissions, claims (`/internal/introspect`). Postgres `authapp` + Redis. |
| `apps/demo-service` | Replaceable example domain service (`items` CRUD). Trusts only gateway-signed claims. Own Postgres database `demo_service`. |
| `packages/shared` | Error + response envelope, transaction id, logger, the claims contract (`signClaims`, `claimsVerifier`, `requires`, `requiresModule`). |

## Run it

```bash
docker compose up -d                 # postgres + redis (fresh volume also creates demo_service)
pnpm install
pnpm --filter @platform/auth-service db:generate && pnpm --filter @platform/demo-service db:generate
cp apps/auth-service/.env.example apps/auth-service/.env     # fill secrets; same for api-gateway, demo-service
pnpm --filter @platform/auth-service db:migrate               # and the same for demo-service
pnpm db:seed                         # sample orgs, users (password: correcthorse), demo module + plan
pnpm dev                             # all three services
```

On an existing Postgres volume the init script does not run: `docker exec <postgres> createdb -U authapp demo_service`.

Secrets: `INTERNAL_SERVICE_KEY` is shared by gateway and auth-service; `INTERNAL_SIGNING_SECRET` by gateway and every domain service. Generate each with `openssl rand -hex 32`.

## How a request is authorized

1. Gateway checks the Origin (CSRF) and asks auth-service `/internal/introspect`, forwarding the user's Host and Cookie.
2. auth-service resolves the tenant from the host, validates the session, and returns **claims**: `permissions` (`demo.item.create`, MANAGE already expanded), `modules` (plan, minus superadmin switch-offs), org, role, `sv`/`av` versions. Claims are cached by `(user, org, sv, av)`: any role/plan/grant change bumps `av` and takes effect on the next request.
3. Gateway refuses the call if the org lacks the module, strips the cookie and any client-sent `x-internal-*` headers, signs the claims (HMAC over timestamp + method + claims, 60 s window) and proxies.
4. The domain service verifies the signature (`claimsVerifier`) and gates each route with `requires("module.resource.action")`. It never calls auth.

Permissions are data: `module.resource.action` with CREATE / READ / UPDATE / DELETE / MANAGE (MANAGE = all four). Built-in roles per org: Owner, Admin (everything), Manager (create/read/update on every enabled module), Member (read), locked. Orgs make their own roles and assign them; nobody can grant a permission they do not hold.

## Add a service

Copy `apps/demo-service`, rename, point its Prisma schema at a new database (add it to `infra/postgres/init-databases.sql`), register the module and its resources through `POST /platform/modules` + `/platform/modules/:id/resources`, put it in a plan, and add `hotel=http://127.0.0.1:4020` to the gateway's `SERVICE_ROUTES`. Routes use `requires("hotel.booking.create")`; no auth code.

## Dropping white-label sub-agencies

Sub-agencies are just `SUBAGENCY` org nodes plus `billedToOrgId` on a subscription. For an agency → branch product: remove `SUBAGENCY` from `OrgType`, `ALLOWED_PARENTS` (`auth-service/src/service/org.service.ts`) and `createOrgSchema`, and ignore `billedToOrgId`. Nothing else depends on them.

## Known gaps

- Services run through `tsx` (the shared package ships TypeScript source). A bundled production build (tsup/esbuild) is not set up yet.
- Rate limiting still lives in auth-service; `/api/*` traffic through the gateway is not rate limited yet.
- Billing (payment provider adapters, webhooks, white-label invoicing) is not built. `Subscription` is provider-neutral and a superadmin can assign plans through `PUT /platform/orgs/:orgId/subscription`.
- Superadmins sign in through an org like any user (the platform API runs on a tenant host).
