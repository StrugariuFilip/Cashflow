import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getToken } from "../lib/auth";
import LoginPage from "./LoginPage";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<h1>Dashboard page</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("LoginPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
  });

  it("shows decorative goal cards next to the form without calling the server", () => {
    renderLoginPage();

    expect(screen.getByRole("heading", { level: 1, name: "Welcome back" })).toBeInTheDocument();
    const cards = screen.getByText("Summer trip").closest('[aria-hidden="true"]');
    for (const text of ["Emergency fund2,100saved of 3,000", "New laptop1,850saved of 4,000", "Summer trip1,240saved of 2,000"]) {
      expect(cards).toHaveTextContent(text);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the password rule only on registration", async () => {
    const user = userEvent.setup();
    renderLoginPage();

    expect(screen.getByLabelText("Password", { selector: "input" })).not.toHaveAccessibleDescription();

    await user.click(screen.getByRole("button", { name: "Create an account" }));

    expect(screen.getByRole("heading", { level: 1, name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Password", { selector: "input" })).toHaveAccessibleDescription(
      "Choose a password with at least 8 characters.",
    );
  });

  it("requests a reset link and returns to log in", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "Check your inbox." }));
    renderLoginPage();

    await user.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.queryByLabelText("Password", { selector: "input" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.click(screen.getByRole("button", { name: "Request reset link" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Check your inbox.");
    await user.click(screen.getByRole("button", { name: "Back to log in" }));
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("shows registration validation errors without sending a request", async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(screen.getByRole("button", { name: "Create an account" }));
    await user.type(screen.getByLabelText("First name"), "Sam");
    await user.type(screen.getByLabelText("Last name"), "Taylor");
    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "password123");
    await user.type(screen.getByLabelText("Confirm password"), "different123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("The passwords do not match.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("logs in, stores the token, and navigates to the dashboard", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ access_token: "test-access-token", token_type: "bearer" }),
    );
    renderLoginPage();

    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "password123");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("heading", { name: "Dashboard page" })).toBeInTheDocument();
    expect(getToken()).toBe("test-access-token");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/auth\/login$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "sam@example.com", password: "password123" }),
      }),
    );
  });

  it("saves the token only after the cards have left, with the button disabled", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: "test-access-token" }));
    renderLoginPage();

    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "password123");
    expect(document.querySelector(".is-leaving")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => expect(document.querySelector(".is-leaving")).not.toBeNull());
    expect(getToken()).toBe("");
    expect(screen.getByRole("button", { name: "Processing..." })).toBeDisabled();

    expect(await screen.findByRole("heading", { name: "Dashboard page" })).toBeInTheDocument();
    expect(getToken()).toBe("test-access-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("creates an account and automatically logs the user in", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ id: 7, email: "sam@example.com" }, 201))
      .mockResolvedValueOnce(jsonResponse({ access_token: "new-user-token" }));
    renderLoginPage();

    await user.click(screen.getByRole("button", { name: "Create an account" }));
    await user.type(screen.getByLabelText("First name"), "Sam");
    await user.type(screen.getByLabelText("Last name"), "Taylor");
    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "password123");
    await user.type(screen.getByLabelText("Confirm password"), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Dashboard page" })).toBeInTheDocument();
    expect(getToken()).toBe("new-user-token");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          first_name: "Sam",
          last_name: "Taylor",
          email: "sam@example.com",
          password: "password123",
        }),
      }),
    );
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "sam@example.com", password: "password123" }),
      }),
    );
  });

  it("shows a useful message when credentials are rejected", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "Unauthorized" }, 401));
    renderLoginPage();

    await user.type(screen.getByLabelText("Email address"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    const { toast } = await import("sonner");
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("The email or password is incorrect.");
    });
    expect(getToken()).toBe("");
    expect(document.querySelector(".is-leaving")).toBeNull();
    expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
  });
});
