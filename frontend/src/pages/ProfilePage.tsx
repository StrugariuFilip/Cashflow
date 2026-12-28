import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import Coins from "../components/Coins";
import { CountUp } from "../components/Motion";
import LevelSteps from "../components/LevelSteps";
import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import TitleBadge from "../components/TitleBadge";
import { API_URL } from "../lib/api";
import { clearToken, getToken } from "../lib/auth";
import { clearAccountStorage } from "../lib/notifications";
import { getEquippedProfileFrame, getLevelInfo, getRewardCosmetics, getRewardStorageKey, LEGEND_FRAME_ID, MAX_LEVEL, REWARDS_UPDATED_EVENT } from "../lib/rewards";
import { getShowRewardsTag, REWARDS_TAG_SETTING_EVENT } from "../lib/preferences";

type UserProfile = {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  avatar_data: string | null;
};

type OwnedGroup = { id: number; name: string; members: { user_id: number; role: string }[] };

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const cardClass = "min-w-0 rounded-[22px] border border-border/70 bg-surface";
const headingClass = "page-title text-lg text-text";
const boxClass = "block min-w-0 rounded-xl border border-border/70 bg-background px-4 py-3";
const editableBoxClass = `${boxClass} transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15`;
const labelClass = "block text-xs text-muted";
const valueClass = "mt-1 block text-[15px] font-semibold text-text [overflow-wrap:anywhere]";
const inputClass = "mt-1 block w-full min-w-0 bg-transparent text-[15px] font-semibold text-text outline-none";
const buttonClass = "inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const outlineButtonClass = `${buttonClass} border-border text-text hover:border-accent/40 hover:text-accent`;
const dangerButtonClass = `${buttonClass} border-current/50 bg-current/5 text-cashflow-expense hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current`;

function readRewardTotals() {
  try {
    const saved = JSON.parse(localStorage.getItem(getRewardStorageKey()) ?? "{}") as { points?: unknown; lifetimeXp?: unknown };
    return {
      coins: typeof saved.points === "number" ? saved.points : 0,
      lifetimeXp: typeof saved.lifetimeXp === "number" ? saved.lifetimeXp : 0,
    };
  } catch {
    return { coins: 0, lifetimeXp: 0 };
  }
}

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
  const [requestingReset, setRequestingReset] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [titleId, setTitleId] = useState(() => getRewardCosmetics().equippedTitleId);
  const [rewardTotals, setRewardTotals] = useState(readRewardTotals);
  const [profileFrame, setProfileFrame] = useState<string | null>(getEquippedProfileFrame);
  const [showRewardsTag, setShowRewardsTag] = useState(getShowRewardsTag);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const refreshTitle = () => setTitleId(getRewardCosmetics().equippedTitleId);
    const refreshTotals = () => setRewardTotals(readRewardTotals());
    const refreshFrame = () => setProfileFrame(getEquippedProfileFrame());
    const refreshTagPreference = () => setShowRewardsTag(getShowRewardsTag());
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshTitle);
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshFrame);
    window.addEventListener(REWARDS_UPDATED_EVENT, refreshTotals);
    window.addEventListener("storage", refreshTitle);
    window.addEventListener("storage", refreshFrame);
    window.addEventListener("storage", refreshTotals);
    window.addEventListener(REWARDS_TAG_SETTING_EVENT, refreshTagPreference);
    window.addEventListener("storage", refreshTagPreference);
    return () => {
      window.removeEventListener(REWARDS_UPDATED_EVENT, refreshTitle);
      window.removeEventListener(REWARDS_UPDATED_EVENT, refreshFrame);
      window.removeEventListener(REWARDS_UPDATED_EVENT, refreshTotals);
      window.removeEventListener("storage", refreshTitle);
      window.removeEventListener("storage", refreshFrame);
      window.removeEventListener("storage", refreshTotals);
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
  const levelInfo = getLevelInfo(rewardTotals.lifetimeXp);
  const hasOrbitFrame = profileFrame === "orbit-frame";
  const hasLegendFrame = profileFrame === LEGEND_FRAME_ID;

  function logout() {
    clearToken();
    toast.success("You have been logged out.");
    navigate("/login", { replace: true });
  }

  const closeDeleteDialog = useCallback(() => {
    setConfirmingDelete(false);
    deleteButton.current?.focus();
  }, []);

  function finishAccountDeletion() {
    clearAccountStorage();
    clearToken();
    toast.success("Your account has been deleted.");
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

  async function requestPasswordReset() {
    if (!profile) return;
    setRequestingReset(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/auth/password-reset/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: profile.email }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not request a password reset.");
      }
      toast.success("Password reset instructions are on their way.", { description: `Check ${profile.email} for the link.` });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not request a password reset.");
    } finally {
      setRequestingReset(false);
    }
  }

  async function exportTransactions() {
    setExporting(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/transactions/export`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not export transactions.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "cashflow-transactions.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Transactions exported.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export transactions.");
    } finally {
      setExporting(false);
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
        <section className={`profile-identity-card rewards-hero ${cardClass}`}>
          <div className="flex flex-col gap-5 px-4 py-6 sm:px-6 md:flex-row md:items-center md:justify-between">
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
                {showRewardsTag && <div className="mt-3 flex"><TitleBadge titleId={titleId} large /></div>}
              </div>
            </div>

            <div className="shrink-0">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Choose a profile photo"
                onChange={(event) => choosePhoto(event.target.files?.[0])}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => fileInput.current?.click()} disabled={savingPhoto || removingPhoto} title="JPG, PNG, or WebP · up to 2 MB" className={outlineButtonClass}>
                  <CameraIcon />{profile.avatar_data ? "Change photo" : "Add a photo"}
                </button>
                {profile.avatar_data && !selectedPhoto && (
                  <button type="button" onClick={removePhoto} disabled={savingPhoto || removingPhoto} className={`profile-remove-button ${dangerButtonClass}`}>
                    <TrashIcon />{removingPhoto ? "Removing…" : "Remove"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {selectedPhoto && (
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/70 px-4 py-4 sm:px-6">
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
          <div className="grid grid-cols-2 border-t border-border/70 md:grid-cols-[2fr_1fr_1fr_1fr] md:divide-x md:divide-border/70">
            <div className="px-4 py-4 sm:px-6" role="progressbar" aria-label="Level progress" aria-valuemin={0} aria-valuemax={MAX_LEVEL} aria-valuenow={levelInfo.level} aria-valuetext={`Level ${levelInfo.level} of ${MAX_LEVEL}`}>
              <p className="mb-3 text-xs text-muted">Level {levelInfo.level} of {MAX_LEVEL}</p>
              <LevelSteps level={levelInfo.level} percent={levelInfo.progressPercent} />
            </div>
            <div className="border-l border-border/70 px-4 py-4 sm:px-6 md:border-l-0">
              <p className="text-xs text-muted">Lifetime XP</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-text"><CountUp value={levelInfo.lifetimeXp} /></p>
            </div>
            <div className="border-t border-border/70 px-4 py-4 sm:px-6 md:border-t-0">
              <p className="text-xs text-muted">Coins</p>
              <Coins counting value={rewardTotals.coins} size={20} className="mt-1 text-xl font-bold text-text" />
            </div>
            <div className="flex items-center border-t border-l border-border/70 px-4 py-4 sm:px-6 md:justify-center md:border-t-0 md:border-l-0">
              <Link to="/rewards" className="profile-rewards-button rounded py-1 text-sm font-semibold whitespace-nowrap text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">View rewards <span aria-hidden="true">›</span></Link>
            </div>
          </div>
        </section>

        <section className={`${cardClass} px-4 py-5 sm:px-6`}>
          <div className="flex min-h-10 items-center justify-between gap-3">
            <h2 className={headingClass}>Personal details</h2>
            {!editingDetails && <button type="button" onClick={startEditingDetails} className="cursor-pointer rounded-xl border border-border px-3.5 py-2 text-sm font-semibold text-text transition hover:border-accent/40 hover:text-accent">Edit</button>}
          </div>
          <form onSubmit={saveProfileDetails}>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <label className={editingDetails ? editableBoxClass : boxClass}>
                <span className={labelClass}>First name</span>
                {editingDetails
                  ? <input autoFocus required maxLength={50} name="first_name" autoComplete="given-name" value={firstNameDraft} onChange={(event) => setFirstNameDraft(event.target.value)} className={inputClass} />
                  : <span className={valueClass}>{profile.first_name || "Not set"}</span>}
              </label>
              <label className={editingDetails ? editableBoxClass : boxClass}>
                <span className={labelClass}>Last name</span>
                {editingDetails
                  ? <input required maxLength={50} name="last_name" autoComplete="family-name" value={lastNameDraft} onChange={(event) => setLastNameDraft(event.target.value)} className={inputClass} />
                  : <span className={valueClass}>{profile.last_name || "Not set"}</span>}
              </label>
              <div className={boxClass}>
                <span className={labelClass}>Email</span>
                <span className={valueClass}>{profile.email}</span>
              </div>
            </div>
            {editingDetails && (
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setEditingDetails(false)} disabled={savingDetails} className="cursor-pointer rounded-xl px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={savingDetails} className="cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-85 disabled:cursor-wait disabled:opacity-60">{savingDetails ? "Saving…" : "Save changes"}</button>
              </div>
            )}
          </form>
        </section>

        <div className="grid gap-5 md:grid-cols-3">
          <ActionCard icon={<path d="M4 7h9m5 0h2M4 17h2m5 0h9M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM6 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Z" />} title="Settings" description="Theme, light mode and reminders.">
            <Link to="/settings" className={`${outlineButtonClass} w-full`}>Open settings</Link>
          </ActionCard>
          <ActionCard icon={<path d="M4 16a4 4 0 1 0 8 0 4 4 0 0 0-8 0Zm7-3 8.5-8.5M16 8l2.5 2.5M13.5 10.5l1.5 1.5" />} title="Password" description="We send a reset link to your email.">
            <button type="button" onClick={requestPasswordReset} disabled={requestingReset} className={`${outlineButtonClass} w-full`}>{requestingReset ? "Sending…" : "Send link"}</button>
          </ActionCard>
          <ActionCard icon={<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M4.5 19.5h15" />} title="Your data" description="All your transactions in one CSV file.">
            <button type="button" onClick={exportTransactions} disabled={exporting} className={`${outlineButtonClass} w-full`}>{exporting ? "Exporting…" : "Export CSV"}</button>
          </ActionCard>
        </div>

        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-muted">Your financial details stay private. The leaderboard shows only your name and XP.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={logout} className={`${dangerButtonClass} bg-surface!`}>Log out</button>
            <button ref={deleteButton} type="button" onClick={() => setConfirmingDelete(true)} className={`${dangerButtonClass} bg-surface!`}><TrashIcon />Delete account</button>
          </div>
        </div>
      </div>}
      {confirmingDelete && profile && <DeleteAccountDialog userId={profile.id} onClose={closeDeleteDialog} onDeleted={finishAccountDeletion} />}
    </PageLayout>
  );
}

function DeleteAccountDialog({ userId, onClose, onDeleted }: { userId: number; onClose: () => void; onDeleted: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [sharedGroups, setSharedGroups] = useState<OwnedGroup[]>([]);
  const [groupsStatus, setGroupsStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/v1/social/groups`, { headers: { Authorization: `Bearer ${getToken()}` }, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const groups = await response.json() as OwnedGroup[];
        setSharedGroups(groups.filter((group) => group.members.length > 1 && group.members.some((member) => member.user_id === userId && member.role === "owner")));
        setGroupsStatus("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setGroupsStatus("failed"); });
    return () => controller.abort();
  }, [userId]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape" && !deleting) onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [deleting, onClose]);

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || deleting) return;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/v1/users/me`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${getToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(typeof data.detail === "string" ? data.detail : "Could not delete your account.");
      }
      onDeleted();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not delete your account.");
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[230] flex justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) onClose(); }}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="delete-account-title" aria-describedby="delete-account-text" className="my-auto w-full max-w-md rounded-[24px] border border-border bg-surface p-6 shadow-2xl">
        <h2 id="delete-account-title" className="text-xl font-bold text-text">Delete your account?</h2>
        <div id="delete-account-text" className="mt-2 space-y-2 text-sm leading-6 text-muted">
          <p>All your data will be permanently deleted: transactions, goals, budgets, rewards, friends, and your photo.</p>
          <p>Groups you created will be deleted for every member. Your contributions to other groups will be removed from their totals.</p>
        </div>
        <div aria-live="polite" className="text-sm leading-6">
          {groupsStatus === "loading" && <p className="mt-3 text-muted">Checking your groups…</p>}
          {groupsStatus === "failed" && <p className="mt-3 text-danger">Could not check which of your groups have other members.</p>}
          {sharedGroups.length > 0 && (
            <div className="mt-3 rounded-xl border border-border/70 bg-background px-4 py-3">
              <p className="font-semibold text-text">Groups you created that have other members:</p>
              <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-text [overflow-wrap:anywhere]">
                {sharedGroups.map((group) => <li key={group.id}>{group.name}</li>)}
              </ul>
            </div>
          )}
        </div>
        <form onSubmit={deleteAccount} className="mt-4">
          <label htmlFor="delete-account-password" className="block text-sm font-medium text-text">Enter your password to confirm</label>
          <input
            id="delete-account-password"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            disabled={deleting}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "delete-account-error" : undefined}
            onChange={(event) => { setPassword(event.target.value); setError(""); }}
            className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-text outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15 aria-invalid:border-danger"
          />
          {error && <p id="delete-account-error" role="alert" className="mt-1.5 text-sm text-danger">{error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" disabled={deleting} onClick={onClose} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={!password || deleting} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">{deleting ? "Deleting…" : "Delete account"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function ActionCard({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <section className={`${cardClass} flex flex-col p-5 sm:px-6`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-6 text-accent">{icon}</svg>
      <h2 className={`${headingClass} mt-3`}>{title}</h2>
      <p className="mt-1 mb-4 text-sm leading-6 text-muted">{description}</p>
      <div className="mt-auto">{children}</div>
    </section>
  );
}

function CameraIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3.5"><path d="M3 6.5h3L7.5 4h5L14 6.5h3v9.5H3V6.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="10" cy="11" r="2.5" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

function TrashIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3.5"><path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 3v4m3-4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
