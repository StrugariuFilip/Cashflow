export type ColorTheme = "flamingo" | "violet" | "blue" | "neon";
export type ColorMode = "dark" | "light";

const THEME_KEY = "cashflow_color_theme";
const MODE_KEY = "cashflow_color_mode";
const SHOW_REWARDS_TAG_KEY = "cashflow_show_rewards_tag";
export const COLOR_MODE_EVENT = "cashflow:color-mode-changed";
export const REWARDS_TAG_SETTING_EVENT = "cashflow:rewards-tag-setting-changed";

export function getSavedTheme(): ColorTheme {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === "violet" || saved === "blue" || saved === "neon" ? saved : "flamingo";
}

export function applyTheme(theme: ColorTheme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}

export function getSavedMode(): ColorMode {
  return localStorage.getItem(MODE_KEY) === "light" ? "light" : "dark";
}

export function applyMode(mode: ColorMode) {
  document.documentElement.dataset.mode = mode;
  localStorage.setItem(MODE_KEY, mode);
  window.dispatchEvent(new Event(COLOR_MODE_EVENT));
}

export function getShowRewardsTag() {
  return localStorage.getItem(SHOW_REWARDS_TAG_KEY) !== "false";
}

export function saveShowRewardsTag(enabled: boolean) {
  localStorage.setItem(SHOW_REWARDS_TAG_KEY, String(enabled));
  window.dispatchEvent(new Event(REWARDS_TAG_SETTING_EVENT));
}
