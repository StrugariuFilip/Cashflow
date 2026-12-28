import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import TitleBadge from "../components/TitleBadge";
import { API_URL } from "../lib/api";
import { clearToken, getToken } from "../lib/auth";
import { getEquippedProfileFrame, getRewardCosmetics, LEGEND_FRAME_ID, REWARDS_UPDATED_EVENT } from "../lib/rewards";
import { getShowRewardsTag, REWARDS_TAG_SETTING_EVENT } from "../lib/preferences";

type UserProfile = {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  avatar_data: string | null;
};

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const rowClass = "flex min-h-14 items-center justify-between gap-4 border-t border-border/70 py-1.5 text-[15px]";
const valueClass = "min-w-0 text-right font-semibold text-text [overflow-wrap:anywhere]";
const inputClass = "w-full min-w-0 max-w-xs rounded-xl border border-border bg-background px-3.5 py-2.5 text-right font-semibold text-text outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15";

export default function ProfilePage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [firstNameDraft, setFirstNameDraft] = useState("");
  const [lastNameDraft, setLastNameDraft] = useState("");
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [titleId, setTitleId] = useState(() => getRewardCosmetics().equippedTitleId);
  const [profileFrame, setProfileFrame] = useState<string | null>(getEquippedProfileFrame);
  const [showRewardsTag, setShowRewardsTag] = useState(getShowRewardsTag);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const refreshTitle = () => setTitleId(getRewardCosmetics().equippedTitleId);
    const refreshFrame = () => setProfileFrame(getEquippedProfileFrame());
    const refreshTagPreference = () => setShowRewardsTag(getShowRewardsTag());
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshTitle);
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshFrame);
    window.addEventListener("storage", refreshTitle);
    window.addEventListener("storage", refreshFrame);
    window.addEventListener(REWARDS_TAG_SETTING_EVENT, refreshTagPreference);
    window.addEventListener("storage", refreshTagPreference);
    return () => {
      window.removeEventListener(REWARDS_UPDATED_EVENT, refreshTitle);
      window.removeEventListener(REWARDS_UPDATED_EVENT, refreshFrame);
      window.removeEventListener("storage", refreshTitle);
      window.removeEventListener("storage", refreshFrame);
      window.removeEventListener(REWARDS_TAG_SETTING_EVENT, refreshTagPreference);
      window.removeEventListener("storage", refreshTagPreference);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    fetch(`${API_URL}/api/v1/users/me`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(typeof data.detail === "string" ? data.detail : "Could not load your profile.");
        }
        return data as UserProfile;
      })
      .then((data) => {
        if (!active) return;
        setProfile(data);
        setFirstNameDraft(data.first_name);
        setLastNameDraft(data.last_name);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load your profile.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const fullName = profile ? `${profile.first_name} ${profile.last_name}`.trim() : "";
  const initials = profile
    ? `${profile.first_name.slice(0, 1)}${profile.last_name.slice(0, 1)}`.toUpperCase() || "C"
    : "C";
  const visiblePhoto = previewUrl || profile?.avatar_data || "";
  const hasOrbitFrame = profileFrame === "orbit-frame";
  const hasLegendFrame = profileFrame === LEGEND_FRAME_ID;

  function logout() {
    clearToken();
    toast.success("You have been logged out.");
    navigate("/login", { replace: true });
  }

  function choosePhoto(file?: File) {
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      toast.error("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("The profile photo must be 2 MB or smaller.");
      return;
    }

    setSelectedPhoto(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function savePhoto() {
    if (!selectedPhoto) return;
    setSavingPhoto(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedPhoto);
      const response = await fetch(`${API_URL}/api/v1/users/me/avatar`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${getToken()}` },
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not save your profile photo.");
      }
      setProfile(data as UserProfile);
      window.dispatchEvent(new CustomEvent("cashflow:avatar-updated", { detail: (data as UserProfile).avatar_data }));
      setSelectedPhoto(null);
      setPreviewUrl("");
      toast.success("Profile photo updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save your profile photo.");
    } finally {
      setSavingPhoto(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function cancelPhotoSelection() {
    setSelectedPhoto(null);
    setPreviewUrl("");
    if (fileInput.current) fileInput.current.value = "";
  }

  function startEditingDetails() {
    setFirstNameDraft(profile?.first_name ?? "");
    setLastNameDraft(profile?.last_name ?? "");
    setEditingDetails(true);
  }

  async function saveProfileDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!firstNameDraft.trim() || !lastNameDraft.trim()) {
      toast.error("Enter both your first and last name.");
      return;
    }
    setSavingDetails(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/users/me`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${getToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          first_name: firstNameDraft.trim(),
          last_name: lastNameDraft.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not save your profile details.");
      }
      const updatedProfile = data as UserProfile;
      setProfile(updatedProfile);
      setFirstNameDraft(updatedProfile.first_name);
      setLastNameDraft(updatedProfile.last_name);
      setEditingDetails(false);
      window.dispatchEvent(new CustomEvent("cashflow:profile-updated", {
        detail: `${updatedProfile.first_name} ${updatedProfile.last_name}`.trim(),
      }));
      toast.success("Profile details updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save your profile details.");
    } finally {
      setSavingDetails(false);
    }
  }

  async function removePhoto() {
    setRemovingPhoto(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/users/me/avatar`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not remove your profile photo.");
      }
      setProfile((current) => current ? { ...current, avatar_data: null } : current);
      window.dispatchEvent(new CustomEvent("cashflow:avatar-updated", { detail: null }));
      cancelPhotoSelection();
      toast.success("Profile photo removed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove your profile photo.");
    } finally {
      setRemovingPhoto(false);
    }
  }

  return (
    <PageLayout title="Profile">
      {loading && <PageState kind="loading" title="Loading your profile" message="Fetching your account details…" />}
      {!loading && loadError && (
        <PageState
          kind="error"
          title="Your profile could not be loaded"
          message={loadError}
          actionLabel="Try again"
          onAction={() => setReloadKey((current) => current + 1)}
        />
      )}
      {!loading && !loadError && !profile && <PageState kind="empty" title="No profile information available" message="Your account details could not be found." />}
      {!loading && !loadError && profile && <div className="space-y-5">
        <section className="profile-identity-card rounded-[22px] border border-border/70 bg-surface px-4 py-6 sm:px-6">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center sm:gap-6">
              <div className={`relative size-35 shrink-0 rounded-full p-1 ${hasLegendFrame ? "profile-legend-frame-active" : hasOrbitFrame ? "profile-orbit-frame-active" : ""}`}>
                {hasOrbitFrame && (
                  <>
                    <span className="profile-orbit-frame-track pointer-events-none absolute -inset-1 rounded-full" aria-hidden="true" />
                    <span className="profile-orbit-particle profile-orbit-particle-one pointer-events-none absolute" aria-hidden="true" />
                    <span className="profile-orbit-particle profile-orbit-particle-two pointer-events-none absolute" aria-hidden="true" />
                    <span className="profile-orbit-particle profile-orbit-particle-three pointer-events-none absolute" aria-hidden="true" />
                  </>
                )}
                {hasLegendFrame && (
                  <>
                    <span className="legend-frame-ring pointer-events-none absolute -inset-1.5 rounded-full" aria-hidden="true" />
                    <span className="legend-frame-ring legend-frame-ring-two pointer-events-none absolute -inset-2.5 rounded-full" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-one pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-two pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-three pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-four pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-five pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-six pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-seven pointer-events-none absolute" aria-hidden="true" />
                    <span className="legend-frame-spark legend-frame-spark-eight pointer-events-none absolute" aria-hidden="true" />
                  </>
                )}
                <div className={`profile-avatar relative size-full overflow-hidden rounded-full border-2 bg-background text-3xl font-bold text-accent transition-all duration-300 ${hasOrbitFrame || hasLegendFrame ? "border-background" : "border-border"}`}>
                  {visiblePhoto ? (
                    <img src={visiblePhoto} alt={`${fullName || "Your"} profile`} width={140} height={140} className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center">{initials}</span>
                  )}
                  {hasOrbitFrame && <span className="profile-orbit-photo-shine pointer-events-none absolute inset-y-[-40%] left-[-48%] z-[2] w-[42%]" aria-hidden="true" />}
                  {hasLegendFrame && <span className="profile-legend-photo-shine pointer-events-none absolute inset-y-[-40%] left-[-48%] z-[2] w-[42%]" aria-hidden="true" />}
                </div>
                {hasOrbitFrame && <span className="pointer-events-none absolute inset-0 rounded-full border border-chart-3/75 shadow-[0_0_20px_color-mix(in_srgb,var(--color-chart-3)_45%,transparent)]" aria-hidden="true" />}
                {hasLegendFrame && <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#ffd27a]/80 shadow-[0_0_24px_rgba(245,197,107,0.55),inset_0_0_12px_rgba(183,138,250,0.45)]" aria-hidden="true" />}
              </div>
              <div className="min-w-0">
                <h2 className="page-title text-3xl leading-tight tracking-tight text-text [overflow-wrap:anywhere] sm:text-4xl">{fullName || "Your account"}</h2>
                <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{profile.email}</p>
                {showRewardsTag && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <TitleBadge titleId={titleId} />
                  <Link to="/rewards" className="rounded py-1 text-xs font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">View rewards <span aria-hidden="true">›</span></Link>
                </div>}
              </div>
            </div>

            <div className="shrink-0 md:flex md:flex-col md:items-end">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Choose a profile photo"
                onChange={(event) => choosePhoto(event.target.files?.[0])}
              />
              <div className="flex flex-wrap items-center gap-1">
                <button type="button" onClick={() => fileInput.current?.click()} disabled={savingPhoto || removingPhoto} className="cursor-pointer rounded-xl border border-border px-3.5 py-2.5 text-sm font-semibold text-text transition hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50">
                  {profile.avatar_data ? "Change photo" : "Add a photo"}
                </button>
                {profile.avatar_data && !selectedPhoto && (
                  <button type="button" onClick={removePhoto} disabled={savingPhoto || removingPhoto} className="cursor-pointer rounded-xl px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:text-danger md:-mr-3.5 disabled:cursor-not-allowed disabled:opacity-50">
                    {removingPhoto ? "Removing…" : "Remove"}
                  </button>
                )}
              </div>
              <p className="mt-2 text-xs text-muted">JPG, PNG, or WebP · up to 2 MB</p>
            </div>
          </div>

          {selectedPhoto && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-text">{selectedPhoto.name}</p>
                <p className="mt-1 text-xs text-muted">Preview ready · {(selectedPhoto.size / 1024).toFixed(0)} KB</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={cancelPhotoSelection} disabled={savingPhoto} className="cursor-pointer rounded-xl px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-50">Cancel</button>
                <button type="button" onClick={savePhoto} disabled={savingPhoto} className="cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-85 disabled:cursor-wait disabled:opacity-60">
                  {savingPhoto ? "Saving…" : "Save photo"}
                </button>
              </div>
            </div>
          )}
          <p className="mt-6 border-t border-border/70 pt-4 text-xs leading-5 text-muted">Your financial details stay private. The leaderboard shows only your name and XP.</p>
        </section>

        <div className="grid gap-5 lg:grid-cols-[2fr_minmax(300px,1fr)]">
          <section className="min-w-0 rounded-[22px] border border-border/70 bg-surface px-4 py-2 sm:px-6">
            <div className="flex min-h-14 items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-text">Personal details</h2>
              {!editingDetails && <button type="button" onClick={startEditingDetails} className="cursor-pointer rounded-xl border border-border px-3.5 py-2 text-sm font-semibold text-text transition hover:border-accent/40 hover:text-accent">Edit</button>}
            </div>
            <form onSubmit={saveProfileDetails}>
              <label className={rowClass}>
                <span className="shrink-0 text-muted">First name</span>
                {editingDetails
                  ? <input autoFocus required maxLength={50} name="first_name" autoComplete="given-name" value={firstNameDraft} onChange={(event) => setFirstNameDraft(event.target.value)} className={inputClass} />
                  : <span className={valueClass}>{profile.first_name || "Not set"}</span>}
              </label>
              <label className={rowClass}>
                <span className="shrink-0 text-muted">Last name</span>
                {editingDetails
                  ? <input required maxLength={50} name="last_name" autoComplete="family-name" value={lastNameDraft} onChange={(event) => setLastNameDraft(event.target.value)} className={inputClass} />
                  : <span className={valueClass}>{profile.last_name || "Not set"}</span>}
              </label>
              <div className={rowClass}>
                <span className="shrink-0 text-muted">Email</span>
                <span className={valueClass}>{profile.email}</span>
              </div>
              {editingDetails && (
                <div className="flex justify-end gap-2 border-t border-border/70 py-3">
                  <button type="button" onClick={() => setEditingDetails(false)} disabled={savingDetails} className="cursor-pointer rounded-xl px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-50">Cancel</button>
                  <button type="submit" disabled={savingDetails} className="cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-85 disabled:cursor-wait disabled:opacity-60">{savingDetails ? "Saving…" : "Save changes"}</button>
                </div>
              )}
            </form>
          </section>

          <section className="flex min-w-0 flex-col rounded-[22px] border border-border/70 bg-surface px-4 py-2 sm:px-6">
            <h2 className="flex min-h-14 items-center text-lg font-bold text-text">Account</h2>
            <Link to="/settings" className={`${rowClass} group focus-visible:outline-2 focus-visible:outline-accent`}>
              <span>
                <span className="block font-semibold text-text transition group-hover:text-accent">Settings</span>
                <span className="block text-sm text-muted">Theme, light mode and preferences</span>
              </span>
              <span className="text-muted" aria-hidden="true">›</span>
            </Link>
            <div className={`${rowClass} mt-auto`}>
              <button type="button" onClick={logout} className="cursor-pointer rounded-xl border border-border px-3.5 py-2 text-sm font-semibold text-danger transition hover:border-danger/40 hover:bg-danger/10">Log out</button>
            </div>
          </section>
        </div>
      </div>}
    </PageLayout>
  );
}
