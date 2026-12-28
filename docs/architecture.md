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
│   │   │   ├── social.py
│   │   │   └── users.py
│   │   ├── core/
│   │   │   ├── dependencies.py
│   │   │   ├── email.py
│   │   │   ├── errors.py
│   │   │   ├── expense_categories.py
│   │   │   ├── progress.py
│   │   │   └── security.py
│   │   ├── models/
│   │   │   ├── password_reset.py
│   │   │   ├── savings_goal.py
│   │   │   ├── savings_contribution.py
│   │   │   ├── category_budget.py
│   │   │   ├── reward_claim.py
│   │   │   ├── social.py
│   │   │   ├── transaction.py
│   │   │   └── user.py
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── dashboard.py
│   │   │   ├── transaction.py
│   │   │   ├── user.py
│   │   │   ├── financial.py
│   │   │   └── social.py
│   │   ├── database.py
│   │   └── main.py
│   ├── migrations/versions/       # Alembic schema revisions
│   ├── tests/                     # pytest suite
│   ├── requirements.txt
│   └── requirements-dev.txt       # adds the test dependencies
├── frontend/
│   ├── public/                    # favicon and brand assets
│   ├── src/
│   │   ├── components/            # layout, form controls, charts, animations, Flow, startup splash
│   │   ├── lib/                   # API, auth, categories, CSV import, notifications, preferences, rewards
│   │   ├── pages/                 # login, reset, dashboard, transactions, goals, friends, rewards, profile, settings
│   │   ├── test/                  # Vitest setup
│   │   ├── types/
│   │   ├── App.tsx
│   │   ├── index.css
│   │   └── main.tsx
│   ├── index.html
│   └── package.json
├── docs/                          # documentation and screenshots
├── sample-transactions.csv        # example file for the CSV import
├── .gitignore
└── README.md
```

The frontend and backend include account, transaction, dashboard, savings-goal, monthly category-budget, friends and shared-group, and reward features. Database schema changes are managed with Alembic revisions. Both sides have automated tests; CI and deployment tooling remain future work.

## Application Architecture

CashFlow uses a React and TypeScript frontend that communicates with a FastAPI REST API over HTTP and JSON. PostgreSQL stores accounts, transactions, goals, budgets, friendships, groups, XP claims, and password-reset records. SQLAlchemy models map database tables; Pydantic schemas validate API input and output; Alembic applies database migrations.

```mermaid
flowchart TB
    user([User]) --> pages
    subgraph browser[Browser - React and TypeScript]
        pages[Pages and shared components]
        lib[lib: API, auth, rewards, notifications, preferences]
        storage[(sessionStorage and localStorage)]
        pages --> lib
        lib --> storage
    end
    pages -- "JSON over HTTP, Bearer token" --> api
    lib -- "JSON over HTTP, Bearer token" --> api
    subgraph backend[Backend - FastAPI]
        api[api: auth, users, routes, financial, social]
        schemas[schemas: Pydantic validation]
        core[core: JWT, hashing, email, errors]
        models[models: SQLAlchemy]
        api --> schemas
        api --> core
        api --> models
    end
    models --> db[(PostgreSQL)]
    alembic[Alembic migrations] --> db
    core -- "reset link" --> mail[Backend console or SMTP]
```

### Backend modules

- `api/auth.py` provides registration, login, and password-reset endpoints.
- `api/users.py` provides the authenticated user's profile, avatar, equipped cosmetics, reward claims, quest status, and the leaderboard.
- `api/routes.py` provides transaction CRUD, CSV import and export, transaction history, and dashboard summary endpoints.
- `api/financial.py` provides per-user savings-goal and monthly category-budget endpoints. Budget spending is calculated from the user's expense transactions for the current calendar month. The budget list also includes the user's shared group limits.
- `api/social.py` provides friend search, friend requests, friend profiles, shared groups, group invitations, and group savings.
- `core/dependencies.py` provides database sessions and verifies the authenticated user from a JWT. It also hides the development-only reward endpoints unless `ALLOW_DEV_TOOLS=true`.
- `core/security.py` hashes passwords and reset tokens and creates or verifies access tokens.
- `core/email.py` delivers reset links to the local backend log or through configured SMTP.
- `core/errors.py` registers shared handlers for HTTP errors, request validation errors, and unexpected server errors.
- `core/expense_categories.py` maps transaction categories to the six groups used by limits.
- `core/progress.py` calculates progress percentages, rounded down so that 100% means the full amount was reached.
- `models/` defines the SQLAlchemy database tables.
- `schemas/` defines Pydantic request and response shapes.
- `database.py` configures the PostgreSQL engine and SQLAlchemy sessions.
- `main.py` creates the FastAPI application, configures local frontend CORS, registers shared error handlers and routers, and exposes the health check.

### Frontend modules

The frontend uses React Router for navigation and protected pages. `lib/api.ts` holds the API address and `lib/auth.ts` keeps the token in `sessionStorage`. `lib/preferences.ts` manages local appearance preferences, `lib/notifications.ts` the notification list and reminders, `lib/rewards.ts` coins, XP, levels, and equipped rewards, `lib/csvImport.ts` the CSV preview, and `lib/motion.ts` the animation helpers. Shared components provide the application layout, form controls, trend chart, startup splash, session-expiration watcher, animations, and Flow companion. Pages cover login, password reset, dashboard, transactions, goals and budgets, friends and groups, rewards, profile, and settings. The transaction page checks new expenses against the selected category's personal and shared monthly limits, requests confirmation before an over-limit save, and records a notification if the user proceeds. Completing a savings goal also creates a notification.

Flow (`components/CashFlowPet.tsx`) loads the user's transactions, goals, and groups once per session in the background, and again on opening when the data is older than 20 seconds. Its answers and messages come from fixed rules in the frontend; no external service is involved. The layout checks for friend requests and group invitations every 30 seconds, and the Goals and Friends pages refresh shared data every 25 seconds.

Colors are CSS variables in `src/index.css`. The theme and mode are attributes on the root element (`data-theme`, `data-mode`, and `data-reward-theme` for Cherry Noir). Animations are skipped when the system asks for reduced motion.

## Database Model

A user can have multiple transactions, savings goals, category budgets, reward claims, and password-reset token records, and can be linked to other users through friendships and groups. Foreign keys to users, goals, and groups cascade on delete, except `transactions.user_id`, so `DELETE /api/v1/users/me` deletes the transactions explicitly before the user, in the same database transaction.

```mermaid
erDiagram
    users ||--o{ transactions : records
    users ||--o{ savings_goals : owns
    savings_goals ||--o{ savings_contributions : receives
    users ||--o{ category_budgets : sets
    users ||--o{ password_reset_tokens : requests
    users ||--o{ reward_claims : earns
    users ||--o{ friendships : "requests or receives"
    users ||--o{ social_groups : creates
    users ||--o{ social_group_members : "joins as"
    social_groups ||--|{ social_group_members : has
    users ||--o{ social_group_invites : "sends or receives"
    social_groups ||--o{ social_group_invites : has
    users ||--o{ social_group_activities : adds
    social_groups ||--o{ social_group_activities : has

    users {
        int id PK
        string first_name
        string last_name
        text avatar_data "nullable"
        string equipped_title_id "nullable"
        string equipped_profile_frame_id "nullable"
        string email UK
        string password_hash
        int token_version
    }
    transactions {
        int id PK
        int user_id FK
        string type
        decimal amount
        string category
        string description "nullable"
        date transaction_date
    }
    savings_goals {
        int id PK
        int user_id FK
        string title
        decimal target_amount
        decimal current_amount
        date target_date "nullable"
        timestamptz created_at
    }
    savings_contributions {
        int id PK
        int goal_id FK
        decimal amount
        string description "nullable"
        timestamptz created_at
    }
    category_budgets {
        int id PK
        int user_id FK
        string category
        decimal monthly_limit
        timestamptz created_at
    }
    password_reset_tokens {
        int id PK
        int user_id FK
        string token_hash UK
        timestamptz expires_at
        timestamptz used_at "nullable"
        timestamptz created_at
    }
    reward_claims {
        int id PK
        int user_id FK
        string action_id
        int xp
        timestamptz created_at
    }
    friendships {
        int id PK
        int requester_user_id FK
        int addressee_user_id FK
        string status
        timestamptz created_at
    }
    social_groups {
        int id PK
        int owner_user_id FK
        string name
        string description "nullable"
        string group_type
        decimal target_amount
        string category "nullable"
        timestamptz created_at
    }
    social_group_members {
        int id PK
        int group_id FK
        int user_id FK
        string role
        timestamptz joined_at
    }
    social_group_invites {
        int id PK
        int group_id FK
        int invited_user_id FK
        int invited_by_user_id FK
        string status
        timestamptz created_at
    }
    social_group_activities {
        int id PK
        int group_id FK
        int user_id FK
        string activity_type
        decimal amount
        text description "nullable"
        timestamptz created_at
    }
```

```text
users
├── id             INTEGER, primary key
├── first_name     VARCHAR(50), required
├── last_name      VARCHAR(50), required
├── avatar_data    TEXT, optional profile image data
├── equipped_title_id         VARCHAR(40), optional
├── equipped_profile_frame_id VARCHAR(40), optional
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

friendships
├── id                INTEGER, primary key
├── requester_user_id INTEGER, foreign key → users.id
├── addressee_user_id INTEGER, foreign key → users.id, different from the requester
├── status            VARCHAR(12), pending, accepted, or declined
└── created_at        TIMESTAMP WITH TIME ZONE

social_groups
├── id            INTEGER, primary key
├── owner_user_id INTEGER, foreign key → users.id
├── name          VARCHAR(80)
├── description   VARCHAR(240), optional
├── group_type    VARCHAR(12), savings or spending
├── target_amount NUMERIC(12, 2), positive; the goal or the monthly limit
├── category      VARCHAR(50), only for spending groups
└── created_at    TIMESTAMP WITH TIME ZONE

social_group_members
├── id        INTEGER, primary key
├── group_id  INTEGER, foreign key → social_groups.id
├── user_id   INTEGER, foreign key → users.id, unique per group
├── role      VARCHAR(12), owner or member
└── joined_at TIMESTAMP WITH TIME ZONE

social_group_invites
├── id                 INTEGER, primary key
├── group_id           INTEGER, foreign key → social_groups.id
├── invited_user_id    INTEGER, foreign key → users.id, unique per group
├── invited_by_user_id INTEGER, foreign key → users.id
├── status             VARCHAR(12), pending, accepted, or declined
└── created_at         TIMESTAMP WITH TIME ZONE

social_group_activities
├── id            INTEGER, primary key
├── group_id      INTEGER, foreign key → social_groups.id
├── user_id       INTEGER, foreign key → users.id
├── activity_type VARCHAR(12), contribution or spending
├── amount        NUMERIC(12, 2), positive
├── description   TEXT, optional
└── created_at    TIMESTAMP WITH TIME ZONE
```

A declined or canceled friend request is deleted, so the API does not store the `declined` friendship status. Group activities are always contributions: spending in a shared limit is calculated from the members' expense transactions and is not copied into the group.

Passwords and reset tokens are never stored in plain text. Profile photos are currently stored as data URLs in the user's `avatar_data` database field. Amounts are positive; transaction type determines whether an amount is income or expense.

## Authentication and Data Access

Registration validates the submitted user data and stores an Argon2 password hash. Login checks the email and password and returns a signed JWT that is valid for 30 minutes. The frontend sends the token as `Authorization: Bearer <token>` for protected endpoints and monitors its expiration. Logout removes the token from the browser.

Password-reset requests return a generic response to avoid revealing whether an email is registered. A valid reset token is single-use, expires after 30 minutes, and is stored as a hash. Resetting the password increments the user's token version, invalidating already-issued sessions. In local development, the reset link is printed to the backend terminal; SMTP delivery is configurable through environment variables.

Transactions are private: the transaction endpoints use only the authenticated user's records, and accessing another user's transaction returns `404`. The exception is a shared limit, whose members see each other's expenses in its category for the current month. Group endpoints check membership: people who are not members get `404`, and only the creator can delete a group.

Some other data is shared on purpose. An accepted friend can read a profile with XP, counts, and all-time totals saved and spent. In a shared limit, the visible expenses include their descriptions and amounts. Friend search and the leaderboard return names, photos, and equipped rewards to any signed-in user, but no email addresses or amounts.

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
- `DELETE /me` deletes the account after checking the password in the request body; a wrong password returns `403` and deletes nothing. Groups the user created are deleted for every member, and the user's contributions disappear from other groups.
- `PUT /me/avatar` uploads a JPG, PNG, or WebP image up to 2 MB.
- `DELETE /me/avatar` removes the profile photo.
- `PATCH /me/cosmetics` saves the equipped title and photo frame.
- `GET /leaderboard` lists up to 50 accounts with name, photo, equipped title and frame, verified XP total, and their relationship to the current user; it does not return email addresses or financial data.
- `GET /me/quest-status` tells whether the friend and group quests can be claimed.
- `POST /me/reward-claims` checks the related action where the server has the data for it and records a fixed XP award once per account and action.
- `POST /me/reward-claims/test-xp` and `DELETE /me/reward-claims` add test XP and clear the user's claims. They return 404 unless `ALLOW_DEV_TOOLS=true`.

### Transactions and dashboard (`/api/v1`)

These endpoints require authentication:

- `GET /transactions` lists the current user's transactions.
- `GET /transactions/history` returns paginated history with search and type, category, and date-range filters; results can be sorted by date or amount in either direction.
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

These endpoints require authentication and only modify the current user's records:

- `GET /goals` and `POST /goals` list and create savings goals.
- `PATCH /goals/{goal_id}` updates a goal; `DELETE /goals/{goal_id}` removes it.
- `POST /goals/{goal_id}/contributions` records an amount and optional description, updates the goal's saved amount, and adds an item to its contribution history. It does not create a transaction.
- `GET /goals` includes each goal's contribution history, newest first.
- `GET /budgets` lists category limits and spending totals for the current calendar month, followed by the limits of the user's spending groups, marked with `is_shared`.
- `POST /budgets`, `PUT /budgets/{budget_id}`, and `DELETE /budgets/{budget_id}` manage monthly category limits.

Expense transactions are grouped into Home, Food, Transport, Personal, Leisure, or Other when calculating limit progress. Each budget response recalculates spending from transactions dated within the current calendar month. The configured limit remains in place when the month changes, while its spent and remaining amounts are recalculated for the new month; unused amounts do not carry forward.

### Friends and groups (`/api/v1/social`)

These endpoints require authentication:

- `GET /friends/search` finds up to 12 users by name.
- `GET /requests` lists incoming friend requests and `POST /requests` sends one.
- `POST /requests/{request_id}/accept` accepts a request; `DELETE /requests/{request_id}` declines or cancels it.
- `GET /friends` lists friends and `DELETE /friends/{friend_id}` removes one.
- `GET /friends/{friend_id}/profile` returns a friend's XP, counts, and all-time totals; it returns `403` for other users.
- `GET /groups` and `POST /groups` list the user's groups and create one. A group is either a shared savings goal or a monthly limit for one expense category.
- `GET /groups/{group_id}` returns the group with its members, former members who saved, and the 50 newest history items.
- `DELETE /groups/{group_id}` deletes a group and is limited to its creator; other members use `DELETE /groups/{group_id}/leave`.
- `POST /groups/{group_id}/activities` adds savings to a shared goal that is not complete yet.
- `GET /groups/{group_id}/invites` lists pending invitations and `POST /groups/{group_id}/invites` invites friends. Any member can invite their own accepted friends.
- `GET /group-invites` and `GET /group-invites/sent` list received and sent invitations.
- `POST /group-invites/{invite_id}/accept` joins the group; `DELETE /group-invites/{invite_id}` declines the invitation.

### Rewards

The server stores only XP claims and the equipped title and frame. Each claim awards a fixed amount once: for example, 250 XP for a daily check-in and 1,000 XP for a completed savings goal. Daily transactions, first steps, and completed goals are checked against the database. For check-ins and the weekly challenge the server checks only the date. Coins, check-in dates, and unlocked rewards are kept in `localStorage`, separately for each account in that browser, so they do not follow the user to another device.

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

Alembic migration scripts are stored in `backend/migrations/versions/`. Current revisions create the initial schema, add user names, add profile-avatar storage, add password-reset tokens plus token-version tracking, add savings goals and category budgets, create a contribution history, store verified XP reward claims for the leaderboard, add friendships and shared groups, save the equipped title and frame, and add group invitations. Apply pending changes from the repository root, with the virtual environment active:

```powershell
python -m alembic -c backend\alembic.ini upgrade head
```

## Automated Tests

- Backend tests in `backend/tests/` use pytest and FastAPI's TestClient with an in-memory SQLite database. They cover registration and login, transaction CRUD and access between users, goal and limit progress, group members, reward claims, the development reward tools, and account deletion.
- Frontend tests sit next to the code in `frontend/src/` and use Vitest, Testing Library, and jsdom. They cover the login, password reset, transactions, goals, friends, rewards, profile, and settings pages, the Flow companion, the chart and animations, and the `lib/` helpers. API calls are mocked.

The commands are in the [README](../README.md#tests). There are no end-to-end tests and no CI pipeline yet.

## Configuration and Boundaries

The backend reads local database, JWT, frontend URL, development-tool, and optional SMTP settings from `backend/.env`. `backend/.env.example` contains placeholders for setup; the real `.env` file must remain untracked. The frontend currently stores appearance, reminder, and interface preferences, notifications, and coins locally in the browser; they are not persisted by the backend. The API address is fixed in `frontend/src/lib/api.ts`, and the backend accepts browser requests only from local addresses, so both need changes before a deployment. `VITE_SHOW_DEV_TOOLS=true` in `frontend/.env.local` shows the reward test buttons on the development server only.

CI, Docker Compose, recurring transactions, bank connections, and investment tracking are not currently part of the implementation.
