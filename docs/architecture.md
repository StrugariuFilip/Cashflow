# CashFlow Architecture

## Repository Structure

```text
Cashflow/
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth.py
│   │   │   ├── routes.py
│   │   │   ├── financial.py
│   │   │   └── users.py
│   │   ├── core/
│   │   │   ├── dependencies.py
│   │   │   ├── email.py
│   │   │   ├── errors.py
│   │   │   └── security.py
│   │   ├── models/
│   │   │   ├── password_reset.py
│   │   │   ├── savings_goal.py
│   │   │   ├── savings_contribution.py
│   │   │   ├── category_budget.py
│   │   │   ├── transaction.py
│   │   │   └── user.py
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── dashboard.py
│   │   │   ├── transaction.py
│   │   │   ├── user.py
│   │   │   └── financial.py
│   │   ├── database.py
│   │   └── main.py
│   ├── migrations/versions/       # Alembic schema revisions
│   └── requirements.txt
├── frontend/
│   ├── public/                    # favicon and brand assets
│   ├── src/
│   │   ├── components/            # layout, date picker, pet, startup splash
│   │   ├── lib/                   # API, auth, categories, notifications, preferences
│   │   ├── pages/                 # login, reset, dashboard, transactions, goals, profile, settings
│   │   ├── types/
│   │   ├── App.tsx
│   │   ├── index.css
│   │   └── main.tsx
│   ├── index.html
│   └── package.json
├── docs/
├── .gitignore
└── README.md
```

The frontend and backend include account, transaction, dashboard, savings-goal, and monthly category-budget features. Database schema changes are managed with Alembic revisions. Automated tests and deployment tooling remain future work.

## Application Architecture

CashFlow uses a React and TypeScript frontend that communicates with a FastAPI REST API over HTTP and JSON. PostgreSQL stores accounts, transactions, profile data, and password-reset records. SQLAlchemy models map database tables; Pydantic schemas validate API input and output; Alembic applies database migrations.

### Backend modules

- `api/auth.py` provides registration, login, and password-reset endpoints.
- `api/users.py` provides the authenticated user's profile and avatar endpoints.
- `api/routes.py` provides transaction CRUD, CSV batch import, transaction history, and dashboard summary endpoints.
- `api/financial.py` provides per-user savings-goal and monthly category-budget endpoints. Budget spending is calculated from the user's expense transactions for the current calendar month.
- `core/dependencies.py` provides database sessions and verifies the authenticated user from a JWT.
- `core/security.py` hashes passwords and reset tokens and creates or verifies access tokens.
- `core/email.py` delivers reset links to the local backend log or through configured SMTP.
- `core/errors.py` registers shared handlers for HTTP errors, request validation errors, and unexpected server errors.
- `models/` defines the SQLAlchemy database tables.
- `schemas/` defines Pydantic request and response shapes.
- `database.py` configures the PostgreSQL engine and SQLAlchemy sessions.
- `main.py` creates the FastAPI application, configures local frontend CORS, registers shared error handlers and routers, and exposes the health check.

### Frontend modules

The frontend uses React Router for navigation and protected pages. `lib/api.ts` and `lib/auth.ts` support API calls and token handling. `lib/preferences.ts` manages local appearance preferences. Shared components provide the application layout, date picker, startup splash, session-expiration watcher, and Flow companion. Pages cover login, password reset, dashboard, transactions, goals and budgets, profile, and settings. The transaction page checks new expenses against the selected category's monthly limit, requests confirmation before an over-limit save, and records a notification if the user proceeds. Completing a savings goal also creates a notification.

## Database Model

A user can have multiple transactions, savings goals, category budgets, and password-reset token records. Each record belongs to exactly one user and is deleted when that user is deleted.

```text
users
├── id             INTEGER, primary key
├── first_name     VARCHAR(50), required
├── last_name      VARCHAR(50), required
├── avatar_data    TEXT, optional profile image data
├── email          VARCHAR(255), unique and required
├── password_hash  VARCHAR(255), Argon2 hash
└── token_version  INTEGER, used to invalidate existing sessions

transactions
├── id               INTEGER, primary key
├── user_id          INTEGER, foreign key → users.id
├── type             VARCHAR(10), income or expense
├── amount           NUMERIC(12, 2), positive amount
├── category         VARCHAR(50)
├── description      VARCHAR(500), optional
└── transaction_date DATE

password_reset_tokens
├── id         INTEGER, primary key
├── user_id    INTEGER, foreign key → users.id
├── token_hash VARCHAR(64), unique hash of the one-time token
├── expires_at TIMESTAMP WITH TIME ZONE
├── used_at    TIMESTAMP WITH TIME ZONE, nullable
└── created_at TIMESTAMP WITH TIME ZONE

savings_goals
├── id             INTEGER, primary key
├── user_id        INTEGER, foreign key → users.id
├── title          VARCHAR(80)
├── target_amount  NUMERIC(12, 2), positive
├── current_amount NUMERIC(12, 2), nonnegative
├── target_date    DATE, optional
└── created_at     TIMESTAMP WITH TIME ZONE

category_budgets
├── id            INTEGER, primary key
├── user_id       INTEGER, foreign key → users.id
├── category      VARCHAR(50), one budget per user and category
├── monthly_limit NUMERIC(12, 2), positive
└── created_at    TIMESTAMP WITH TIME ZONE

savings_contributions
├── id          INTEGER, primary key
├── goal_id     INTEGER, foreign key → savings_goals.id
├── amount      NUMERIC(12, 2), positive
├── description VARCHAR(240), optional
└── created_at  TIMESTAMP WITH TIME ZONE

reward_claims
├── id         INTEGER, primary key
├── user_id    INTEGER, foreign key → users.id
├── action_id  VARCHAR(100), unique per user
├── xp         INTEGER, server-validated award
└── created_at TIMESTAMP WITH TIME ZONE
```

Passwords and reset tokens are never stored in plain text. Profile photos are currently stored as data URLs in the user's `avatar_data` database field. Amounts are positive; transaction type determines whether an amount is income or expense.

## Authentication and Data Access

Registration validates the submitted user data and stores an Argon2 password hash. Login checks the email and password and returns a signed JWT. The frontend sends the token as `Authorization: Bearer <token>` for protected endpoints and monitors its expiration. Logout removes the token from the browser.

Password-reset requests return a generic response to avoid revealing whether an email is registered. A valid reset token is single-use, expires after 30 minutes, and is stored as a hash. Resetting the password increments the user's token version, invalidating already-issued sessions. In local development, the reset link is printed to the backend terminal; SMTP delivery is configurable through environment variables.

Every transaction query is restricted to the authenticated user's ID. Accessing another user's transaction returns `404`.

## API

### Health

- `GET /health` checks PostgreSQL connectivity and returns `503` when the database is unavailable.

### Authentication (`/api/v1/auth`)

- `POST /register` creates an account.
- `POST /login` verifies credentials and returns a JWT.
- `POST /password-reset/request` requests a one-time reset link.
- `POST /password-reset/confirm` sets a new password using a valid reset token.

### User profile (`/api/v1/users`)

These endpoints require authentication:

- `GET /me` returns the current user's profile.
- `PATCH /me` updates the first and last name.
- `PUT /me/avatar` uploads a JPG, PNG, or WebP image up to 2 MB.
- `DELETE /me/avatar` removes the profile photo.
- `GET /leaderboard` lists account display names and verified XP totals only; it does not return email addresses, photos, or financial data.
- `POST /me/reward-claims` validates and records a fixed XP award once per account and action.
- `POST /me/reward-claims/test-xp` and `DELETE /me/reward-claims` add test XP and clear the user's claims. They return 404 unless `ALLOW_DEV_TOOLS=true`.

### Transactions and dashboard (`/api/v1`)

These endpoints require authentication:

- `GET /transactions` lists the current user's transactions.
- `GET /transactions/history` returns paginated history with type, category, and date-range filters; results can be sorted by date or amount in either direction.
- `GET /transactions/export` exports all transactions matching those filters as CSV.
- `POST /transactions` creates a transaction.
- `POST /transactions/import` atomically creates up to 500 validated transactions for the authenticated user.
- `GET /transactions/{transaction_id}` retrieves one transaction owned by the current user.
- `PUT /transactions/{transaction_id}` replaces a transaction.
- `PATCH /transactions/{transaction_id}` partially updates a transaction.
- `DELETE /transactions/{transaction_id}` deletes a transaction owned by the current user.
- `GET /dashboard/summary` returns the current user's total income, expenses, and balance.

The frontend parses CSV files locally to preview rows and report validation issues before sending the valid rows to the authenticated batch endpoint. Accepted files use comma or semicolon delimiters and include type, amount, category, and date columns; description is optional. The backend validates the whole batch and assigns every imported row to the authenticated user before committing it. CSV export uses the same per-user filters as transaction history and includes all matches, not just the visible page.

### Savings goals and budgets (`/api/v1`)

These endpoints require authentication and only return or modify the current user's records:

- `GET /goals` and `POST /goals` list and create savings goals.
- `PATCH /goals/{goal_id}` updates a goal; `DELETE /goals/{goal_id}` removes it.
- `POST /goals/{goal_id}/contributions` records an amount and optional description, updates the goal's saved amount, and adds an item to its contribution history. It does not create a transaction.
- `GET /goals` includes each goal's contribution history, newest first.
- `GET /budgets` lists category limits and spending totals for the current calendar month.
- `POST /budgets`, `PUT /budgets/{budget_id}`, and `DELETE /budgets/{budget_id}` manage monthly category limits.

Expense transactions are grouped into Home, Food, Transport, Personal, Leisure, or Other when calculating limit progress. Each budget response recalculates spending from transactions dated within the current calendar month. The configured limit remains in place when the month changes, while its spent and remaining amounts are recalculated for the new month; unused amounts do not carry forward.

Interactive API documentation is available at `/docs` while the backend is running.

### Error responses

API errors use a consistent JSON envelope with `detail`, a stable `code`, and an `errors` array. Validation errors return HTTP `422` and include field locations, messages, and error types in `errors`; submitted values are not echoed. HTTP errors retain their status code and headers. Unexpected server errors return a generic message while the exception details are written to the backend log.

```json
{
  "detail": "Request validation failed.",
  "code": "validation_error",
  "errors": [
    {
      "location": ["body", "amount"],
      "message": "Input should be greater than 0",
      "type": "greater_than"
    }
  ]
}
```

## Database Migrations

Alembic migration scripts are stored in `backend/migrations/versions/`. Current revisions create the initial schema, add user names, add profile-avatar storage, add password-reset tokens plus token-version tracking, add savings goals and category budgets, create a contribution history, and store verified XP reward claims for the leaderboard. Apply pending changes from the repository root with:

```powershell
py -3.15 -m alembic -c backend\alembic.ini upgrade head
```

## Configuration and Boundaries

The backend reads local database, JWT, frontend URL, and optional SMTP settings from `backend/.env`. `backend/.env.example` contains placeholders for setup; the real `.env` file must remain untracked. The frontend currently stores appearance and interface preferences locally in the browser; they are not user settings persisted by the backend.

Automated tests, CI, Docker Compose, bank connections, and investment tracking are not currently part of the implementation.
