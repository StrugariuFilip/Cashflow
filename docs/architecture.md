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
│   │   │   └── users.py
│   │   ├── core/
│   │   │   ├── dependencies.py
│   │   │   ├── email.py
│   │   │   ├── errors.py
│   │   │   └── security.py
│   │   ├── models/
│   │   │   ├── password_reset.py
│   │   │   ├── transaction.py
│   │   │   └── user.py
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── dashboard.py
│   │   │   ├── transaction.py
│   │   │   └── user.py
│   │   ├── database.py
│   │   └── main.py
│   ├── migrations/versions/       # Alembic schema revisions
│   └── requirements.txt
├── frontend/
│   ├── public/                    # favicon and brand assets
│   ├── src/
│   │   ├── components/            # layout, date picker, pet, startup splash
│   │   ├── lib/                   # API, auth, categories, notifications, preferences
│   │   ├── pages/                 # login, reset, dashboard, transactions, profile, settings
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

The frontend and the core backend are implemented. Database schema changes are managed with Alembic revisions. Automated tests and deployment tooling remain future work.

## Application Architecture

CashFlow uses a React and TypeScript frontend that communicates with a FastAPI REST API over HTTP and JSON. PostgreSQL stores accounts, transactions, profile data, and password-reset records. SQLAlchemy models map database tables; Pydantic schemas validate API input and output; Alembic applies database migrations.

### Backend modules

- `api/auth.py` provides registration, login, and password-reset endpoints.
- `api/users.py` provides the authenticated user's profile and avatar endpoints.
- `api/routes.py` provides transaction CRUD, transaction history, and dashboard summary endpoints.
- `core/dependencies.py` provides database sessions and verifies the authenticated user from a JWT.
- `core/security.py` hashes passwords and reset tokens and creates or verifies access tokens.
- `core/email.py` delivers reset links to the local backend log or through configured SMTP.
- `core/errors.py` registers shared handlers for HTTP errors, request validation errors, and unexpected server errors.
- `models/` defines the SQLAlchemy database tables.
- `schemas/` defines Pydantic request and response shapes.
- `database.py` configures the PostgreSQL engine and SQLAlchemy sessions.
- `main.py` creates the FastAPI application, configures local frontend CORS, registers shared error handlers and routers, and exposes the health check.

### Frontend modules

The frontend uses React Router for navigation and protected pages. `lib/api.ts` and `lib/auth.ts` support API calls and token handling. `lib/preferences.ts` manages local appearance preferences. Shared components provide the application layout, date picker, startup splash, session-expiration watcher, and Flow companion. Pages cover login, password reset, dashboard, transactions, profile, and settings.

## Database Model

A user can have multiple transactions. Each transaction belongs to exactly one user. A user can also have password-reset token records; reset records are deleted when the user is deleted.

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

### Transactions and dashboard (`/api/v1`)

These endpoints require authentication:

- `GET /transactions` lists the current user's transactions.
- `GET /transactions/history` returns chronological, paginated history, with optional income/expense filtering.
- `POST /transactions` creates a transaction.
- `GET /transactions/{transaction_id}` retrieves one transaction owned by the current user.
- `PUT /transactions/{transaction_id}` replaces a transaction.
- `PATCH /transactions/{transaction_id}` partially updates a transaction.
- `DELETE /transactions/{transaction_id}` deletes a transaction owned by the current user.
- `GET /dashboard/summary` returns the current user's total income, expenses, and balance.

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

Alembic migration scripts are stored in `backend/migrations/versions/`. Current revisions create the initial schema, add user names, add profile-avatar storage, and add password-reset tokens plus token-version tracking. Apply pending changes from the repository root with:

```powershell
py -3.15 -m alembic -c backend\alembic.ini upgrade head
```

## Configuration and Boundaries

The backend reads local database, JWT, frontend URL, and optional SMTP settings from `backend/.env`. `backend/.env.example` contains placeholders for setup; the real `.env` file must remain untracked. The frontend currently stores appearance and interface preferences locally in the browser; they are not user settings persisted by the backend.

Automated tests, CI, Docker Compose, bank connections, and investment tracking are not currently part of the implementation.
