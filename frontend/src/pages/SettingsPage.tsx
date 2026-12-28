import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";

import Coins from "../components/Coins";
import { TabIndicator } from "../components/Motion";
import PageLayout from "../components/PageLayout";
import ThemedSelect from "../components/ThemedSelect";
import { applyMode, applyTheme, COLOR_MODE_EVENT, getSavedMode, getSavedTheme, getShowRewardsTag, REWARDS_TAG_SETTING_EVENT, saveShowRewardsTag, type ColorMode, type ColorTheme } from "../lib/preferences";
import { getDailyReminderSettings, saveDailyReminderSettings, type DailyReminderSettings } from "../lib/notifications";
import { getRewardCosmetics, GOLD_BLACK_THEME_COST, GOLD_BLACK_THEME_ID, LEGEND_FRAME_ID, ORBIT_FRAME_ID, REWARDS_UPDATED_EVENT, setProfileFrameEnabled, setRewardThemeEnabled } from "../lib/rewards";

const themes: { id: ColorTheme | typeof GOLD_BLACK_THEME_ID; name: string; colors: string }[] = [
  { id: "flamingo", name: "Electric plum", colors: "Orange · violet" },
  { id: "violet", name: "Violet night", colors: "Lavender · blue" },
  { id: "blue", name: "Blue hour", colors: "Cyan · royal blue" },
  { id: "neon", name: "Neon pop", colors: "Pink · cyan" },
  { id: GOLD_BLACK_THEME_ID, name: "Cherry Noir", colors: "Cherry · gold" },
];

const modes: { value: ColorMode; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

const frames = [
  { value: ORBIT_FRAME_ID, label: "Orbit" },
  { value: LEGEND_FRAME_ID, label: "Legend Aura" },
];

const cardClass = "min-w-0 rounded-[22px] border border-border/70 bg-surface p-5 sm:px-6";
const headingClass = "page-title text-lg text-text";
const rowClass = "flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6";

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
  const [mode, setMode] = useState<ColorMode>(getSavedMode);
  const [reminder, setReminder] = useState<DailyReminderSettings>(getDailyReminderSettings);
  const [showRewardsTag, setShowRewardsTag] = useState(getShowRewardsTag);
  const [rewardCosmetics, setRewardCosmetics] = useState(getRewardCosmetics);
  const activeThemeId = rewardCosmetics.equippedThemeId === GOLD_BLACK_THEME_ID
    ? GOLD_BLACK_THEME_ID
    : selectedTheme;
  const unlockedFrames = frames.filter((frame) => rewardCosmetics.unlockedRewardIds.includes(frame.value));

  useEffect(() => {
    const refreshRewards = () => setRewardCosmetics(getRewardCosmetics());
    const refreshTagSetting = () => setShowRewardsTag(getShowRewardsTag());
    const refreshMode = () => setMode(getSavedMode());
    window.addEventListener(COLOR_MODE_EVENT, refreshMode);
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshRewards);
    window.addEventListener("storage", refreshRewards);
    window.addEventListener(REWARDS_TAG_SETTING_EVENT, refreshTagSetting);
    window.addEventListener("storage", refreshTagSetting);
    return () => {
      window.removeEventListener(COLOR_MODE_EVENT, refreshMode);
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

  function chooseFrame(frameId: string) {
    const target = frameId || rewardCosmetics.equippedProfileFrameId;
    if (target && setProfileFrameEnabled(target, Boolean(frameId))) setRewardCosmetics(getRewardCosmetics());
  }

  return (
    <PageLayout title="Settings">
      <div className="space-y-5">
        <section aria-labelledby="appearance-heading" className={cardClass}>
          <div className={rowClass}>
            <div className="min-w-0">
              <h2 id="appearance-heading" className={headingClass}>Appearance</h2>
              <p className="mt-0.5 text-xs leading-5 text-muted">Changes apply immediately.</p>
            </div>
            <SegmentedControl label="Color mode" options={modes} value={mode} onChange={applyMode} />
          </div>

          <div role="group" aria-label="Color theme" className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-5">
            {themes.map((theme) => {
              const active = activeThemeId === theme.id;
              if (theme.id === GOLD_BLACK_THEME_ID && !rewardCosmetics.unlockedRewardIds.includes(GOLD_BLACK_THEME_ID)) {
                return (
                  <div key={theme.id} className="min-w-0">
                    <ThemePreview themeId={theme.id} active={false} />
                    <p className="mt-2.5 text-sm font-semibold text-text">{theme.name}</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <Coins value={GOLD_BLACK_THEME_COST} className="text-xs font-semibold text-text" />
                      <Link to="/rewards#reward-gold-black" aria-label={`Get ${theme.name}`} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text transition hover:border-accent/40 hover:text-accent">Get</Link>
                    </div>
                  </div>
                );
              }
              return (
                <button key={theme.id} type="button" aria-pressed={active} onClick={() => chooseTheme(theme.id)} className="group min-w-0 cursor-pointer self-start rounded-xl text-left shadow-none! filter-none!">
                  <ThemePreview themeId={theme.id} active={active} />
                  <span className="mt-2.5 block text-sm font-semibold text-text">{theme.name}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-muted">{theme.colors}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="profile-heading" className={cardClass}>
          <h2 id="profile-heading" className={headingClass}>Profile</h2>
          <div className="mt-3 divide-y divide-border/70 border-t border-border/70">
            <SettingRow title="Title badge" description="Show your equipped title next to your name.">
              <Switch label="Title badge" checked={showRewardsTag} onChange={updateRewardsTag} />
            </SettingRow>
            {unlockedFrames.length > 0 && (
              <SettingRow title="Photo frame" description="Only the frames you have unlocked appear here.">
                <SegmentedControl label="Photo frame" options={[{ value: "", label: "None" }, ...unlockedFrames]} value={rewardCosmetics.equippedProfileFrameId ?? ""} onChange={chooseFrame} />
              </SettingRow>
            )}
          </div>
        </section>

        <section aria-labelledby="reminders-heading" className={cardClass}>
          <h2 id="reminders-heading" className={headingClass}>Reminders and tips</h2>
          <div className="mt-3 divide-y divide-border/70 border-t border-border/70">
            <SettingRow title="Daily reminder" description="A note on the bell if you have not logged anything by this time.">
              <div className="w-36">
                <ThemedSelect
                  id="daily-reminder-time"
                  value={reminder.time}
                  placeholder="Choose a time"
                  ariaLabel="Choose daily reminder time"
                  disabled={!reminder.enabled}
                  options={reminderTimeOptions(reminder.time)}
                  onChange={(time) => updateReminder({ ...reminder, time })}
                />
              </div>
              <Switch label="Daily reminder" checked={reminder.enabled} onChange={(enabled) => updateReminder({ ...reminder, enabled })} />
            </SettingRow>
            <SettingRow title="Flow tips" description="Small contextual tips while you use CashFlow.">
              <Switch label="Flow tips" checked={reminder.petEnabled} onChange={(petEnabled) => updateReminder({ ...reminder, petEnabled })} />
            </SettingRow>
          </div>
        </section>
      </div>
    </PageLayout>
  );
}

function SettingRow({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className={`${rowClass} py-4 last:pb-0`}>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        <p className="mt-0.5 text-xs leading-5 text-muted">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">{children}</div>
    </div>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={`h-7 w-12 shrink-0 cursor-pointer rounded-full border p-[3px] shadow-none! transition-colors ${checked ? "border-accent bg-accent text-white" : "border-border bg-background text-muted"}`}>
      <span className={`block size-5 rounded-full bg-current transition-transform ${checked ? "translate-x-5" : ""}`} />
    </button>
  );
}

function SegmentedControl<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="tab-group flex shrink-0 gap-1 rounded-xl border border-border bg-background p-1">
      <TabIndicator className="accent-mark rounded-lg bg-accent" />
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={`min-h-8 cursor-pointer rounded-lg px-3 text-xs font-semibold shadow-none! transition ${value === option.value ? "bg-accent text-white" : "text-muted hover:text-text"}`}>{option.label}</button>
      ))}
    </div>
  );
}

function ThemePreview({ themeId, active }: { themeId: ColorTheme | typeof GOLD_BLACK_THEME_ID; active: boolean }) {
  return (
    <span aria-hidden="true" className={`relative block rounded-xl border-2 p-0.5 transition ${active ? "border-accent" : "border-transparent group-hover:border-border"}`}>
      <span data-preview={themeId} className="flex h-28 overflow-hidden rounded-lg border border-(--preview-border) bg-(--preview-background)">
        <span className="flex w-1/5 shrink-0 flex-col gap-1.5 border-r border-(--preview-border) bg-(--preview-surface) p-1.5">
          <span className="h-1.5 rounded-full bg-(--preview-main)" />
          <span className="h-1 rounded-full bg-(--preview-border)" />
          <span className="h-1 rounded-full bg-(--preview-border)" />
          <span className="h-1 w-2/3 rounded-full bg-(--preview-border)" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-1.5">
          <span className="block space-y-1 rounded-md bg-(--preview-surface) p-1.5">
            <span className="block h-1.5 w-3/4 rounded-full bg-(--preview-main)" />
            <span className="block h-1.5 w-1/2 rounded-full bg-(--preview-second)" />
          </span>
          <span className="flex min-h-0 flex-1 items-end gap-1.5 rounded-md bg-(--preview-surface) p-1.5">
            <span className="h-1/2 flex-1 rounded-sm bg-(--preview-main)" />
            <span className="h-3/4 flex-1 rounded-sm bg-(--preview-second)" />
            <span className="h-3/5 flex-1 rounded-sm bg-(--preview-main)" />
            <span className="h-full flex-1 rounded-sm bg-(--preview-second)" />
          </span>
        </span>
      </span>
      {active && (
        <span className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full bg-accent text-white">
          <svg viewBox="0 0 20 20" fill="none" className="size-3"><path d="m4.5 10.5 3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      )}
    </span>
  );
}
