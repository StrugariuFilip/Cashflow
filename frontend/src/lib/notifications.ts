import { getToken } from "./auth";
import { getRewardStorageKey } from "./rewards";

export type DailyReminderSettings = {
  enabled: boolean;
  time: string;
  petEnabled: boolean;
};

export type AppNotification = {
  id: string;
  kind: "daily-reminder" | "goal-completed" | "goal-deadline" | "budget-overrun" | "social";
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
    // Ignored: the app must work when storage is blocked.
  }
}

/** Removes what this browser saved for the logged-in account. Call it before clearing the token. */
export function clearAccountStorage() {
  try {
    const rewardKey = getRewardStorageKey();
    const prefix = storageKey("");
    Object.keys(localStorage)
      .filter((key) => key === rewardKey || key.startsWith(prefix))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignored: nothing is saved when storage is blocked.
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

export function getNotificationsEnabled() {
  try {
    return localStorage.getItem(storageKey("notifications-enabled")) !== "false";
  } catch {
    return true;
  }
}

export function saveNotificationsEnabled(enabled: boolean) {
  try {
    localStorage.setItem(storageKey("notifications-enabled"), String(enabled));
  } catch {
    // Ignored: notifications must work when storage is blocked.
  }
  window.dispatchEvent(new Event("cashflow:notification-settings-updated"));
}

export function getNotifications(): AppNotification[] {
  return readJson(storageKey("notifications"), []);
}

function saveNotifications(notifications: AppNotification[]) {
  writeJson(storageKey("notifications"), notifications);
  window.dispatchEvent(new Event("cashflow:notifications-updated"));
}

function addNotification(notification: AppNotification) {
  const notifications = getNotifications();
  if (!getNotificationsEnabled() || notifications.some((item) => item.id === notification.id)) return notifications;
  const next = [notification, ...notifications].slice(0, 30);
  saveNotifications(next);
  return next;
}

export function addSocialNotification(id: string, title: string, message: string) {
  return addNotification({ id: `social:${id}`, kind: "social", title, message, createdAt: new Date().toISOString(), readAt: null });
}

export function addGoalCompletedNotification(goalId: number, title: string) {
  if (getNotifications().some((item) => item.id === `goal-completed:${goalId}`)) return false;
  addNotification({
    id: `goal-completed:${goalId}`,
    kind: "goal-completed",
    title: "Savings goal completed",
    message: `You reached your target for ${title}. Great progress!`,
    createdAt: new Date().toISOString(),
    readAt: null,
  });
  return true;
}

export function getGoalDeadlineReminderSettings(): Record<string, boolean> {
  return readJson<Record<string, boolean>>(storageKey("goal-deadline-reminders"), {});
}

export function isGoalDeadlineReminderEnabled(goalId: number) {
  return getGoalDeadlineReminderSettings()[String(goalId)] !== false;
}

export function saveGoalDeadlineReminderSettings(settings: Record<string, boolean>) {
  writeJson(storageKey("goal-deadline-reminders"), settings);
  window.dispatchEvent(new Event("cashflow:notification-settings-updated"));
}

export function addGoalDeadlineReminder(goalId: number, title: string, targetDate: string, milestoneDays: 30 | 7 | 3, daysRemaining: number) {
  if (!getNotificationsEnabled()) return false;
  const id = `goal-deadline:${goalId}:${targetDate}:${milestoneDays}`;
  const sentIds = readJson<string[]>(storageKey("goal-deadline-reminders-sent"), []);
  if (sentIds.includes(id)) return false;

  const milestoneLabel = milestoneDays === 30 ? "one month" : milestoneDays === 7 ? "one week" : "three days";
  const notification: AppNotification = {
    id,
    kind: "goal-deadline",
    title: `Savings goal due in ${milestoneLabel}`,
    message: `${title} is due ${daysRemaining === 0 ? "today" : `in ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"}`}.`,
    createdAt: new Date().toISOString(),
    readAt: null,
  };
  const notifications = getNotifications();
  saveNotifications([notification, ...notifications].slice(0, 30));
  writeJson(storageKey("goal-deadline-reminders-sent"), [...sentIds, id].slice(-200));
  return true;
}

export function getDaysUntilDate(targetDate: string, now = new Date()) {
  const [year, month, day] = targetDate.split("-").map(Number);
  if (!year || !month || !day) return null;
  const target = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86_400_000);
}

export function addBudgetOverrunNotification(transactionId: number, category: string, amount: string) {
  return addNotification({
    id: `budget-overrun:${transactionId}`,
    kind: "budget-overrun",
    title: "Monthly limit exceeded",
    message: `${category} spending is now ${amount} over its monthly limit.`,
    createdAt: new Date().toISOString(),
    readAt: null,
  });
}

export function addDailyReminder(dateKey: string) {
  const notifications = getNotifications();
  if (!getNotificationsEnabled()) return notifications;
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

export function getSeenFlowAlerts() {
  const saved = readJson<unknown>(storageKey("flow-seen-alerts"), []);
  return Array.isArray(saved) ? saved.map(String) : [];
}

export function markFlowAlertsSeen(alerts: string[]) {
  writeJson(storageKey("flow-seen-alerts"), alerts);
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
    // Ignored: the app must work when storage is blocked.
  }
}
