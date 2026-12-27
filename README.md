# MamePilot

MamePilot is an ecommerce business management system that brings together the key parts of online selling into a single dashboard — customers, orders, products, inventory, payments, couriers, marketing, reporting, and daily operations — so a growing store can run from one place instead of a stack of spreadsheets and separate tools.

It is built for ecommerce store owners, operations managers, and administrative teams who need a practical system to run their business efficiently, with a clear view of daily activity and no manual re-entry between tools.

---

## Features

- **Dashboard** — sales, purchases, expenses, order status breakdowns, courier performance, and key totals at a glance.
- **Customers** — profiles, groups, segments, communication history, and wallet balances tied to every order.
- **Products & Inventory** — products, variants, SKUs, stock levels, purchase orders, adjustments, returns, and expiry/serial/lot tracking.
- **Orders** — order creation, status workflow, drafts, due payments, item-level return/refund handling, and a full audit trail.
- **Payments & Finance** — income/expense records, bills, wallet credits, accounting summaries, and profit/loss reporting.
- **Courier integration** — automated shipping cost, order placement, tracking, COD reconciliation, and **automatic order status updates** via courier webhooks and a background polling worker (CarryBee, Paperfly, Pathao, Steadfast).
- **Marketing** — campaigns, coupons, referrals, and engagement tools.
- **Reports** — sales, purchase, inventory, customer, and courier reports with date filtering and export.
- **User management** — Admin, Developer, and Employee roles with fine-grained, per-module access control and custom roles.
- **Audit log** — every significant change is recorded for accountability.

For the full list, see [docs/FEATURE_LIST.md](docs/FEATURE_LIST.md).

### Delivery status automation

Orders move through the status workflow automatically:

- **Webhooks** — each supported courier posts status changes to MamePilot (`/api/courier-webhook.php?provider=…`). Signatures/auth are verified, events are stored, and the matching order status is applied. See [docs/COURIER_WEBHOOKS_AND_AUTOMATIC_SHIPPING_COSTS.md](docs/COURIER_WEBHOOKS_AND_AUTOMATIC_SHIPPING_COSTS.md).
- **Polling worker** — a low-volume server worker (`backend/bin/process_courier_statuses.php`) walks open consignments provider by provider and applies the same mapping, healing orders whose webhooks were delayed or missing (for example Steadfast's `pending` → **Picked**).

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React + TypeScript, built with Vite |
| Backend | PHP 8 (custom MVC-style API, no framework) |
| Database | MySQL |
| Styling | Tailwind CSS |
| Hosting | cPanel / shared hosting compatible (see `deploy/`) |

---

## Project structure

```
MamePilot/
├── backend/
│   ├── public/index.php      # API entry point (/?action=…)
│   ├── src/                  # API classes (OperationsApi, CourierApi, Auth, …)
│   ├── bin/                  # CLI tools: setup, migrate, update, backups, courier worker
│   └── database/             # schema.sql, seed.sql, schema-only.sql
├── src/                      # React application source
├── public/                   # Static assets
├── tests/                    # PHP test scripts (run individually, see below)
├── docs/                     # Feature list, courier/webhook docs, deployment guides
├── deploy/                   # cPanel packaging scripts and instructions
├── scripts/                  # Version bump, schema sync, release helpers
├── VERSION                   # Current release version
└── package.json              # Frontend scripts and dependencies
```

---

## Getting started

### Prerequisites

- PHP 8.x with the `curl` and `pdo_mysql` extensions
- MySQL 8+
- Node.js 18+ and npm

### 1. Install frontend dependencies

```bash
npm install
```

### 2. Configure the backend

The backend reads a `.env` file from the project root (or `backend/.env`). Create one with your database credentials:

```ini
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=mamepilot
DB_USER=root
DB_PASS=your_password
```

All keys are optional — defaults are `127.0.0.1:3306`, database `mamepilot`, user `root`, empty password — so a local XAMPP-style setup often works with no `.env` at all.

### 3. Initialize the database

```bash
npm run backend:setup        # creates tables and seeds default data
npm run backend:migrate      # applies pending migrations
```

`backend/database/schema-only.sql` is the canonical schema used for fresh installs and release packaging.

### 4. Run the app

```bash
# terminal 1 — backend API on http://127.0.0.1:8001
npm run backend:serve

# terminal 2 — frontend on http://localhost:5173
npm run dev
```

---

## Available scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Build the production frontend |
| `npm run backend:serve` | Start the PHP API locally |
| `npm run backend:setup` | Initialize the database |
| `npm run backend:migrate` | Run pending database migrations |
| `npm run backend:update:check` | Check for available app updates |
| `npm run backend:update:run` | Apply an app update in place |
| `npm run backend:rollback` | Roll back the last update |
| `npm run backend:audit` | Show the audit log |
| `npm run backend:db:backup` | Back up the database |
| `npm run backend:resync-wallet` | Recompute customer wallet balances |
| `npm run version:bump:patch` | Bump the patch version |
| `npm run schema:sync` | Sync `schema-only.sql` from the local DB |
| `npm run release:push` | Bump version, build, package, commit, and push a release |

---

## Testing

Tests live in `tests/` as standalone PHP scripts and run against a local test database:

```bash
php tests/courier-webhooks.test.php
php tests/courier-polling-runtime.test.php
php tests/order-status-undo.test.php
php tests/deployment-runtime.test.php
```

Run the test you are working on directly; each script prints a pass message or throws on the first failed assertion.

---

## Deployment

Deployment is documented in [docs/FRESH_DEPLOYMENT_AND_AUTO_UPDATE.md](docs/FRESH_DEPLOYMENT_AND_AUTO_UPDATE.md) and [docs/AUTOMATIC_DEPLOYMENTS.md](docs/AUTOMATIC_DEPLOYMENTS.md), with packaging scripts under `deploy/`:

1. Build the frontend (`npm run build`).
2. Package the app (`scripts/package-release.ps1` / `npm run release:push`).
3. Upload via the cPanel deployment flow and run `backend/bin/update.php` on the server.

Releases are versioned via the `VERSION` file and pushed with `npm run release:push`, which bumps the version, builds, syncs `schema-only.sql`, packages, commits, and pushes.

---

## Documentation

- [docs/FEATURE_LIST.md](docs/FEATURE_LIST.md) — what the app can do
- [docs/COURIER_WEBHOOKS_AND_AUTOMATIC_SHIPPING_COSTS.md](docs/COURIER_WEBHOOKS_AND_AUTOMATIC_SHIPPING_COSTS.md) — courier webhooks, automatic shipping costs, and status polling
- [docs/FRESH_DEPLOYMENT_AND_AUTO_UPDATE.md](docs/FRESH_DEPLOYMENT_AND_AUTO_UPDATE.md) — fresh deployment and the auto-update flow
- [docs/AUTOMATIC_DEPLOYMENTS.md](docs/AUTOMATIC_DEPLOYMENTS.md) — automatic deployment pipeline
- [docs/EXTERNAL_DATA_API.md](docs/EXTERNAL_DATA_API.md) — external data API

---

## License

All rights reserved. This is private application source.
