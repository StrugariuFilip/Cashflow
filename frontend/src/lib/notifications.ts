import { getToken } from "./auth";

export type DailyReminderSettings = {
  enabled: boolean;
  time: string;
  petEnabled: boolean;
};

export type AppNotification = {
  id: string;
  kind: "daily-reminder";
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};

const DEFAULT_SETTINGS: DailyReminderSettings = {
  enabled: false,
  time: "18:00",
  petEnabled: true,
};

function userScope() {
  try {
    const payloadPart = getToken().split(".")[1];
    if (!payloadPart) return "current";
    const base64 = payloadPart
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(payloadPart.length / 4) * 4, "=");
    const payload = JSON.parse(atob(base64)) as { sub?: unknown };
    return typeof payload.sub === "string" ? encodeURIComponent(payload.sub) : "current";
  } catch {
    return "current";
  }
}

function storageKey(name: string) {
  return `cashflow:${userScope()}:${name}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Notifications are a convenience; storage restrictions should not break the app.
  }
}

export function getDailyReminderSettings(): DailyReminderSettings {
  const saved = readJson<Partial<DailyReminderSettings>>(storageKey("reminder-settings"), {});
  return {
    enabled: saved.enabled === true,
    time: typeof saved.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(saved.time)
      ? saved.time
      : DEFAULT_SETTINGS.time,
    petEnabled: saved.petEnabled !== false,
  };
}

export function saveDailyReminderSettings(settings: DailyReminderSettings) {
  writeJson(storageKey("reminder-settings"), settings);
  window.dispatchEvent(new Event("cashflow:notification-settings-updated"));
}

export function getNotifications(): AppNotification[] {
  return readJson(storageKey("notifications"), []);
}

function saveNotifications(notifications: AppNotification[]) {
  writeJson(storageKey("notifications"), notifications);
  window.dispatchEvent(new Event("cashflow:notifications-updated"));
}

export function addDailyReminder(dateKey: string) {
  const notifications = getNotifications();
  const id = `daily-reminder:${dateKey}`;
  if (notifications.some((notification) => notification.id === id)) return notifications;

  const next = [
    {
      id,
      kind: "daily-reminder" as const,
      title: "Your daily money check-in",
      message: "You have not added a transaction today. Take a moment to update your CashFlow history.",
      createdAt: new Date().toISOString(),
      readAt: null,
    },
    ...notifications,
  ].slice(0, 30);
  saveNotifications(next);
  return next;
}

export function resolveDailyReminder(dateKey: string) {
  const id = `daily-reminder:${dateKey}`;
  const current = getNotifications();
  const next = current.filter((notification) => notification.id !== id);
  if (next.length !== current.length) saveNotifications(next);
  return next;
}

export function markNotificationRead(id: string) {
  const now = new Date().toISOString();
  const next = getNotifications().map((notification) =>
    notification.id === id ? { ...notification, readAt: notification.readAt ?? now } : notification,
  );
  saveNotifications(next);
  return next;
}

export function markAllNotificationsRead() {
  const now = new Date().toISOString();
  const next = getNotifications().map((notification) => ({
    ...notification,
    readAt: notification.readAt ?? now,
  }));
  saveNotifications(next);
  return next;
}

export function dismissNotification(id: string) {
  const next = getNotifications().filter((notification) => notification.id !== id);
  saveNotifications(next);
  return next;
}

export function clearNotifications() {
  saveNotifications([]);
  return [];
}

export function hasSentReminderToday(dateKey: string) {
  try {
    return localStorage.getItem(storageKey("reminder-last-sent")) === dateKey;
  } catch {
    return false;
  }
}

export function markReminderSent(dateKey: string) {
  try {
    localStorage.setItem(storageKey("reminder-last-sent"), dateKey);
  } catch {
    // In-memory interval guards still prevent repeated reminders during this visit.
  }
}
