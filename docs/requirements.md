# Requirements

CashFlow is a full-stack web application for managing personal finances. The list below describes the mandatory requirements for the first complete version, all of which are implemented. The optional improvements listed after them are implemented too; planned work is in the [roadmap](../README.md#milestones-and-roadmap).

## Mandatory Requirements
- Users can register, log in, and log out securely.
- Passwords are stored only as hashes, and authentication uses expiring JWTs.
- Each user’s data is isolated from other users’ data, except for what they share with accepted friends and group members.
- Transactions support income and expenses, with validated categories, amounts, dates, and descriptions.
- The API provides CRUD operations for transactions and consistent JSON responses.
- API errors use a consistent JSON envelope with a human-readable `detail`, a stable `code`, and an `errors` array for validation details.
- The dashboard calculates income, expenses, and balance from data persisted by the backend.
- Transaction history is sorted chronologically and deterministically, supports pagination, and works on desktop and mobile.
- The web interface is responsive and communicates with the API over HTTP/JSON.

## Optional Improvements

- Users can define savings goals with target amounts, optional target dates, and recorded contributions.
- Users can set monthly spending limits for expense categories and see progress calculated from their recorded expenses.
- Personal goals and limits are private to the authenticated user. Goal contributions update progress and do not automatically create transactions.
- Users can filter, search, and sort transactions, export them to CSV, and import them from CSV after a preview.
- Users can add friends and create shared savings goals or shared monthly limits. Group data is visible only to its members.
- Users can edit their name and photo, reset their password with a one-time link, and permanently delete their account and its data after confirming the password.
- Users earn coins and XP and can unlock titles, photo frames, and a color theme. XP on the leaderboard is checked by the server.
- Users can choose a color theme and a light or dark mode.
- The Flow assistant answers a few fixed questions from the user's own data.
