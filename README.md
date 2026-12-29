# CashFlow

**CashFlow** is a full-stack web application for managing personal finances. Users can register and sign in, manage their income and expenses, review financial summaries on the dashboard, plan savings goals and monthly limits, and save together with friends.

> Developed as a personal finance project for the Computer Engineering program at USV.
> Project planning: [GitHub Projects](https://github.com/users/StrugariuFilip/projects) · [CashFlow milestones](https://github.com/StrugariuFilip/Cashflow/milestones)

---


https://github.com/user-attachments/assets/3d2ede84-bf42-47a7-8c1b-e7366274153c


## Screenshots

**Dashboard**

![Dashboard with balance, spending by category, and recent transactions](docs/screenshots/dashboard.png)

<table>
  <tr>
    <td width="50%" valign="top"><b>Login</b><br><img src="docs/screenshots/login.png" alt="Login page with email and password" width="100%"></td>
    <td width="50%" valign="top"><b>Transactions</b><br><img src="docs/screenshots/transactions.png" alt="Transaction history with filters and sorting" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>Goals & budgets</b><br><img src="docs/screenshots/goals.png" alt="Savings goals, monthly limits, and savings activity" width="100%"></td>
    <td width="50%" valign="top"><b>Friends & groups</b><br><img src="docs/screenshots/friends.png" alt="Shared groups and the friends list" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>Progress & rewards</b><br><img src="docs/screenshots/rewards.png" alt="Level, daily quests, check-in streak, and milestones" width="100%"></td>
    <td width="50%" valign="top"><b>Profile</b><br><img src="docs/screenshots/profile.png" alt="Profile with level, XP, coins, and personal details" width="100%"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>Settings</b><br><img src="docs/screenshots/settings.png" alt="Theme, profile, and reminder settings" width="100%"></td>
    <td width="50%" valign="top" align="center"><b>Flow assistant</b><br><img src="docs/screenshots/flow.png" alt="Flow answering a question about this month’s spending" width="240"></td>
  </tr>
</table>

### Themes

CashFlow has several color themes, each with a light and a dark mode. Cherry Noir, shown here in light mode, is unlocked with coins from Progress & Rewards.

![Dashboard in the light version of the Cherry Noir theme](docs/screenshots/premium.png)

---

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Installation and Running](#installation-and-running)
- [Environment Configuration](#environment-configuration)
- [Tests](#tests)
- [API](#api)
- [Security and Validation](#security-and-validation)
- [Requirements Coverage](#requirements-coverage)
- [Milestones and Roadmap](#milestones-and-roadmap)
- [Documentation](#documentation)

---

## Features

**Authentication and account**
- Email and password registration and login; passwords are stored as Argon2 hashes.
- JWT-based sessions that last 30 minutes, automatic logout when a token expires, and local logout.
- Password reset from the login page or the profile, using a one-time link that expires after 30 minutes; delivery can use the local console or SMTP.
- Profile page with editable name, an uploadable or removable profile photo, level, XP, and coins, and a CSV export of all transactions.
- Account deletion from the profile, confirmed with the password. It permanently deletes all of the user's data, including the groups they created.
- Settings for the color theme, light or dark mode, title badge, photo frame, daily reminder, and Flow tips. The photo frame is also saved to the account; the other preferences stay in the browser.

**Transactions**
- Create, edit, and delete income and expense transactions, with amount, category, date, and optional description.
- Paginated transaction history with type and category filters, date ranges, search, and sorting by date or amount.
- Import up to 500 transactions from a CSV after previewing row validation. Invalid rows cannot be selected, possible duplicates start unselected, and the chosen rows are saved together.
- Export all transactions matching the active history filters as an Excel-friendly CSV file.
- Each user can modify only their own transactions. What friends and group members can see is described under [Friends and groups](#friends-and-groups).

**Dashboard**
- Income, expenses, balance, recent transactions, spending by category, and a short view of monthly limits and savings goals.
- A chart that switches between the balance and an income and expense comparison.
- Yearly, monthly, and weekly views, with details for a selected day of the week.

**Savings plan**
- Create savings goals with a target amount and optional date, record contributions, and track progress.
- Add an optional note to each contribution and review a combined, newest-first savings history.
- Set monthly limits for expense categories and compare them with recorded expenses.
- Limit usage is recalculated from expense transactions in the current calendar month, so it resets automatically when the month changes while the configured limit stays in place.
- New expenses are checked against the matching personal and shared monthly limits as you enter an amount. CashFlow asks for confirmation before saving an over-limit expense and adds a notification if you proceed.
- Completed savings goals receive a distinct completed state and a notification. Goal contributions update goal progress only; they do not create transactions.
- Each savings goal with a target date shows a live countdown and can send in-app reminders about one month, one week, and three days before the deadline. Reminders can be enabled or disabled per goal.

<a id="friends-and-groups"></a>
**Friends and groups**
- Find people by name, send and answer friend requests, and remove friends.
- Create a shared savings goal or a shared monthly limit for one expense category, and invite friends to it. Invitations can be accepted or declined.
- Members add savings to a shared goal. Shared limits need no manual entries: they count the members' expenses in that category for the current month.
- Shared plans show what each member added or spent and a history. People who leave a savings group stay listed with what they saved.
- Members can leave a group; only its creator can delete it.
- Friends can open each other's profile, which shows XP, the number of transactions and savings entries, and the all-time totals saved and spent. Members of a shared limit see each other's expenses in that category for the current month. Email addresses are never shown.

**Progress and rewards**
- Earn coins and XP from daily transactions, check-ins, the weekly challenge, first steps (goal, limit, friend, group savings), and completed savings goals. Each coin earned also gives 10 XP.
- Reach up to level 10, one level for every 1,000 XP, and follow streaks and milestones.
- Spend coins on the Cherry Noir theme, the Steady Builder title, or the Orbit photo frame. The CashFlow Legend title and the Legend Aura frame unlock at level 10.
- An XP leaderboard shows names, photos, equipped titles and frames, and XP, but no emails or amounts. XP on the leaderboard is checked by the server; coins and unlocked rewards are kept in the browser, separately for each account.

**Flow assistant and notifications**
- Flow is a small companion on every page after login. It answers four fixed questions from your own data: spending this month, goals, shared groups, and a savings tip. It uses fixed rules, not an AI service.
- Flow looks worried when a shared limit is exceeded and happy when a shared goal is reached, with a badge until you open it. It can be turned off in Settings.
- The bell collects friend requests, group invitations, goal and limit alerts, and an optional daily reminder. Notifications stay in the browser and can be paused.

**Themes**
- Four themes are always available: Electric plum, Violet night, Blue hour, and Neon pop. Cherry Noir is unlocked in Progress & Rewards. Each one has a light and a dark mode.

---

## Tech Stack

| Area | Technologies |
|---|---|
| Backend | Python, FastAPI, Uvicorn |
| Database | PostgreSQL, SQLAlchemy 2.0, psycopg |
| Migrations | Alembic |
| Authentication | JWT, Argon2 (`argon2-cffi`) |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| UI | React Router, Sonner notifications |
| Tests | pytest with FastAPI's TestClient, Vitest with Testing Library |
| Documentation | Markdown in `docs/`, Swagger UI generated by FastAPI |

---

## Architecture

```mermaid
flowchart TD
    U([User]) --> FE
    subgraph FE[Frontend - React + Vite]
        P1[Login and password reset]
        P2[Dashboard]
        P3[Transactions]
        P4[Profile and settings]
        P5[Goals and budgets]
        P6[Friends and groups]
        P7[Progress and rewards]
        P8[Flow assistant]
        AC[API client and session handling]
        P1 --> AC
        P2 --> AC
        P3 --> AC
        P4 --> AC
        P5 --> AC
        P6 --> AC
        P7 --> AC
        P8 --> AC
    end
    AC -- "HTTP + JSON + Bearer token" --> BE
    subgraph BE[Backend - FastAPI]
        AUTH[Authentication and password reset]
        USERS[Profile, rewards, and leaderboard]
        TX[Transactions and CSV]
        SUM[Dashboard summary]
        FIN[Goals and budgets]
        SOC[Friends and groups]
    end
    DB[(PostgreSQL)]
    AUTH --> DB
    USERS --> DB
    TX --> DB
    SUM --> DB
    FIN --> DB
    SOC --> DB
```

See [`docs/architecture.md`](docs/architecture.md) for the backend, database, and API details.

---

## Project Structure

```text
Cashflow/
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── app/
│   │   ├── api/                 # auth, users and rewards, transactions, goals and budgets, social
│   │   ├── core/                # dependencies, security, email, errors, expense categories, progress
│   │   ├── models/              # users, transactions, password resets, goals, budgets, rewards, social
│   │   ├── schemas/             # Pydantic request and response schemas
│   │   ├── database.py
│   │   └── main.py
│   ├── migrations/versions/     # Alembic schema revisions
│   ├── tests/                   # pytest suite
│   ├── requirements.txt
│   └── requirements-dev.txt     # adds the test dependencies
├── frontend/
│   ├── public/                  # favicon and brand assets
│   ├── src/
│   │   ├── components/          # layout, form controls, charts, animations, Flow, startup splash
│   │   ├── lib/                 # API, auth, categories, CSV import, notifications, preferences, rewards
│   │   ├── pages/               # login, reset password, dashboard, transactions, goals, friends, rewards, profile, settings
│   │   ├── test/                # Vitest setup
│   │   ├── types/
│   │   ├── App.tsx
│   │   ├── index.css
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
├── docs/                        # documentation and screenshots
├── sample-transactions.csv      # example file for the CSV import
├── .gitignore
└── README.md
```

## Installation and Running

### Prerequisites

- Python 3.15
- Node.js 22.22.2 or later in the 22.x line, or 24.15 or later in the 24.x line, with npm
- PostgreSQL running locally

### 1. Create the database

For example, from `psql`:

```sql
CREATE DATABASE cashflow;
```

### 2. Configure and start the backend

From the repository root:

```powershell
py -3.15 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
notepad backend\.env
python -m alembic -c backend\alembic.ini upgrade head
python -m uvicorn app.main:app --app-dir backend --reload
```

After activation, use `python` as shown: `py -3.15` would still run the global interpreter. If PowerShell blocks the activation script, run `Set-ExecutionPolicy -Scope Process RemoteSigned` in the same terminal and try again.

Run the commands from the repository root, because the backend looks for `backend/.env` relative to it. Set `DATABASE_URL` and `JWT_SECRET` in `backend/.env` before running migrations. The API runs at <http://127.0.0.1:8000>; interactive API documentation is at <http://127.0.0.1:8000/docs>.

For local password-reset development, keep `PASSWORD_RESET_DELIVERY=console`; the one-time link appears in the backend terminal. SMTP delivery requires the SMTP settings described below.

### 3. Start the frontend

In a second terminal:

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Vite prints the frontend address, usually <http://localhost:5173>. The frontend calls the API at `http://127.0.0.1:8000`; the address is set in `frontend/src/lib/api.ts`.

### 4. Check the backend and database

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
```

When PostgreSQL is available, the response contains `status: ok` and `database: connected`. If the database cannot be reached, the endpoint returns **503**.

---

## Environment Configuration

Copy `backend/.env.example` to `backend/.env` and replace the sample database and JWT values with local values. `backend/.env` contains secrets and must not be committed.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL SQLAlchemy connection string |
| `JWT_SECRET` | Secret used to sign access tokens |
| `FRONTEND_URL` | Frontend base URL used in password-reset links; defaults to `http://localhost:5173` |
| `ALLOW_DEV_TOOLS` | `true` enables the reward test endpoints for local demos; defaults to `false`, and must stay off in production |
| `PASSWORD_RESET_DELIVERY` | `console` for local development or `smtp` for email delivery |
| `SMTP_HOST`, `SMTP_PORT` | SMTP server address and port; the server must support STARTTLS, and the port defaults to `587` |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | Optional SMTP login credentials, if required by the provider |
| `SMTP_FROM` | Sender address for reset emails |

### Reward test tools

Progress & Rewards has two test buttons, "+100 XP test" and "Reset". They are hidden by default and appear only on the development server (`npm.cmd run dev`), never in a production build. To turn them on:

1. Set `ALLOW_DEV_TOOLS=true` in `backend/.env` and restart the backend. Otherwise, the endpoints return `404`.
2. From the repository root, create `frontend/.env.local`, which Git ignores:

```powershell
if (-not (Test-Path frontend\.env.local)) { Copy-Item frontend\.env.example frontend\.env.local }
notepad frontend\.env.local
```

3. Set `VITE_SHOW_DEV_TOOLS=true` in it and restart the frontend.

---

## Tests

The backend tests use an in-memory SQLite database, so they do not need PostgreSQL. From the repository root, with the virtual environment active:

```powershell
python -m pip install -r backend\requirements-dev.txt
python -m pytest backend
```

Frontend tests, lint, and the production build:

```powershell
cd frontend
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

---

## API

Routes marked ✔ require `Authorization: Bearer <token>`.

| Method | Route | Auth | Description |
|---|---|:---:|---|
| GET | `/health` | – | Checks API and database connectivity |
| POST | `/api/v1/auth/register` | – | Creates an account |
| POST | `/api/v1/auth/login` | – | Verifies credentials and returns a JWT |
| POST | `/api/v1/auth/password-reset/request` | – | Requests a one-time reset link |
| POST | `/api/v1/auth/password-reset/confirm` | – | Sets a new password using a valid reset token |
| GET | `/api/v1/users/me` | ✔ | Gets the authenticated user's profile |
| GET | `/api/v1/users/leaderboard` | ✔ | Lists up to 50 users with name, photo, equipped title and frame, and verified XP |
| GET | `/api/v1/users/me/quest-status` | ✔ | Tells whether the friend and group quests can be claimed |
| PATCH | `/api/v1/users/me/cosmetics` | ✔ | Saves the equipped title and photo frame |
| POST | `/api/v1/users/me/reward-claims` | ✔ | Claims a fixed XP reward after validating the related action |
| POST | `/api/v1/users/me/reward-claims/test-xp` | ✔ | Adds 100 test XP; 404 unless `ALLOW_DEV_TOOLS=true` |
| DELETE | `/api/v1/users/me/reward-claims` | ✔ | Deletes the user's XP claims; 404 unless `ALLOW_DEV_TOOLS=true` |
| PATCH | `/api/v1/users/me` | ✔ | Updates the user's first and last name |
| DELETE | `/api/v1/users/me` | ✔ | Deletes the account and all its data; requires the password |
| PUT | `/api/v1/users/me/avatar` | ✔ | Uploads a JPG, PNG, or WebP profile photo (up to 2 MB) |
| DELETE | `/api/v1/users/me/avatar` | ✔ | Removes the profile photo |
| GET | `/api/v1/dashboard/summary` | ✔ | Returns the user's income, expenses, and balance |
| GET | `/api/v1/transactions` | ✔ | Lists the user's transactions |
| GET | `/api/v1/transactions/history` | ✔ | Returns paginated history; supports search, type/category/date filters, and sorting by date or amount |
| GET | `/api/v1/transactions/export` | ✔ | Exports all matching transactions to CSV using the active filters |
| POST | `/api/v1/transactions` | ✔ | Creates a transaction |
| POST | `/api/v1/transactions/import` | ✔ | Atomically imports up to 500 validated transactions for the authenticated user |
| GET | `/api/v1/transactions/{transaction_id}` | ✔ | Gets one of the user's transactions |
| PUT | `/api/v1/transactions/{transaction_id}` | ✔ | Replaces a transaction's data |
| PATCH | `/api/v1/transactions/{transaction_id}` | ✔ | Partially updates a transaction |
| DELETE | `/api/v1/transactions/{transaction_id}` | ✔ | Deletes a transaction |
| GET | `/api/v1/goals` | ✔ | Lists the user's savings goals and progress |
| POST | `/api/v1/goals` | ✔ | Creates a savings goal |
| PATCH | `/api/v1/goals/{goal_id}` | ✔ | Updates a savings goal |
| POST | `/api/v1/goals/{goal_id}/contributions` | ✔ | Records a described contribution and updates a goal's saved amount |
| DELETE | `/api/v1/goals/{goal_id}` | ✔ | Deletes a savings goal |
| GET | `/api/v1/budgets` | ✔ | Lists personal and shared monthly limits with current-month spending |
| POST | `/api/v1/budgets` | ✔ | Creates a monthly category limit |
| PUT | `/api/v1/budgets/{budget_id}` | ✔ | Updates a monthly category limit |
| DELETE | `/api/v1/budgets/{budget_id}` | ✔ | Deletes a monthly category limit |
| GET | `/api/v1/social/friends/search` | ✔ | Finds users by name |
| GET | `/api/v1/social/friends` | ✔ | Lists friends |
| DELETE | `/api/v1/social/friends/{friend_id}` | ✔ | Removes a friend |
| GET | `/api/v1/social/friends/{friend_id}/profile` | ✔ | Gets a friend's XP and all-time totals |
| GET | `/api/v1/social/requests` | ✔ | Lists incoming friend requests |
| POST | `/api/v1/social/requests` | ✔ | Sends a friend request |
| POST | `/api/v1/social/requests/{request_id}/accept` | ✔ | Accepts a friend request |
| DELETE | `/api/v1/social/requests/{request_id}` | ✔ | Declines or cancels a friend request |
| GET | `/api/v1/social/groups` | ✔ | Lists the user's groups |
| POST | `/api/v1/social/groups` | ✔ | Creates a group and invites friends |
| GET | `/api/v1/social/groups/{group_id}` | ✔ | Gets a group with its members and history |
| DELETE | `/api/v1/social/groups/{group_id}` | ✔ | Deletes a group; creator only |
| DELETE | `/api/v1/social/groups/{group_id}/leave` | ✔ | Leaves a group |
| POST | `/api/v1/social/groups/{group_id}/activities` | ✔ | Adds savings to a shared goal |
| GET | `/api/v1/social/groups/{group_id}/invites` | ✔ | Lists a group's pending invitations |
| POST | `/api/v1/social/groups/{group_id}/invites` | ✔ | Invites friends to a group |
| GET | `/api/v1/social/group-invites` | ✔ | Lists incoming group invitations |
| GET | `/api/v1/social/group-invites/sent` | ✔ | Lists sent group invitations and their status |
| POST | `/api/v1/social/group-invites/{invite_id}/accept` | ✔ | Joins a group |
| DELETE | `/api/v1/social/group-invites/{invite_id}` | ✔ | Declines a group invitation |

CSV imports accept `type`, `amount`, `category`, and `date` (or `transaction_date`) columns; `description` is optional. Comma- and semicolon-separated files are supported, including Romanian type values such as `venit` and `cheltuială`.

Requests for another user's transaction return **404**.

---

## Security and Validation

- Passwords are stored as Argon2 hashes, never in plain text.
- Access tokens expire; the frontend monitors expiry and ends the session.
- Password-reset tokens are one-time, expire after 30 minutes, and are stored hashed. Completing a reset invalidates existing sessions.
- Transaction and profile endpoints identify the user from the JWT and limit database operations to that user.
- Group data is available only to members, friend profiles only to accepted friends, and only accepted friends can be invited to a group.
- CSV exports neutralize cells that a spreadsheet could run as formulas.
- Pydantic schemas validate API inputs; transaction and avatar uploads also have backend validation.
- API errors use a consistent JSON envelope: `detail`, a stable `code`, and an `errors` array. Validation details omit submitted values; unexpected failures are logged and return a generic message.
- The frontend displays form feedback and notifications.
- Keep `backend/.env` and its secret values out of Git; commit only the placeholder `.env.example` if needed.

---

## Requirements Coverage

| Requirement | Status |
|---|:---:|
| React frontend, REST API, and PostgreSQL persistence | ✅ |
| Registration, login, logout, and password recovery | ✅ |
| Hashed passwords and expiring JWT sessions | ✅ |
| Per-user transaction data isolation | ✅ |
| Transaction CRUD and validated forms | ✅ |
| Dashboard totals and reports | ✅ |
| Profile details and profile photo | ✅ |
| Savings goals with progress and monthly expense limits | ✅ |
| Responsive interface, loading/empty/error states, and consistent API errors | ✅ |
| _Optional:_ filter by category or date range | ✅ |
| _Optional:_ CSV export and import | ✅ |
| _Optional:_ charts and category colors | ✅ |
| _Optional:_ friends, shared savings goals, and shared limits | ✅ |
| _Optional:_ coins, XP, levels, and unlockable rewards | ✅ |

✅ complete · 🟡 in progress · ⬜ planned

---

## Milestones and Roadmap

| # | Milestone | Scope | Status |
|---|---|---|:---:|
| M1 | Project Foundation | Repository, FastAPI, PostgreSQL, frontend setup, configuration, and migrations | ✅ |
| M2 | Authentication | Registration, login, Argon2, JWT, protected routes, and session expiry | ✅ |
| M3 | Transactions | CRUD, per-user access, validation, history, and forms | ✅ |
| M4 | Dashboard | Totals, balance, recent activity, comparisons, category spending, and charts | ✅ |
| M5 | UI/UX and Responsiveness | Responsive pages, loading/empty/error states, messages, confirmations, and consistent API errors | ✅ |
| M6 | Optional Features | Category/date filters and CSV export | ✅ |
| M7 | Quality and Delivery | Automated tests (done), CI, Docker Compose, and final documentation | 🟡 |
| M8 | Budgets and Goals | Category budgets, progress, savings history, and deadline reminders | ✅ |
| M9 | Recurring Transactions | Scheduled transactions, reminders, and duplicate prevention | ⬜ |
| M10 | Bank Accounts | CSV import (done), followed by read-only synchronization through a compatible provider | 🟡 |
| M11 | Investment Portfolio | Track holdings and portfolio performance | ⬜ |
| M12 | Financial Insights | Explainable alerts and suggestions based on spending patterns | ⬜ |

M1–M6 and M8 are complete. In M7, backend and frontend tests exist, while CI and Docker Compose are not set up yet. In M10, only the CSV import is done. M9, M11, and M12 are future roadmap ideas. Friends and groups, rewards, themes, and Flow were added outside these milestones. CashFlow does not request or store online banking passwords, and planned insights are informational rather than investment advice.

---

## Documentation

- [`docs/README.md`](docs/README.md) – documentation index
- [`docs/requirements.md`](docs/requirements.md) – project requirements
- [`docs/architecture.md`](docs/architecture.md) – application architecture, database model, and API
- [`frontend/README.md`](frontend/README.md) – frontend commands and structure
- <http://127.0.0.1:8000/docs> – interactive API reference when the backend is running
