import type { ReactNode } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";

import { getRewardStorageKey, REWARDS_UPDATED_EVENT } from "../lib/rewards";
import ProfilePage from "./ProfilePage";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../components/PageLayout", () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));

const account = { id: 1, first_name: "Ana", last_name: "Pop", email: "ana@example.com", avatar_data: null };
let clickLink: MockInstance<() => void>;
let answer: (response: object) => void;

async function openAndClick(name: string) {
  const request = vi.fn((url: string, _init?: RequestInit) => url.endsWith("/users/me")
    ? Promise.resolve({ ok: true, json: async () => account })
    : new Promise((resolve) => { answer = resolve; }));
  vi.stubGlobal("fetch", request);
  render(<MemoryRouter><ProfilePage /></MemoryRouter>);
  const row = await screen.findByRole("button", { name });
  await userEvent.click(row);
  expect(row).toBeDisabled();
  const [url, init] = request.mock.calls[request.mock.calls.length - 1];
  return { row, path: url.split("/api/v1")[1], init };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.setItem("cashflow_token", "token");
  clickLink = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  URL.createObjectURL = vi.fn(() => "blob:csv");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => { sessionStorage.clear(); localStorage.clear(); });

it("requests a reset link for the account email and confirms it", async () => {
  const { row, path, init } = await openAndClick("Send link");
  expect(path).toBe("/auth/password-reset/request");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ email: "ana@example.com" });
  expect(toast.success).not.toHaveBeenCalled();

  answer({ ok: true, json: async () => ({ message: "Sent" }) });
  await waitFor(() => expect(row).toBeEnabled());
  expect(toast.success).toHaveBeenCalledWith("Password reset instructions are on their way.", { description: "Check ana@example.com for the link." });
});

it("shows why the reset link could not be requested", async () => {
  const { row } = await openAndClick("Send link");
  answer({ ok: false, json: async () => ({ detail: "Try again later." }) });
  await waitFor(() => expect(row).toBeEnabled());
  expect(toast.error).toHaveBeenCalledWith("Try again later.");
  expect(toast.success).not.toHaveBeenCalled();
});

it("downloads every transaction as CSV", async () => {
  const { row, path, init } = await openAndClick("Export CSV");
  expect(path).toBe("/transactions/export");
  expect(init?.headers).toEqual({ Authorization: "Bearer token" });

  const file = new Blob(["type,amount"]);
  answer({ ok: true, blob: async () => file });
  await waitFor(() => expect(row).toBeEnabled());
  expect(URL.createObjectURL).toHaveBeenCalledWith(file);
  expect(clickLink.mock.contexts[0]).toHaveProperty("download", "cashflow-transactions.csv");
  expect(toast.success).toHaveBeenCalledWith("Transactions exported.");
});

it("does not download anything when the export fails", async () => {
  const { row } = await openAndClick("Export CSV");
  answer({ ok: false, json: async () => ({ detail: "Not authenticated" }) });
  await waitFor(() => expect(row).toBeEnabled());
  expect(toast.error).toHaveBeenCalledWith("Not authenticated");
  expect(clickLink).not.toHaveBeenCalled();
});

it("shows the level, XP and coins saved by Rewards and follows their updates", async () => {
  localStorage.setItem(getRewardStorageKey(), JSON.stringify({ points: 1395, lifetimeXp: 2450 }));
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => account })));
  render(<MemoryRouter><ProfilePage /></MemoryRouter>);

  const level = await screen.findByRole("progressbar", { name: "Level progress" });
  const steps = () => [...level.querySelectorAll<HTMLElement>("[style*=width]")].map((step) => step.style.width);
  expect(level).toHaveTextContent("Level 3 of 10");
  expect(steps()).toEqual(["100%", "100%", "100%", "45%", "0%", "0%", "0%", "0%", "0%", "0%"]);
  expect(screen.getByText("2,450")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "1,395 coins" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /View rewards/ })).toHaveAttribute("href", "/rewards");
  expect(screen.getByRole("link", { name: "Open settings" })).toHaveAttribute("href", "/settings");

  localStorage.setItem(getRewardStorageKey(), JSON.stringify({ points: 1420, lifetimeXp: 11290 }));
  act(() => { window.dispatchEvent(new Event(REWARDS_UPDATED_EVENT)); });
  expect(level).toHaveTextContent("Level 10 of 10");
  expect(new Set(steps())).toEqual(new Set(["100%"]));
  expect(screen.getByText("11,290")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "1,420 coins" })).toBeInTheDocument();
});

it("edits the name in the detail boxes", async () => {
  const request = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: true, json: async () => ({ ...account, ...(init?.body ? JSON.parse(String(init.body)) : {}) }) }));
  vi.stubGlobal("fetch", request);
  render(<MemoryRouter><ProfilePage /></MemoryRouter>);
  const user = userEvent.setup();

  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const firstName = screen.getByRole("textbox", { name: "First name" });
  expect(firstName).toHaveFocus();
  expect(screen.queryByRole("textbox", { name: "Email" })).not.toBeInTheDocument();
  await user.clear(firstName);
  await user.type(firstName, "Maria");
  await user.click(screen.getByRole("button", { name: "Save changes" }));

  expect(await screen.findByRole("heading", { name: "Maria Pop" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(request.mock.calls.find(([, init]) => init?.method === "PATCH")?.[1]?.body).toBe(JSON.stringify({ first_name: "Maria", last_name: "Pop" }));
});

const owner = { user_id: 1, role: "owner" };
const other = { user_id: 2, role: "member" };
const groups = [
  { id: 1, name: "Ski trip", members: [owner, other] },
  { id: 2, name: "Only me", members: [owner] },
  { id: 3, name: "Bo's group", members: [{ user_id: 2, role: "owner" }, { user_id: 1, role: "member" }] },
];

async function openDeleteDialog(deletion: object = { ok: true, status: 204 }) {
  sessionStorage.setItem("cashflow_token", `x.${btoa(JSON.stringify({ sub: "1" }))}.x`);
  const request = vi.fn(async (url: string, init?: RequestInit) => init?.method === "DELETE"
    ? deletion
    : { ok: true, json: async () => url.endsWith("/social/groups") ? groups : account });
  vi.stubGlobal("fetch", request);
  render(
    <MemoryRouter initialEntries={["/profile"]}>
      <Routes>
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  const opener = await screen.findByRole("button", { name: "Delete account" });
  await user.click(opener);
  const dialog = within(screen.getByRole("alertdialog", { name: "Delete your account?" }));
  const deletions = () => request.mock.calls.filter(([, init]) => init?.method === "DELETE");
  return { user, opener, dialog, deletions };
}

it("names the shared groups that will be deleted and needs a password", async () => {
  const { user, dialog } = await openDeleteDialog();
  expect(await dialog.findByText("Ski trip")).toBeInTheDocument();
  expect(dialog.queryByText("Only me")).not.toBeInTheDocument();
  expect(dialog.queryByText("Bo's group")).not.toBeInTheDocument();

  const confirm = dialog.getByRole("button", { name: "Delete account" });
  expect(confirm).toBeDisabled();
  expect(dialog.getByLabelText(/password/)).toHaveFocus();
  await user.keyboard("secret");
  expect(confirm).toBeEnabled();
});

it.each(["Escape", "Cancel"])("closes with %s without deleting anything", async (way) => {
  const { user, opener, dialog, deletions } = await openDeleteDialog();
  await user.keyboard("secret");
  if (way === "Escape") await user.keyboard("{Escape}");
  else await user.click(dialog.getByRole("button", { name: "Cancel" }));

  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
  expect(deletions()).toHaveLength(0);
  await user.click(opener);
  expect(screen.getByLabelText(/password/)).toHaveValue("");
});

it("keeps the account and the session when the password is wrong", async () => {
  const { user, dialog } = await openDeleteDialog({ ok: false, status: 403, json: async () => ({ detail: "The password is incorrect." }) });
  localStorage.setItem(getRewardStorageKey(), "{}");
  await user.keyboard("wrong{Enter}");

  expect(await dialog.findByRole("alert")).toHaveTextContent("The password is incorrect.");
  expect(localStorage.getItem(getRewardStorageKey())).toBe("{}");
  expect(sessionStorage.getItem("cashflow_token")).not.toBeNull();
  expect(screen.queryByText("Login page")).not.toBeInTheDocument();
});

it("deletes the account, clears only its saved data and opens the login page", async () => {
  const kept = { "cashflow_rewards_preview_v1:12": "{}", "cashflow:12:notifications": "[]", cashflow_color_mode: "light" };
  Object.entries({ ...kept, "cashflow_rewards_preview_v1:1": "{}", "cashflow:1:notifications": "[]", "cashflow:1:reminder-settings": "{}" })
    .forEach(([key, value]) => localStorage.setItem(key, value));
  const { user, dialog, deletions } = await openDeleteDialog();
  await user.keyboard("secret");
  await user.click(dialog.getByRole("button", { name: "Delete account" }));

  expect(await screen.findByText("Login page")).toBeInTheDocument();
  expect(deletions()).toHaveLength(1);
  expect(deletions()[0][0]).toMatch(/\/api\/v1\/users\/me$/);
  expect(deletions()[0][1]?.body).toBe(JSON.stringify({ password: "secret" }));
  expect({ ...localStorage }).toEqual(kept);
  expect(sessionStorage.getItem("cashflow_token")).toBeNull();
  expect(toast.success).toHaveBeenCalledWith("Your account has been deleted.");
});
