const TOKEN_KEY = "cashflow_token";

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY) ?? "";
}

export function saveToken(token: string) {
  sessionStorage.setItem(TOKEN_KEY, token);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("cashflow:session-changed"));
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("cashflow:session-changed"));
}
