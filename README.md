# Fintech Wallet API

A concurrency-safe digital wallet backend built with **NestJS, TypeScript, PostgreSQL, and TypeORM**.

Designed to model the core integrity guarantees of a real fintech system: atomic transfers, double-spend prevention via pessimistic row locking, deterministic lock ordering against deadlocks, a correlated double-entry-style ledger, and lock-serialized rule-based fraud screening.

> **Live Demo & Swagger Docs:** **[https://fintech-wallet-api-three.vercel.app/api/docs](https://fintech-wallet-api-three.vercel.app/api/docs)**  
> **Base URL:** `https://fintech-wallet-api-three.vercel.app` · **Health Check:** [`/health`](https://fintech-wallet-api-three.vercel.app/health)  
> Test signup, simulated deposits, atomic transfers, fraud checks, and ledger queries directly in the browser (locally available at `http://localhost:3000/api/docs`).

---

## Architecture

```mermaid
flowchart LR
    C[Client / Swagger UI] --> P["Global ValidationPipe<br/>& ThrottlerGuard"]
    P --> AC[AuthController]
    P --> G["JwtAuthGuard & JwtStrategy<br/>(live DB status check)"]
    G --> WC[WalletController]

    AC --> AS[AuthService]
    WC --> WS[WalletService]
    WS --> FC["FraudCheckService<br/>(amount, velocity, 24h volume)"]

    AS --> DB[(PostgreSQL / Neon)]
    WS -->|"TX + FOR UPDATE (sorted IDs)<br/>retry 40P01 / 40001"| DB
    FC -->|"same TX & row lock"| DB

    DB --- U[users]
    DB --- W["wallets<br/>CHECK balance >= 0"]
    DB --- TX["transactions<br/>DEBIT + CREDIT via correlationId"]
```

---

## How Double-Spending & Race Conditions Are Prevented

1. **Single atomic database transaction:** Every deposit and transfer runs inside `dataSource.transaction(...)` (`runInTransaction` in `src/wallet/wallet.service.ts`). If any step fails after balances are updated in memory or written, PostgreSQL rolls back the entire unit of work.
2. **Pessimistic row-level locking (`SELECT ... FOR UPDATE`):** On PostgreSQL (`postgres`, `cockroachdb`, `aurora-postgres`), wallet rows are locked with TypeORM's `{ lock: { mode: 'pessimistic_write' } }` so concurrent requests serialize instead of reading a stale balance.
3. **Deterministic lock ordering (deadlock prevention):** Before locking both wallets in a transfer, IDs are sorted lexicographically (`[sourceWalletId, recipientWalletId].sort()`). Opposite transfers (`A -> B` and `B -> A`) always acquire locks in the same order, avoiding circular waits.
4. **Automatic retry on transient serialization errors:** `runInTransaction` retries PostgreSQL deadlock (`40P01`) and serialization failure (`40001`) errors up to 3 times with jittered backoff.
5. **Exact integer minor-unit arithmetic:** Balance calculations convert decimal values to whole cents (`toCents` / `fromCents`) to prevent IEEE-754 floating-point drift (e.g. `0.1 + 0.2`).
6. **Database-level invariants (defense in depth):**
   - `wallets`: `CHECK ("balance" >= 0)`
   - `transactions`: `CHECK ("amount" > 0)` and `UNIQUE ("reference")`

---

## Ledger Design & Rule-Based Fraud Screening

Every transfer records **two correlated ledger rows** sharing a `correlationId`:

- **Sender:** `type: TRANSFER`, `direction: DEBIT`, `reference: TRF-OUT-<uuid>`, `counterpartyWalletId: recipient`, `balanceAfter`
- **Recipient:** `type: TRANSFER`, `direction: CREDIT`, `reference: TRF-IN-<uuid>`, `counterpartyWalletId: sender`, `balanceAfter`

Combined with the `(walletId, createdAt)` index and `GET /wallet/transactions`, this gives an auditable timeline suitable for reconciliation and forensic review.

### Lock-Serialized Fraud Checks (`src/wallet/fraud-check.service.ts`)

Before applying a transfer, `FraudCheckService.evaluateTransfer(...)` runs **inside the same transaction while the sender's wallet row is locked**. Because the lock is already held, concurrent requests from the same wallet cannot race past the velocity or rolling-volume limits.

| Rule | Default | Env Override | Error Code (`403`) |
|---|---|---|---|
| Single-transfer amount cap | `10000` | `FRAUD_MAX_TRANSFER_AMOUNT` | `FRAUD_AMOUNT_LIMIT_EXCEEDED` |
| Outgoing transfer velocity (60s window) | `10` / min | `FRAUD_MAX_TRANSFERS_PER_MINUTE` | `FRAUD_VELOCITY_LIMIT_EXCEEDED` |
| Rolling 24-hour outgoing volume | `25000` | `FRAUD_MAX_DAILY_TRANSFER_VOLUME` | `FRAUD_DAILY_VOLUME_EXCEEDED` |

When triggered, the service emits a structured JSON warning log (`event: "FRAUD_CHECK_BLOCKED"`) and throws `403 Forbidden`, rolling back the transaction cleanly.

---

## API Endpoints

| Method | Path | Auth | Rate Limit | Description |
|---|---|---|---|---|
| `GET` | `/health` | Public | 10 / min | Lightweight health check returning `{ status: "ok", docs: "/api/docs" }`. |
| `POST` | `/auth/signup` | Public | 10 / min | Creates user + default `USD` wallet atomically; returns JWT. |
| `POST` | `/auth/login` | Public | 3 / min | Authenticates credentials (rejects `SUSPENDED` users); returns JWT. |
| `GET` | `/wallet` | Bearer JWT | 10 / min | Returns the authenticated user's wallet and balance. |
| `GET` | `/wallet/transactions` | Bearer JWT | 10 / min | Paginated ledger entries (`limit`, `offset`), newest-first. |
| `POST` | `/wallet/deposit` | Bearer JWT | 10 / min | Credits the user's own wallet (**simulated for demo purposes**). |
| `POST` | `/wallet/transfer` | Bearer JWT | 5 / min | Atomic P2P transfer with locking, fraud checks, and paired ledger rows. |

All requests are validated globally (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`). Wallet ownership is enforced directly in queries (`where: { id, userId }`), returning `404` rather than leaking whether another user's wallet exists. `JwtStrategy` re-checks account status in the database on every request so suspended accounts lose access immediately.

---

## Tech Stack

| Category | Technology |
|---|---|
| Framework | NestJS 12 + TypeScript |
| Database / ORM | PostgreSQL (Neon), TypeORM (`pg`) |
| Auth & Security | JWT (`passport-jwt`), `bcrypt`, `@nestjs/throttler` |
| Validation & Docs | `class-validator`, `class-transformer`, Swagger (`@nestjs/swagger`) |
| Testing | Jest, Supertest, PostgreSQL integration tests, SQLite (`better-sqlite3`) for auth unit/integration tests |
| Linting | `oxlint` |

---

## Project Structure

```text
src/
├── auth/
│   ├── dto/signup.dto.ts
│   ├── auth.controller.ts
│   ├── auth.module.ts
│   ├── auth.service.ts
│   ├── jwt-auth.guard.ts
│   └── jwt.strategy.ts
├── common/
│   └── decimal.transformer.ts
├── users/
│   └── user.entity.ts
├── wallet/
│   ├── dto/
│   │   ├── deposit.dto.ts
│   │   ├── get-transactions-query.dto.ts
│   │   └── transfer.dto.ts
│   ├── fraud-check.service.ts
│   ├── transaction.entity.ts
│   ├── wallet.controller.ts
│   ├── wallet.entity.ts
│   ├── wallet.module.ts
│   └── wallet.service.ts
├── app.module.ts
└── main.ts

test/
├── app.e2e-spec.ts
└── wallet-flow.e2e-spec.ts
```

---

## Getting Started

### 1. Install dependencies

```bash
git clone https://github.com/akieboyegodgift02/fintech-wallet-api.git
cd fintech-wallet-api
npm install
```

### 2. Configure environment variables

Create a `.env` file in the project root (never commit `.env` or `.env.test`):

```env
PORT=3000
DATABASE_URL=your_postgresql_connection_string
JWT_SECRET=your_secure_jwt_secret

# Separate database/branch for wallet integration tests (destructive: runs dropSchema)
TEST_DATABASE_URL=your_test_postgresql_connection_string

# Optional fraud-rule overrides
FRAUD_MAX_TRANSFER_AMOUNT=10000
FRAUD_MAX_TRANSFERS_PER_MINUTE=10
FRAUD_MAX_DAILY_TRANSFER_VOLUME=25000
```

> `wallet.service.spec.ts` refuses to run if `TEST_DATABASE_URL` shares the same hostname as `DATABASE_URL` because it runs `dropSchema: true` and `TRUNCATE` between tests.

### 3. Run the API

```bash
npm run start:dev   # development
npm run build       # compile
npm run start:prod  # production build
```

Open `http://localhost:3000/api/docs` to test endpoints via Swagger UI:
1. Call `POST /auth/signup` and copy `access_token` and `walletId`.
2. Click **Authorize** and paste the `access_token`.
3. Call `POST /wallet/deposit`, `POST /wallet/transfer`, `GET /wallet`, and `GET /wallet/transactions`.

---

## Testing & Verification

```bash
npm run lint       # oxlint across src/ and test/
npm run test       # auth integration (SQLite) + wallet integration (Postgres)
npm run test:e2e   # full HTTP flow tests via Supertest
npm run test:cov   # coverage report
```

Key scenarios verified in `src/wallet/wallet.service.spec.ts` against PostgreSQL:
- Mid-transaction rollback leaves both balances and `transactions` untouched.
- 8 concurrent `100` transfers competing for a `500` balance: exactly 5 succeed, 3 fail, total money conserved (`0 + 600 = 600`).
- Opposite-direction transfers (`A -> B` and `B -> A`) execute concurrently without deadlocking.
- SQL reconciliation confirms wallet balances match the net sum of `CREDIT - DEBIT` ledger rows.
- Raw SQL `UPDATE` setting a negative balance is rejected by the database `CHECK` constraint.
- Fraud screening blocks transfers exceeding single-amount, per-minute velocity, and 24-hour volume limits without altering balances.

---

## Known Limitations & Production Roadmap

This is a learning/portfolio project and is **not** intended for real customer funds without the hardening below:

- **Simulated deposits:** `POST /wallet/deposit` credits directly without verifying an external payment provider webhook (e.g., Stripe/Paystack).
- **Idempotency keys:** `POST /wallet/transfer` does not yet accept an `Idempotency-Key` header to safely deduplicate retried network requests.
- **Database migrations & TLS:** Replace `synchronize: true` with versioned TypeORM migrations and enforce certificate verification (`ssl.rejectUnauthorized: true`) for production deployments.
- **Audit immutability:** Entities currently use `onDelete: 'CASCADE'` for test simplicity; a production ledger must restrict/prevent deleting financial history and use soft deletes.
- **Alert persistence:** Fraud blocks are currently emitted as structured logs; persisting them to an append-only `fraud_alerts` table or message queue outside the rolled-back transaction is the next step.
- **Test isolation:** `test/wallet-flow.e2e-spec.ts` currently boots `AppModule` against `DATABASE_URL`; pointing E2E runs at `TEST_DATABASE_URL` is recommended.
- **Auth polish:** Normalize emails (trim/lowercase) and handle unique-constraint races inside `AuthService.signup` cleanly as `409 Conflict`.

## License

Marked `UNLICENSED` in `package.json`. No open-source license has been granted.
