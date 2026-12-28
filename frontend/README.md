# CashFlow Frontend

The CashFlow web interface, built with React 19, TypeScript, Vite, and Tailwind CSS 4. For the full setup, including the backend and the database, see the [main README](../README.md#installation-and-running).

## Commands

Node.js 22.22.2 or later in the 22.x line, or 24.15 or later in the 24.x line, is required. In PowerShell, from this folder:

```powershell
npm.cmd install
npm.cmd run dev
```

| Command | Purpose |
|---|---|
| `npm.cmd run dev` | Starts the development server, usually on <http://localhost:5173> |
| `npm.cmd test` | Runs all tests once with Vitest |
| `npm.cmd run test:watch` | Runs the tests again on every change |
| `npm.cmd run lint` | Checks the code with Oxlint, configured in `.oxlintrc.json` |
| `npm.cmd run build` | Checks the types and creates the production build in `dist/` |
| `npm.cmd run preview` | Serves the production build locally |

The API address is set in `src/lib/api.ts` and defaults to `http://127.0.0.1:8000`.

## Structure

- `src/pages/`: one component per page. The routes are in `src/App.tsx`.
- `src/components/`: shared layout, form controls, charts, animations, and the Flow assistant.
- `src/lib/`: API and session helpers, categories, CSV import, notifications, preferences, and rewards.
- `src/types/`: types for the API data.
- `src/index.css`: Tailwind setup, theme variables, and shared styles. Use its variables for colors, so that every theme and the light and dark modes stay readable.

Tests are next to the files they cover and end in `.test.ts` or `.test.tsx`.
