import { useEffect, useState } from "react";
import { Link } from "react-router";

import PageLayout from "../components/PageLayout";
import ThemedSelect from "../components/ThemedSelect";
import { applyTheme, getSavedTheme, getShowRewardsTag, REWARDS_TAG_SETTING_EVENT, saveShowRewardsTag, type ColorTheme } from "../lib/preferences";
import { getDailyReminderSettings, saveDailyReminderSettings, type DailyReminderSettings } from "../lib/notifications";
import { getRewardCosmetics, GOLD_BLACK_THEME_ID, ORBIT_FRAME_ID, REWARDS_UPDATED_EVENT, setOrbitFrameEnabled, setRewardThemeEnabled } from "../lib/rewards";

const themes: {
  id: ColorTheme | typeof GOLD_BLACK_THEME_ID;
  name: string;
  description: string;
  colors: [string, string, string, string];
}[] = [
  {
    id: "flamingo",
    name: "Electric plum",
    description: "Orange · violet · blue",
    colors: ["#ff8a2b", "#7827ff", "#5b8dff", "#ff8a2b"],
  },
  {
    id: "violet",
    name: "Violet night",
    description: "Lavender · blue · rose",
    colors: ["#b78afa", "#5b8dff", "#ff6b8a", "#b78afa"],
  },
  {
    id: "blue",
    name: "Blue hour",
    description: "Cyan · royal blue · mint",
    colors: ["#22d3ee", "#3155e7", "#45d6a0", "#22d3ee"],
  },
  {
    id: "neon",
    name: "Neon pop",
    description: "Hot pink · cyan · acid lime",
    colors: ["#ff3d8d", "#00d7e9", "#b3f000", "#ff3d8d"],
  },
  {
    id: GOLD_BLACK_THEME_ID,
    name: "Cherry Noir",
    description: "Dark cherry · rosewood · terracotta",
    colors: ["#b12f4d", "#874656", "#b76543", "#c17e77"],
  },
];

const earnedThemeSettings = [
  { id: "copper-ledger", name: "Copper Ledger", description: "Use the warm copper accent across CashFlow." },
];

function reminderTimeOptions(currentValue: string) {
  const values = Array.from({ length: 96 }, (_, index) => {
    const minutes = index * 15;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  });
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(currentValue) && !values.includes(currentValue)) values.push(currentValue);
  return values.sort().map((value) => {
    const [hours, minutes] = value.split(":").map(Number);
    const label = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(2000, 0, 1, hours, minutes));
    return { value, label };
  });
}

export default function SettingsPage() {
  const [selectedTheme, setSelectedTheme] = useState<ColorTheme>(getSavedTheme);
  const [reminder, setReminder] = useState<DailyReminderSettings>(getDailyReminderSettings);
  const [showRewardsTag, setShowRewardsTag] = useState(getShowRewardsTag);
  const [rewardCosmetics, setRewardCosmetics] = useState(getRewardCosmetics);
  const activeThemeId = rewardCosmetics.equippedThemeId === GOLD_BLACK_THEME_ID
    ? GOLD_BLACK_THEME_ID
    : selectedTheme;
  const activeTheme = themes.find((theme) => theme.id === activeThemeId) ?? themes[0];

  useEffect(() => {
    const refreshRewards = () => setRewardCosmetics(getRewardCosmetics());
    const refreshTagSetting = () => setShowRewardsTag(getShowRewardsTag());
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshRewards);
    window.addEventListener("storage", refreshRewards);
    window.addEventListener(REWARDS_TAG_SETTING_EVENT, refreshTagSetting);
    window.addEventListener("storage", refreshTagSetting);
    return () => {
      window.removeEventListener(REWARDS_UPDATED_EVENT, refreshRewards);
      window.removeEventListener("storage", refreshRewards);
      window.removeEventListener(REWARDS_TAG_SETTING_EVENT, refreshTagSetting);
      window.removeEventListener("storage", refreshTagSetting);
    };
  }, []);

  function chooseTheme(theme: ColorTheme | typeof GOLD_BLACK_THEME_ID) {
    if (theme === GOLD_BLACK_THEME_ID) {
      if (!rewardCosmetics.unlockedRewardIds.includes(GOLD_BLACK_THEME_ID)) return;
      if (setRewardThemeEnabled(GOLD_BLACK_THEME_ID, true)) setRewardCosmetics(getRewardCosmetics());
      return;
    }

    if (rewardCosmetics.equippedThemeId) {
      setRewardThemeEnabled(rewardCosmetics.equippedThemeId, false);
      setRewardCosmetics(getRewardCosmetics());
    }
    setSelectedTheme(theme);
    applyTheme(theme);
  }

  function updateReminder(next: DailyReminderSettings) {
    setReminder(next);
    saveDailyReminderSettings(next);
  }

  function updateRewardsTag(enabled: boolean) {
    setShowRewardsTag(enabled);
    saveShowRewardsTag(enabled);
  }

  function updateRewardTheme(themeId: string, enabled: boolean) {
    if (setRewardThemeEnabled(themeId, enabled)) setRewardCosmetics(getRewardCosmetics());
  }

  function updateOrbitFrame(enabled: boolean) {
    if (setOrbitFrameEnabled(enabled)) setRewardCosmetics(getRewardCosmetics());
  }

  return (
    <PageLayout>
      <header className="mb-7">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-accent">Preferences</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-text">Settings</h1>
        <p className="mt-1.5 text-sm text-muted">Make CashFlow feel like yours.</p>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(340px,0.9fr)]">
        <section className="relative min-h-[390px] min-w-0 overflow-hidden rounded-[28px] border border-border/80 bg-surface p-4 sm:p-8">
          <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full opacity-15 blur-3xl" style={{ backgroundColor: activeTheme.colors[1] }} />
          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Accent preview</p>
            <h2 className="mt-2 text-2xl font-bold text-text">{activeTheme.name}</h2>
            <p className="mt-1 text-sm text-muted">{activeTheme.description}</p>

            <div className="mt-8 rounded-2xl border border-border/80 bg-background/70 p-4 sm:p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-muted">Your finances</p>
                  <p className="mt-1 text-lg font-semibold text-text">A clearer view</p>
                </div>
                <span className="flex size-10 items-center justify-center rounded-xl text-lg text-white" style={{ backgroundColor: activeTheme.colors[1] }} aria-hidden="true">✦</span>
              </div>
              <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
                {[
                  { label: "Income", color: activeTheme.colors[0], height: "h-10" },
                  { label: "Spending", color: activeTheme.colors[1], height: "h-16" },
                  { label: "Balance", color: activeTheme.colors[2], height: "h-12" },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-border/70 bg-surface p-3">
                    <span className="block h-1.5 w-8 rounded-full" style={{ backgroundColor: item.color }} />
                    <div className="mt-4 flex h-16 items-end">
                      <span className={`block w-full rounded-t-md ${item.height}`} style={{ backgroundColor: item.color, opacity: 0.88 }} />
                    </div>
                    <p className="mt-2 text-[11px] text-muted">{item.label}</p>
                  </div>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="rounded-lg px-3 py-2 text-xs font-semibold text-white" style={{ backgroundColor: activeTheme.colors[0] }}>Primary action</span>
                <span className="rounded-lg border px-3 py-2 text-xs font-semibold" style={{ borderColor: activeTheme.colors[1], color: activeTheme.colors[1] }}>Accent detail</span>
              </div>
            </div>
            <p className="mt-4 text-xs text-muted">This preview updates when you select a palette.</p>
          </div>
        </section>

        <section className="min-w-0 rounded-[28px] border border-border/80 bg-surface p-4 sm:p-6">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-text">Choose a palette</h2>
              <p className="mt-1 text-xs leading-5 text-muted">Changes apply immediately across CashFlow.</p>
            </div>
            <span className="shrink-0 rounded-full bg-accent/10 px-2.5 py-1 text-[10px] font-semibold text-accent">{activeTheme.name}</span>
          </div>

          <div className="space-y-2">
            {themes.map((theme) => {
              const isRewardTheme = theme.id === GOLD_BLACK_THEME_ID;
              const unlocked = !isRewardTheme || rewardCosmetics.unlockedRewardIds.includes(GOLD_BLACK_THEME_ID);
              const active = activeThemeId === theme.id;
              return (
                <div key={theme.id} className={`palette-option ${!unlocked ? "palette-option-locked" : active ? "palette-option-active" : ""}`}>
                  {unlocked ? (
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => chooseTheme(theme.id)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left transition"
                    >
                      <span className="flex shrink-0 gap-1.5 rounded-full border border-border/70 bg-background/70 p-1.5">
                        {theme.colors.slice(0, 3).map((color) => <span key={color} className="size-4 rounded-full" style={{ backgroundColor: color }} />)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-text">{theme.name}</span>
                        <span className="mt-0.5 block text-xs text-muted">{theme.description}</span>
                      </span>
                      {isRewardTheme && <span className="palette-special-badge shrink-0 rounded-xl px-2.5 py-2 text-[10px] font-bold uppercase tracking-[0.14em]">Special</span>}
                      <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${active ? "border-accent bg-accent text-white" : "border-border text-transparent"}`} aria-hidden="true">✓</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-3 sm:flex-nowrap">
                      <span className="flex shrink-0 gap-1.5 rounded-full border border-border/70 bg-background/70 p-1.5">
                        {theme.colors.slice(0, 3).map((color) => <span key={color} className="size-4 rounded-full" style={{ backgroundColor: color }} />)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm font-semibold text-text"><span className="palette-locked-icon inline-flex"><svg viewBox="0 0 20 20" fill="none" className="size-3.5" aria-hidden="true"><rect x="4" y="8.5" width="12" height="9" rx="2" stroke="currentColor" strokeWidth="1.6"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg></span>{theme.name}<span className="palette-locked-label rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider">Locked</span></span>
                        <span className="mt-0.5 block text-xs text-muted">{theme.description}</span>
                      </span>
                      <span className="palette-special-badge shrink-0 rounded-xl px-2.5 py-2 text-[10px] font-bold uppercase tracking-[0.14em]">Special</span>
                      <Link to="/rewards?tab=overview" className="palette-rewards-link inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition">Get in rewards <span aria-hidden="true">→</span></Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <p className="mt-4 border-t border-border/70 pt-4 text-xs text-muted">Switch light or dark mode from the top bar.</p>
        </section>
      </div>

      <section className={`mt-5 grid gap-4 ${earnedThemeSettings.some((theme) => rewardCosmetics.unlockedRewardIds.includes(theme.id)) || rewardCosmetics.unlockedRewardIds.includes(ORBIT_FRAME_ID) ? "md:grid-cols-2" : "md:grid-cols-1"}`}>
        <div className={`flex min-w-0 items-center justify-between gap-5 rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-6 ${earnedThemeSettings.some((theme) => rewardCosmetics.unlockedRewardIds.includes(theme.id)) || rewardCosmetics.unlockedRewardIds.includes(ORBIT_FRAME_ID) ? "" : "md:max-w-2xl"}`}>
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="size-5"><path d="M12 3.5 14.7 9l6 .8-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6-4.3-4.2 6-.8 2.7-5.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent">Profile rewards</p>
              <h2 className="mt-1 text-base font-bold text-text">Show your title badge</h2>
              <p className="mt-1 text-sm leading-5 text-muted">Display your equipped reward title beside your name on your profile.</p>
            </div>
          </div>
          <button type="button" role="switch" aria-checked={showRewardsTag} aria-label="Show reward title on profile" onClick={() => updateRewardsTag(!showRewardsTag)} className={`reminder-switch relative h-8 w-[3.5rem] shrink-0 cursor-pointer rounded-full border p-1 transition-colors ${showRewardsTag ? "border-accent bg-accent" : "border-border bg-background"}`}>
            <span className={`block size-5 rounded-full bg-white shadow transition-transform ${showRewardsTag ? "translate-x-6" : "translate-x-0"}`} />
          </button>
        </div>

        {earnedThemeSettings.filter((theme) => rewardCosmetics.unlockedRewardIds.includes(theme.id)).map((theme) => {
          const active = rewardCosmetics.equippedThemeId === theme.id;
          return <div key={theme.id} className="flex min-w-0 items-center justify-between gap-5 rounded-[24px] border border-primary/25 bg-surface p-5 shadow-sm sm:p-6">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" className="size-5"><path d="M12 3.5a8.5 8.5 0 1 0 0 17h1.1a2.1 2.1 0 0 0 1.5-3.6 1.4 1.4 0 0 1 1-2.4h1.1a3.8 3.8 0 0 0 3.8-3.8c0-4.5-4.3-7.2-8.5-7.2Z" stroke="currentColor" strokeWidth="1.6" /><circle cx="7.8" cy="10" r=".8" fill="currentColor"/><circle cx="11" cy="7.7" r=".8" fill="currentColor"/><circle cx="15" cy="9" r=".8" fill="currentColor"/></svg>
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Earned theme</p>
                <h2 className="mt-1 text-base font-bold text-text">{theme.name}</h2>
                <p className="mt-1 text-sm leading-5 text-muted">{theme.description} Turn it off to return to your selected palette.</p>
              </div>
            </div>
            <button type="button" role="switch" aria-checked={active} aria-label={`Use the ${theme.name} earned theme`} onClick={() => updateRewardTheme(theme.id, !active)} className={`reminder-switch relative h-8 w-[3.5rem] shrink-0 cursor-pointer rounded-full border p-1 transition-colors ${active ? "border-primary bg-primary" : "border-border bg-background"}`}>
              <span className={`block size-5 rounded-full bg-white shadow transition-transform ${active ? "translate-x-6" : "translate-x-0"}`} />
            </button>
          </div>
        })}

        {rewardCosmetics.unlockedRewardIds.includes(ORBIT_FRAME_ID) && (
          <div className="flex min-w-0 items-center justify-between gap-5 rounded-[24px] border border-chart-3/25 bg-surface p-5 shadow-sm sm:p-6">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-chart-3/10 text-chart-3" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" className="size-5"><circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6"/><circle cx="12" cy="12" r="5.4" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2.5 2"/><circle cx="12" cy="3.5" r="1.2" fill="currentColor"/></svg>
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-chart-3">Profile frame</p>
                <h2 className="mt-1 text-base font-bold text-text">Orbit Frame</h2>
                <p className="mt-1 text-sm leading-5 text-muted">Add a glowing orbit treatment around your profile photo. You can turn it off anytime.</p>
              </div>
            </div>
            <button type="button" role="switch" aria-checked={rewardCosmetics.equippedProfileFrameId === ORBIT_FRAME_ID} aria-label="Show the Orbit Frame on your profile photo" onClick={() => updateOrbitFrame(rewardCosmetics.equippedProfileFrameId !== ORBIT_FRAME_ID)} className={`reminder-switch relative h-8 w-[3.5rem] shrink-0 cursor-pointer rounded-full border p-1 transition-colors ${rewardCosmetics.equippedProfileFrameId === ORBIT_FRAME_ID ? "border-chart-3 bg-chart-3" : "border-border bg-background"}`}>
              <span className={`block size-5 rounded-full bg-white shadow transition-transform ${rewardCosmetics.equippedProfileFrameId === ORBIT_FRAME_ID ? "translate-x-6" : "translate-x-0"}`} />
            </button>
          </div>
        )}
      </section>

      <section className="notification-settings-card mt-5 rounded-[26px] border border-border/80 bg-surface p-5 shadow-lg shadow-black/10 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="size-5"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent">Daily check-in</p>
              <h2 className="mt-1 text-lg font-bold text-text">A gentle reminder to log today</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">If you have not added a transaction by your chosen time, CashFlow will add a reminder to the bell while the app is open.</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={reminder.enabled}
            aria-label="Enable daily transaction reminder"
            onClick={() => updateReminder({ ...reminder, enabled: !reminder.enabled })}
            className={`reminder-switch relative h-8 w-[3.5rem] shrink-0 cursor-pointer rounded-full border p-1 transition-colors ${reminder.enabled ? "border-accent bg-accent" : "border-border bg-background"}`}
          >
            <span className={`block size-5 rounded-full bg-white shadow transition-transform ${reminder.enabled ? "translate-x-6" : "translate-x-0"}`} />
          </button>
        </div>

        <div className="mt-5 grid gap-2 border-t border-border/70 pt-5 sm:grid-cols-[auto_minmax(10rem,13rem)_1fr] sm:items-center sm:gap-4">
          <label htmlFor="daily-reminder-time" className="text-sm font-semibold text-text">Remind me at</label>
          <ThemedSelect
            id="daily-reminder-time"
            value={reminder.time}
            placeholder="Choose a time"
            ariaLabel="Choose daily reminder time"
            disabled={!reminder.enabled}
            options={reminderTimeOptions(reminder.time)}
            onChange={(time) => updateReminder({ ...reminder, time })}
          />
          <span className="text-xs leading-5 text-muted">Default: 6:00 PM · No reminder is sent if you already logged a transaction that day.</span>
        </div>
      </section>

      <section className="mt-4 rounded-[26px] border border-border/80 bg-surface p-5 shadow-lg shadow-black/10 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="size-5"><path d="M12 3.5c-4.4 0-7.5 3.2-7.5 7.3 0 2.1.8 3.7 2.1 4.8V20l3.1-1.5c.7.2 1.5.3 2.3.3 4.4 0 7.5-3.2 7.5-7.3S16.4 3.5 12 3.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M9 11.5h.01M12 11.5h.01M15 11.5h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/></svg>
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">CashFlow companion</p>
              <h2 className="mt-1 text-lg font-bold text-text">Flow</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">Show Flow on your pages for small, contextual tips while you use CashFlow.</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={reminder.petEnabled}
            aria-label="Show Flow companion"
            onClick={() => updateReminder({ ...reminder, petEnabled: !reminder.petEnabled })}
            className={`reminder-switch relative h-8 w-[3.5rem] shrink-0 cursor-pointer rounded-full border p-1 transition-colors ${reminder.petEnabled ? "border-primary bg-primary" : "border-border bg-background"}`}
          >
            <span className={`block size-5 rounded-full bg-white shadow transition-transform ${reminder.petEnabled ? "translate-x-6" : "translate-x-0"}`} />
          </button>
        </div>
      </section>
    </PageLayout>
  );
}
