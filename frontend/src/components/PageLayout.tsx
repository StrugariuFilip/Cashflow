import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { clearToken } from "../lib/auth";
import { getToken } from "../lib/auth";
import { API_URL } from "../lib/api";
import { applyMode, getSavedMode, type ColorMode } from "../lib/preferences";
import { applyEquippedRewardTheme, getEquippedProfileFrame, getProfileFrameAvatarClass, LEGEND_FRAME_ID, ORBIT_FRAME_ID, REWARDS_UPDATED_EVENT } from "../lib/rewards";
import CashFlowPet from "./CashFlowPet";
import CashFlowMark from "./CashFlowMark";
import {
  addDailyReminder,
  addSocialNotification,
  addGoalDeadlineReminder,
  clearNotifications,
  dismissNotification,
  getDailyReminderSettings,
  getNotificationsEnabled,
  getNotifications,
  getDaysUntilDate,
  isGoalDeadlineReminderEnabled,
  hasSentReminderToday,
  markAllNotificationsRead,
  markReminderSent,
  markNotificationRead,
  resolveDailyReminder,
  saveNotificationsEnabled,
  type AppNotification,
} from "../lib/notifications";

export default function PageLayout({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>(getNotifications);
  const [processingGroupInviteId, setProcessingGroupInviteId] = useState<number | null>(null);
  const [notificationsEnabled, setNotificationsEnabledState] = useState(getNotificationsEnabled);
  const [processingFriendRequestId, setProcessingFriendRequestId] = useState<number | null>(null);
  const [mode, setMode] = useState<ColorMode>(getSavedMode);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [avatarData, setAvatarData] = useState("");
  const [avatarFrame, setAvatarFrame] = useState(() => getEquippedProfileFrame());
  const [petEnabled, setPetEnabled] = useState(() => getDailyReminderSettings().petEnabled);

  useEffect(() => setSearch(searchParams.get("search") ?? ""), [searchParams]);
  useEffect(() => setMobileMenuOpen(false), [location.pathname]);

  useEffect(() => {
    let active = true;
    let lastSocialSnapshot: string | null = null;
    const checkSocialUpdates = async () => {
      try {
        const headers = { Authorization: `Bearer ${getToken()}` };
        const [requestResponse, inviteResponse, sentInviteResponse] = await Promise.all([
          fetch(`${API_URL}/api/v1/social/requests`, { headers }),
          fetch(`${API_URL}/api/v1/social/group-invites`, { headers }),
          fetch(`${API_URL}/api/v1/social/group-invites/sent`, { headers }),
        ]);
        if (!requestResponse.ok || !inviteResponse.ok || !sentInviteResponse.ok) return;
        const requests = await requestResponse.json() as { id: number; name: string }[];
        const invites = await inviteResponse.json() as { id: number; group_name: string; group_type: "savings" | "spending"; inviter_name: string }[];
        const sentInvites = await sentInviteResponse.json() as { id: number; group_name: string; invitee_name: string; status: "pending" | "accepted" | "declined"; created_at: string }[];
        if (!active) return;
        for (const request of requests) addSocialNotification(`friend-request:${request.id}`, "New friend request", `${request.name} sent you a friend request.`);
        for (const invite of invites) addSocialNotification(`group-invite:${invite.id}`, "Group invitation", `${invite.inviter_name} invited you to “${invite.group_name}”, a shared ${invite.group_type === "savings" ? "savings goal" : "spending limit"}.`);
        for (const invite of sentInvites) {
          if (invite.status === "declined") addSocialNotification(`group-invite-declined:${invite.id}:${invite.created_at}`, "Group invitation declined", `${invite.invitee_name} declined your invitation to “${invite.group_name}”.`);
        }
        const socialSnapshot = JSON.stringify({
          requests: requests.map((request) => request.id).sort(),
          receivedInvites: invites.map((invite) => invite.id).sort(),
          sentInvites: sentInvites.map((invite) => [invite.id, invite.status]).sort((a, b) => Number(a[0]) - Number(b[0])),
        });
        if (lastSocialSnapshot !== null && lastSocialSnapshot !== socialSnapshot) {
          window.dispatchEvent(new Event("cashflow:social-updated"));
        }
        lastSocialSnapshot = socialSnapshot;
        const pendingIds = new Set([
          ...requests.map((request) => `social:friend-request:${request.id}`),
          ...invites.map((invite) => `social:group-invite:${invite.id}`),
        ]);
        for (const notification of getNotifications()) {
          if (notification.kind === "social" && /^(social:friend-request:|social:group-invite:)/.test(notification.id) && !pendingIds.has(notification.id)) {
            dismissNotification(notification.id);
          }
        }
      } catch {
        // Retry on the next poll.
      }
    };
    void checkSocialUpdates();
    const interval = window.setInterval(() => void checkSocialUpdates(), 30_000);
    window.addEventListener("focus", checkSocialUpdates);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", checkSocialUpdates); };
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNotificationsOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [notificationsOpen]);

  useEffect(() => {
    let checkingReminder = false;
    let checkingGoalReminders = false;

    const checkDailyReminder = async () => {
      const settings = getDailyReminderSettings();
      setPetEnabled(settings.petEnabled);
      if (!settings.enabled || !getNotificationsEnabled()) return;

      const now = new Date();
      const dateKey = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
      const [targetHour, targetMinute] = settings.time.split(":").map(Number);
      const afterReminderTime = now.getHours() * 60 + now.getMinutes() >= targetHour * 60 + targetMinute;
      if (!afterReminderTime || hasSentReminderToday(dateKey) || checkingReminder) return;

      checkingReminder = true;
      try {
        const response = await fetch(`${API_URL}/api/v1/transactions`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (!response.ok) return;
        const transactions = await response.json() as { transaction_date: string }[];
        const alreadyLoggedToday = transactions.some((transaction) => transaction.transaction_date === dateKey);
        if (!alreadyLoggedToday && getNotificationsEnabled()) {
          setNotifications(addDailyReminder(dateKey));
          toast("Your daily money check-in is ready.");
        }
        markReminderSent(dateKey);
      } catch {
        // Retry on the next interval or when the user returns to the tab.
      } finally {
        checkingReminder = false;
      }
    };

    const checkGoalDeadlineReminders = async () => {
      if (!getNotificationsEnabled() || checkingGoalReminders) return;
      checkingGoalReminders = true;
      try {
        const response = await fetch(`${API_URL}/api/v1/goals`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        if (!response.ok) return;
        const goals = await response.json() as { id: number; title: string; target_date: string | null; progress_percentage: number }[];
        for (const goal of goals) {
          if (!goal.target_date || goal.progress_percentage >= 100 || !isGoalDeadlineReminderEnabled(goal.id)) continue;
          const daysRemaining = getDaysUntilDate(goal.target_date);
          if (daysRemaining === null || daysRemaining < 0) continue;
          const milestone = daysRemaining <= 3 ? 3 : daysRemaining <= 7 ? 7 : daysRemaining <= 30 ? 30 : null;
          if (milestone && addGoalDeadlineReminder(goal.id, goal.title, goal.target_date, milestone, daysRemaining)) {
            toast(daysRemaining === 0 ? `“${goal.title}” is due today.` : `“${goal.title}” is due in ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"}.`);
          }
        }
      } catch {
        // Retry on the next interval or when the user returns to the app.
      } finally {
        checkingGoalReminders = false;
      }
    };

    const refreshNotifications = () => setNotifications(getNotifications());
    const refreshReminderSettings = () => {
      setNotificationsEnabledState(getNotificationsEnabled());
      void checkDailyReminder();
      void checkGoalDeadlineReminders();
    };
    const resolveReminderForTransaction = (event: Event) => {
      const transactionDate = (event as CustomEvent<string>).detail;
      const now = new Date();
      const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
      if (transactionDate === today) setNotifications(resolveDailyReminder(today));
    };
    const checkAllReminders = () => {
      void checkDailyReminder();
      void checkGoalDeadlineReminders();
    };
    const interval = window.setInterval(checkAllReminders, 60_000);
    window.addEventListener("focus", checkAllReminders);
    window.addEventListener("cashflow:notification-settings-updated", refreshReminderSettings);
    window.addEventListener("cashflow:notifications-updated", refreshNotifications);
    window.addEventListener("cashflow:transaction-created", resolveReminderForTransaction);
    window.addEventListener("storage", refreshReminderSettings);
    checkAllReminders();

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", checkAllReminders);
      window.removeEventListener("cashflow:notification-settings-updated", refreshReminderSettings);
      window.removeEventListener("cashflow:notifications-updated", refreshNotifications);
      window.removeEventListener("cashflow:transaction-created", resolveReminderForTransaction);
      window.removeEventListener("storage", refreshReminderSettings);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const onAvatarUpdated = (event: Event) => {
      const avatar = (event as CustomEvent<string | null>).detail;
      setAvatarData(avatar ?? "");
    };
    const onProfileUpdated = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (typeof name === "string") setDisplayName(name);
    };
    const onRewardsUpdated = () => setAvatarFrame(getEquippedProfileFrame());
    window.addEventListener("cashflow:avatar-updated", onAvatarUpdated);
    window.addEventListener("cashflow:profile-updated", onProfileUpdated);
    window.addEventListener(REWARDS_UPDATED_EVENT, onRewardsUpdated);
    fetch(`${API_URL}/api/v1/users/me`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((response) => response.ok ? response.json() as Promise<{ email?: string; first_name?: string; last_name?: string; avatar_data?: string | null; equipped_profile_frame_id?: string | null }> : null)
      .then((profile) => {
        if (!active || !profile?.email) return;
        setAvatarData(profile.avatar_data ?? "");
        setAvatarFrame(getEquippedProfileFrame() ?? profile.equipped_profile_frame_id ?? null);
        const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim();
        const username = profile.email.split("@")[0].split(/[._-]+/).filter(Boolean);
        setDisplayName(fullName || username.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" "));
      })
      .catch(() => undefined);
    return () => {
      active = false;
      window.removeEventListener("cashflow:avatar-updated", onAvatarUpdated);
      window.removeEventListener("cashflow:profile-updated", onProfileUpdated);
      window.removeEventListener(REWARDS_UPDATED_EVENT, onRewardsUpdated);
    };
  }, []);

  function logout() {
    clearToken();
    toast.success("You have been logged out.");
    navigate("/login");
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    if (location.pathname !== "/transactions") {
      navigate(query ? `/transactions?search=${encodeURIComponent(query)}` : "/transactions");
      return;
    }
    if (query) setSearchParams({ search: query });
    else setSearchParams({});
  }

  function toggleMode() {
    const next: ColorMode = mode === "dark" ? "light" : "dark";
    setMode(next);
    applyMode(next);
    applyEquippedRewardTheme();
  }

  function toggleNotifications() {
    const nextEnabled = !notificationsEnabled;
    saveNotificationsEnabled(nextEnabled);
    setNotificationsEnabledState(nextEnabled);
  }

  async function respondToFriendRequestNotification(notification: AppNotification, accept: boolean) {
    const match = /^social:friend-request:(\d+)$/.exec(notification.id);
    if (!match) return;
    const requestId = Number(match[1]);
    setProcessingFriendRequestId(requestId);
    try {
      const response = await fetch(`${API_URL}/api/v1/social/requests/${requestId}${accept ? "/accept" : ""}`, {
        method: accept ? "POST" : "DELETE",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { detail?: unknown };
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not update this friend request.");
      }
      setNotifications(dismissNotification(notification.id));
      toast.success(accept ? "Friend request accepted." : "Friend request declined.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this friend request.");
    } finally {
      setProcessingFriendRequestId(null);
    }
  }

  async function respondToGroupInviteNotification(notification: AppNotification, accept: boolean) {
    const match = /^social:group-invite:(\d+)$/.exec(notification.id);
    if (!match) return;
    const inviteId = Number(match[1]);
    setProcessingGroupInviteId(inviteId);
    try {
      const response = await fetch(`${API_URL}/api/v1/social/group-invites/${inviteId}${accept ? "/accept" : ""}`, {
        method: accept ? "POST" : "DELETE",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { detail?: unknown };
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not update this group invitation.");
      }
      setNotifications(dismissNotification(notification.id));
      toast.success(accept ? "You joined the shared group." : "Group invitation declined.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this group invitation.");
    } finally {
      setProcessingGroupInviteId(null);
    }
  }

  const subtitle = location.pathname === "/dashboard"
    ? "Here is your financial overview."
    : location.pathname === "/transactions"
      ? "Review and manage your activity."
      : location.pathname === "/rewards"
        ? "A preview of habit rewards."
      : location.pathname === "/friends"
        ? "Connect with friends and plan together."
      : location.pathname === "/profile"
        ? "Your CashFlow account details."
        : "Personalize your CashFlow experience.";

  return (
    <main className="app-shell min-h-screen bg-background text-text lg:flex">
      <a href="#page-content" className="skip-link">Skip to content</a>
      <aside className="sidebar-shell relative z-20 flex shrink-0 flex-col justify-between border-b border-border/70 bg-surface/95 px-4 py-3 text-text backdrop-blur-xl lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-[230px] lg:border-b-0 lg:border-r lg:px-5 lg:py-7">
        <div>
          <div className="flex items-center justify-between gap-3">
            <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)} className="group flex min-w-0 items-center gap-3 rounded-xl px-2 py-2.5">
              <CashFlowMark className="brand-mark border border-accent/25 bg-accent/10 text-accent" size={36} />
              <span translate="no" className="text-[15px] font-semibold tracking-wide">CashFlow</span>
            </Link>
            <button
              type="button"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-background text-muted transition hover:border-accent/50 hover:text-accent lg:hidden"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-5">
                {mobileMenuOpen ? <path d="m6 6 12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
          <div id="mobile-navigation" className={`${mobileMenuOpen ? "block" : "hidden"} mt-2 border-t border-border/70 pt-2 lg:mt-5 lg:block lg:border-0 lg:pt-0`}>
            <p className="mb-1 px-3 pt-1 text-[10px] font-bold uppercase tracking-[0.2em] text-muted/75 lg:mb-2 lg:mt-9">Menu</p>
            <nav aria-label="Main navigation" className="mobile-sidebar-nav flex flex-col gap-1 lg:gap-2">
              <SidebarLink to="/dashboard" kind="dashboard" label="Dashboard" onNavigate={() => setMobileMenuOpen(false)} />
              <SidebarLink to="/transactions" kind="transactions" label="Transactions" onNavigate={() => setMobileMenuOpen(false)} />
              <SidebarLink to="/goals" kind="goals" label="Goals & Budgets" onNavigate={() => setMobileMenuOpen(false)} />
              <SidebarLink to="/rewards" kind="rewards" label="Progress & Rewards" onNavigate={() => setMobileMenuOpen(false)} />
              <SidebarLink to="/friends" kind="friends" label="Friends & Groups" onNavigate={() => setMobileMenuOpen(false)} />
            </nav>
            <p className="mb-1 mt-2 px-3 pt-1 text-[10px] font-bold uppercase tracking-[0.2em] text-muted/75 lg:mb-2 lg:mt-8">General</p>
            <nav aria-label="Account navigation" className="mobile-sidebar-nav flex flex-col gap-1 lg:gap-2">
              <SidebarLink to="/profile" kind="profile" label="Profile" onNavigate={() => setMobileMenuOpen(false)} />
              <SidebarLink to="/settings" kind="settings" label="Settings" onNavigate={() => setMobileMenuOpen(false)} />
            </nav>
            <button type="button" className="mt-2 flex w-full cursor-pointer items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left text-sm text-muted transition-colors hover:border-border/70 hover:bg-background hover:text-text lg:hidden" onClick={logout}>
              <NavIcon kind="logout" /> Log out
            </button>
          </div>
        </div>

        <div className="sidebar-promo mt-5 hidden rounded-2xl border p-4 lg:block">
          <span className="sidebar-promo-icon flex size-8 items-center justify-center rounded-lg"><NavIcon kind="spark" /></span>
          <p className="mt-5 text-sm font-semibold">Money, in focus</p>
          <p className="mt-1 text-xs leading-5 text-white/55">A clearer picture of your income and spending.</p>
        </div>
        <button type="button" className="mt-4 hidden cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-muted transition-colors hover:bg-background hover:text-text lg:flex" onClick={logout}>
          <NavIcon kind="logout" /> Log out
        </button>
      </aside>

      <section className="min-w-0 flex-1 px-3 py-3 sm:px-6 sm:py-4 lg:px-8 lg:py-6">
        <div className="mx-auto max-w-[1500px]">
          <header className={`relative mb-6 flex flex-col items-center gap-3 rounded-2xl border border-border/70 bg-surface/90 px-4 py-4 text-center shadow-sm backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-3 sm:text-left ${notificationsOpen ? "z-[130]" : "z-10"}`}>
            <div className="min-w-0 max-w-full sm:min-w-[170px]">
              <p className="flex min-w-0 max-w-full flex-wrap items-center justify-center gap-2 break-words text-base font-semibold tracking-tight text-text sm:justify-start sm:text-xl">Welcome back{displayName ? `, ${displayName}` : ""}<span className="welcome-spark" aria-hidden="true"><NavIcon kind="spark" /></span></p>
              <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
            </div>
            <div className="flex w-full items-center justify-center gap-2 sm:w-auto sm:flex-1 sm:justify-end sm:gap-3">
              <form onSubmit={submitSearch} className="relative hidden w-full max-w-[310px] sm:block">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"><NavIcon kind="search" /></span>
                <input name="transaction-search" autoComplete="off" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search transactions…" aria-label="Search transactions" className="w-full rounded-xl border border-border bg-background px-10 py-2.5 text-sm text-text transition-colors placeholder:text-muted/65 focus:border-accent focus:ring-2 focus:ring-accent/20" />
                {search && <button type="button" onClick={() => { setSearch(""); if (location.pathname === "/transactions") setSearchParams({}); }} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted hover:text-text">×</button>}
              </form>
              <div className={`relative ${notificationsOpen ? "z-[150]" : "z-10"}`}>
                <button type="button" onClick={() => setNotificationsOpen((open) => !open)} aria-label={`${notificationsEnabled ? "Notifications" : "Notifications paused"}${notifications.filter((item) => !item.readAt).length ? `, ${notifications.filter((item) => !item.readAt).length} unread` : ""}`} title={notificationsEnabled ? "Notifications" : "Notifications paused"} aria-expanded={notificationsOpen} aria-controls="notification-center" className={`relative flex size-10 cursor-pointer items-center justify-center rounded-xl border transition ${notificationsEnabled ? "border-border bg-background text-muted hover:border-accent/50 hover:text-text" : "border-border/80 bg-background/65 text-muted/60"}`}>
                  <NavIcon kind="bell" />
                  {!notificationsEnabled && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="pointer-events-none absolute inset-0 m-auto size-6"><path d="m5 5 14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>}
                  {notificationsEnabled && notifications.some((item) => !item.readAt) && <span className="notification-count" aria-hidden="true">{notifications.filter((item) => !item.readAt).length}</span>}
                </button>
                {notificationsOpen && <>
                  <button type="button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)} className="fixed inset-0 z-30 cursor-default" />
                  <section id="notification-center" role="dialog" aria-modal="false" aria-labelledby="notification-title" className={`notification-center absolute right-0 top-12 z-[160] w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl ${notificationsEnabled ? "" : "is-paused"}`}>
                    <div className="flex items-center justify-between gap-3 border-b border-border/70 p-4">
                      <div><div className="flex items-center gap-2"><h2 id="notification-title" className="text-sm font-bold text-text">Notifications</h2>{!notificationsEnabled && <span className="rounded-full border border-border bg-background/70 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-muted">Paused</span>}</div><p className="mt-0.5 text-xs text-muted">{notifications.length ? `${notifications.length} recent` : "Your activity alerts"}</p></div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button type="button" onClick={toggleNotifications} aria-label={notificationsEnabled ? "Pause notifications" : "Resume notifications"} aria-pressed={notificationsEnabled} className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${notificationsEnabled ? "border-border text-muted hover:border-danger/40 hover:bg-danger/10 hover:text-danger" : "border-accent/30 bg-accent/10 text-accent hover:bg-accent/15"}`}>{notificationsEnabled ? "Turn off" : "Turn on"}</button>
                        {notificationsEnabled && notifications.some((item) => !item.readAt) && <button type="button" onClick={() => setNotifications(markAllNotificationsRead())} className="cursor-pointer text-[11px] font-semibold text-accent transition hover:text-primary">Mark all read</button>}
                      </div>
                    </div>
                    {!notificationsEnabled && <p className="border-b border-border/60 bg-background/60 px-4 py-2 text-[11px] text-muted">Notifications are paused. Existing alerts are kept.</p>}
                    {notifications.length === 0 ? (
                      <div className="px-5 py-8 text-center"><span className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-accent/10 text-accent"><NavIcon kind="bell" /></span><p className="mt-3 text-sm font-semibold text-text">{notificationsEnabled ? "All caught up" : "Notifications are paused"}</p><p className="mt-1 text-xs leading-5 text-muted">{notificationsEnabled ? "Daily reminders can be enabled in Settings." : "Turn notifications back on whenever you want."}</p>{notificationsEnabled && <Link to="/settings" onClick={() => setNotificationsOpen(false)} className="mt-3 inline-flex text-xs font-semibold text-accent hover:text-primary">Set a reminder <span aria-hidden="true" className="ml-1">→</span></Link>}</div>
                    ) : (
                      <ul className="notification-list themed-scrollbar max-h-[min(22rem,60vh)] divide-y divide-border/60 overflow-y-auto">
                        {notifications.map((notification) => {
                          const requestMatch = notification.kind === "social" ? /^social:friend-request:(\d+)$/.exec(notification.id) : null;
                          const requestId = requestMatch ? Number(requestMatch[1]) : null;
                          const inviteMatch = notification.kind === "social" ? /^social:group-invite:(\d+)$/.exec(notification.id) : null;
                          const groupInviteId = inviteMatch ? Number(inviteMatch[1]) : null;
                          const processing = requestId !== null && processingFriendRequestId === requestId;
                          return <li key={notification.id} className={`notification-item flex gap-3 p-4 ${notification.readAt ? "is-read" : "is-unread"}`}>
                            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><NavIcon kind="spark" /></span>
                            <div className="min-w-0 flex-1">
                              <button type="button" onClick={() => setNotifications(markNotificationRead(notification.id))} className="block w-full cursor-pointer text-left" aria-label={`Mark ${notification.title} as read`}>
                                <span className="flex items-center gap-2 text-xs font-bold text-text">{notification.title}{!notification.readAt && <span className="size-1.5 rounded-full bg-accent" aria-label="Unread" />}</span>
                                <span className="mt-1 block text-xs leading-5 text-muted">{notification.message}</span>
                                <time className="mt-2 block text-[10px] text-muted/75" dateTime={notification.createdAt}>{new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(notification.createdAt))}</time>
                              </button>
                              {requestId !== null && <div className="mt-2 flex gap-2">
                                <button type="button" disabled={processing || processingFriendRequestId !== null} onClick={() => void respondToFriendRequestNotification(notification, true)} aria-label="Accept friend request" title="Accept request" className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-income/25 bg-income/10 text-income transition hover:border-income/50 hover:bg-income/20 disabled:cursor-not-allowed disabled:opacity-50"><NavIcon kind="check" /></button>
                                <button type="button" disabled={processing || processingFriendRequestId !== null} onClick={() => void respondToFriendRequestNotification(notification, false)} aria-label="Decline friend request" title="Decline request" className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-danger/25 bg-danger/10 text-danger transition hover:border-danger/50 hover:bg-danger/20 disabled:cursor-not-allowed disabled:opacity-50"><NavIcon kind="close" /></button>
                              </div>}
                              {groupInviteId !== null && <div className="mt-2 flex gap-2">
                                <button type="button" disabled={processingGroupInviteId !== null} onClick={() => void respondToGroupInviteNotification(notification, true)} aria-label="Accept group invitation" title="Join group" className="cursor-pointer rounded-lg border border-income/25 bg-income/10 px-2.5 py-1.5 text-[11px] font-semibold text-income transition hover:border-income/50 hover:bg-income/20 disabled:cursor-not-allowed disabled:opacity-50">Join</button>
                                <button type="button" disabled={processingGroupInviteId !== null} onClick={() => void respondToGroupInviteNotification(notification, false)} aria-label="Decline group invitation" title="Decline invitation" className="cursor-pointer rounded-lg border border-danger/25 bg-danger/10 px-2.5 py-1.5 text-[11px] font-semibold text-danger transition hover:border-danger/50 hover:bg-danger/20 disabled:cursor-not-allowed disabled:opacity-50">Decline</button>
                              </div>}
                            </div>
                            <button type="button" onClick={() => setNotifications(dismissNotification(notification.id))} aria-label={`Dismiss ${notification.title}`} className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition hover:bg-background hover:text-text">×</button>
                          </li>;
                        })}
                      </ul>
                    )}
                    {notifications.length > 0 && <div className="flex items-center justify-between border-t border-border/70 px-4 py-3"><Link to="/settings" onClick={() => setNotificationsOpen(false)} className="text-xs font-semibold text-accent hover:text-primary">Reminder settings</Link><button type="button" onClick={() => setNotifications(clearNotifications())} className="cursor-pointer text-xs text-muted transition hover:text-danger">Clear all</button></div>}
                  </section>
                </>}
              </div>
              <button type="button" onClick={toggleMode} aria-label={`Switch to ${mode === "dark" ? "light" : "dark"} mode`} title={`Switch to ${mode === "dark" ? "light" : "dark"} mode`} className="flex h-10 cursor-pointer items-center gap-1 rounded-xl border border-border bg-background p-1 text-muted transition hover:text-text">
                <span className={`flex size-7 items-center justify-center rounded-lg ${mode === "light" ? "bg-accent/15 text-accent" : ""}`}><NavIcon kind="sun" /></span>
                <span className={`flex size-7 items-center justify-center rounded-lg ${mode === "dark" ? "bg-accent/15 text-accent" : ""}`}><NavIcon kind="moon" /></span>
              </button>
              <Link to="/profile" aria-label="Open profile" title="Open profile" className="group relative inline-flex size-10 shrink-0 items-center justify-center rounded-full">
                <span className={`avatar-shell relative inline-flex size-10 items-center justify-center transition duration-200 group-hover:scale-[1.04] ${avatarFrame === LEGEND_FRAME_ID ? "legend-avatar-shell" : avatarFrame === ORBIT_FRAME_ID ? "orbit-avatar-shell" : ""}`}>
                  {avatarFrame === LEGEND_FRAME_ID && (
                    <>
                      <span className="legend-avatar-ring legend-avatar-ring-one" aria-hidden="true" />
                      <span className="legend-avatar-ring legend-avatar-ring-two" aria-hidden="true" />
                      {Array.from({ length: 8 }, (_, index) => <span key={index} className={`legend-avatar-spark legend-avatar-spark-${index + 1}`} aria-hidden="true" />)}
                    </>
                  )}
                  {avatarFrame === ORBIT_FRAME_ID && (
                    <>
                      <span className="orbit-avatar-ring orbit-avatar-ring-one" aria-hidden="true" />
                      <span className="orbit-avatar-ring orbit-avatar-ring-two" aria-hidden="true" />
                      {Array.from({ length: 4 }, (_, index) => <span key={index} className={`orbit-avatar-spark orbit-avatar-spark-${index + 1}`} aria-hidden="true" />)}
                    </>
                  )}
                  <span className={`avatar-core relative z-[1] flex size-full items-center justify-center overflow-hidden rounded-full border bg-gradient-to-br from-accent/30 to-primary/30 text-text ${avatarFrame === LEGEND_FRAME_ID ? "legend-avatar-core" : avatarFrame === ORBIT_FRAME_ID ? "orbit-avatar-core" : `${getProfileFrameAvatarClass(avatarFrame)} group-hover:ring-2 group-hover:ring-accent/40`}`}>
                    {avatarData ? <img src={avatarData} alt="" width={40} height={40} className="size-full object-cover" /> : <span className="flex size-full items-center justify-center bg-background/50"><NavIcon kind="profile" /></span>}
                    {avatarFrame === LEGEND_FRAME_ID && <span className="legend-avatar-shine" aria-hidden="true" />}
                    {avatarFrame === ORBIT_FRAME_ID && <span className="orbit-avatar-shine" aria-hidden="true" />}
                  </span>
                </span>
              </Link>
            </div>
          </header>
          <div id="page-content" tabIndex={-1} className="min-w-0">
            <div className="sm:hidden">
              <form onSubmit={submitSearch} className="relative mb-5">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"><NavIcon kind="search" /></span>
                <input name="transaction-search-mobile" autoComplete="off" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search transactions…" aria-label="Search transactions" className="w-full rounded-xl border border-border bg-surface px-10 py-2.5 text-sm text-text placeholder:text-muted/65 focus:border-accent" />
              </form>
            </div>
            {children}
          </div>
        </div>
      </section>
      {petEnabled && <CashFlowPet />}
    </main>
  );
}

function SidebarLink({ to, kind, label, onNavigate }: { to: string; kind: "dashboard" | "transactions" | "goals" | "rewards" | "friends" | "profile" | "settings"; label: string; onNavigate?: () => void }) {
  return <NavLink to={to} onClick={onNavigate} className={({ isActive }) => `sidebar-link group/sidebar relative flex w-full shrink-0 items-center gap-3 whitespace-nowrap rounded-xl border px-3 py-2.5 text-sm ${isActive ? "sidebar-link-active border-accent/20 bg-accent/10 font-semibold text-accent" : "border-transparent text-muted hover:border-border/70 hover:bg-background/65 hover:text-text"}`}><NavIcon kind={kind} /><span>{label}</span><span className="sidebar-link-indicator" aria-hidden="true" /></NavLink>;
}

function NavIcon({ kind }: { kind: "dashboard" | "transactions" | "goals" | "rewards" | "friends" | "profile" | "settings" | "logout" | "search" | "bell" | "sun" | "moon" | "spark" | "check" | "close" }) {
  const paths = {
    dashboard: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
    transactions: <><path d="M5 7h14M5 12h14M5 17h9"/><circle cx="3" cy="7" r=".5"/><circle cx="3" cy="12" r=".5"/><circle cx="3" cy="17" r=".5"/></>,
    goals: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/><path d="M17.5 4.8 19 3.5"/></>,
    rewards: <><path d="M12 3.5 14.4 8l5 .7-3.6 3.5.9 5-4.7-2.4-4.7 2.4.9-5-3.6-3.5 5-.7L12 3.5Z"/><path d="m9 18.3-1 2.2h8l-1-2.2"/></>,
    friends: <><circle cx="9" cy="8" r="3.5"/><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0M16 5.2a3.5 3.5 0 0 1 0 6.7m1.3 2.2a6.1 6.1 0 0 1 4 5.9"/></>,
    profile: <><circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.2 1.4-2.4 1.7.6a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.6 1.4 2.4-1.4 1.2a7 7 0 0 1-.1 1.8Z" transform="translate(-1 -1) scale(1.08)"/></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>,
    moon: <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>,
    spark: <><path d="m12 3 1.5 6 5.5 3-5.5 2.5L12 21l-2-6.5L4 12l6-3 2-6Z"/><path d="m19 3 .6 2.4L22 6l-2.4.6L19 9l-.6-2.4L16 6l2.4-.6L19 3Z"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-[18px] shrink-0">{paths[kind]}</svg>;
}
