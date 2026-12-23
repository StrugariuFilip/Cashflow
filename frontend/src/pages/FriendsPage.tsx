import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import ThemedSelect from "../components/ThemedSelect";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { dismissNotification } from "../lib/notifications";
import {
  getLevelInfo,
  getProfileFrameAvatarClass,
  getRewardTitleName,
  LEGEND_FRAME_ID,
  LEVEL_TEN_TITLE_ID,
  MAX_LEVEL,
  ORBIT_FRAME_ID,
  XP_PER_LEVEL,
} from "../lib/rewards";

type Friend = { user_id: number; first_name: string; last_name: string; avatar_data: string | null; since: string; equipped_title_id: string | null; equipped_profile_frame_id: string | null };
type FriendSearchResult = { user_id: number; name: string; relationship: "none" | "outgoing" | "incoming" | "friends"; avatar_data: string | null; equipped_title_id: string | null; equipped_profile_frame_id: string | null };
type FriendRequest = { id: number; user_id: number; name: string; created_at: string };
type GroupInvite = { id: number; group_id: number; group_name: string; group_type: "savings" | "spending"; category: string | null; target_amount: string; inviter_name: string; created_at: string };
type GroupInviteStatus = { id: number; group_id: number; group_name: string; group_type: "savings" | "spending"; invited_user_id: number; invitee_name: string; status: "pending" | "accepted" | "declined"; created_at: string };
type FriendProfile = { user_id: number; first_name: string; last_name: string; avatar_data: string | null; total_xp: number; transaction_count: number; savings_entry_count: number; total_savings: string; total_spending: string; equipped_title_id: string | null; equipped_profile_frame_id: string | null };
type GroupMember = { user_id: number; first_name: string; last_name: string; avatar_data: string | null; role: string; equipped_title_id: string | null; equipped_profile_frame_id: string | null };
type GroupActivity = { id: number; user_id: number; name: string; activity_type: "contribution" | "spending"; amount: string; description: string | null; created_at: string; avatar_data: string | null; equipped_profile_frame_id: string | null; equipped_title_id: string | null };
type SocialGroup = {
  id: number;
  name: string;
  description: string | null;
  group_type: "savings" | "spending";
  target_amount: string;
  category: string | null;
  total_contributed: string;
  current_period_spending: string;
  progress_percentage: number;
  members: GroupMember[];
  created_at: string;
};
type SocialGroupDetail = SocialGroup & { activities: GroupActivity[] };

function currentUserId() {
  try {
    const part = getToken().split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const payload = JSON.parse(atob(base64)) as { sub?: unknown };
    return typeof payload.sub === "string" && /^\d+$/.test(payload.sub) ? Number(payload.sub) : null;
  } catch {
    return null;
  }
}

const inputClass = "w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-text outline-none transition placeholder:text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/15";
const panelClass = "community-panel rounded-[26px] border border-border/70 bg-surface p-5 shadow-sm sm:p-6";

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getToken()}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "The request could not be completed.");
  return data as T;
}

function amount(value: string | number) {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

export default function FriendsPage() {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [groupInvites, setGroupInvites] = useState<GroupInvite[]>([]);
  const [groups, setGroups] = useState<SocialGroup[]>([]);
  const [activeGroup, setActiveGroup] = useState<SocialGroupDetail | null>(null);
  const [activeGroupInvites, setActiveGroupInvites] = useState<GroupInviteStatus[]>([]);
  const [activeGroupInviteIds, setActiveGroupInviteIds] = useState<number[]>([]);
  const [friendProfile, setFriendProfile] = useState<FriendProfile | null>(null);
  const [groupMemberProfile, setGroupMemberProfile] = useState<FriendProfile | null>(null);
  const [friendToRemove, setFriendToRemove] = useState<Friend | null>(null);
  const [groupAction, setGroupAction] = useState<{ group: SocialGroup; action: "delete" | "leave" } | null>(null);
  const [searchText, setSearchText] = useState("");
  const [searchResults, setSearchResults] = useState<FriendSearchResult[]>([]);
  const [searchCompleted, setSearchCompleted] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupDescription, setGroupDescription] = useState("");
  const [groupType, setGroupType] = useState<"savings" | "spending">("savings");
  const [groupTarget, setGroupTarget] = useState("");
  const [groupCategory, setGroupCategory] = useState("");
  const [inviteIds, setInviteIds] = useState<number[]>([]);
  const [activityAmount, setActivityAmount] = useState("");
  const [activityDescription, setActivityDescription] = useState("");
  const friendProfileIdRef = useRef<number | null>(null);
  const memberProfileIdRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const [friendData, requestData, groupData, groupInviteData] = await Promise.all([
      apiRequest<Friend[]>("/social/friends"),
      apiRequest<FriendRequest[]>("/social/requests"),
      apiRequest<SocialGroup[]>("/social/groups"),
      apiRequest<GroupInvite[]>("/social/group-invites"),
    ]);
    setFriends(friendData);
    setRequests(requestData);
    setGroups(groupData);
    setGroupInvites(groupInviteData);
    setInviteIds((current) => current.filter((id) => friendData.some((friend) => friend.user_id === id)));
  }, []);

  useEffect(() => {
    let active = true;
    refresh()
      .catch((error: unknown) => { if (active) setLoadError(error instanceof Error ? error.message : "Could not load your friends and groups."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let disposed = false;
    const activeGroupId = activeGroup?.id;
    const syncSocialData = async () => {
      try {
        await refresh();
        if (disposed) return;
        if (activeGroupId) {
          const [group, invites] = await Promise.all([
            apiRequest<SocialGroupDetail>(`/social/groups/${activeGroupId}`),
            apiRequest<GroupInviteStatus[]>(`/social/groups/${activeGroupId}/invites`),
          ]);
          if (disposed) return;
          setActiveGroup(group);
          setActiveGroupInvites(invites);
        }
        const friendId = friendProfileIdRef.current;
        if (friendId !== null) {
          const profile = await apiRequest<FriendProfile>(`/social/friends/${friendId}/profile`).catch(() => null);
          if (!disposed && profile) setFriendProfile(profile);
        }
        const memberId = memberProfileIdRef.current;
        if (memberId !== null) {
          const profile = await apiRequest<FriendProfile>(`/social/friends/${memberId}/profile`).catch(() => null);
          if (!disposed && profile) setGroupMemberProfile(profile);
        }
      } catch {
        // Keep the last loaded data when a background refresh fails.
      }
    };
    const refreshSocialData = () => void syncSocialData();
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") void syncSocialData(); };
    window.addEventListener("cashflow:social-updated", refreshSocialData);
    window.addEventListener("cashflow:rewards-updated", refreshSocialData);
    window.addEventListener("focus", refreshSocialData);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void syncSocialData(); }, 25_000);
    return () => {
      disposed = true;
      window.removeEventListener("cashflow:social-updated", refreshSocialData);
      window.removeEventListener("cashflow:rewards-updated", refreshSocialData);
      window.removeEventListener("focus", refreshSocialData);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearInterval(interval);
    };
  }, [refresh, activeGroup?.id]);

  useEffect(() => {
    const query = searchText.trim();
    let active = true;
    if (query.length < 2) {
      setSearchResults([]);
      setSearchCompleted(false);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiRequest<FriendSearchResult[]>(`/social/friends/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((results) => {
          if (!active || controller.signal.aborted) return;
          setSearchResults(results);
          setSearchCompleted(true);
        })
        .catch((error: unknown) => {
          if (active && !controller.signal.aborted) toast.error(error instanceof Error ? error.message : "Could not search for people.");
        })
        .finally(() => { if (active && !controller.signal.aborted) setSearching(false); });
    }, 85);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [searchText]);

  async function sendRequest(userId: number) {
    setBusy(true);
    try {
      await apiRequest<FriendRequest>("/social/requests", { method: "POST", body: JSON.stringify({ user_id: userId }) });
      setSearchResults((current) => current.map((result) => result.user_id === userId ? { ...result, relationship: "outgoing" } : result));
      toast.success("Friend request sent.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send this request.");
    } finally {
      setBusy(false);
    }
  }

  async function respondToRequest(requestId: number, accept: boolean) {
    setBusy(true);
    try {
      await apiRequest<void>(`/social/requests/${requestId}${accept ? "/accept" : ""}`, { method: accept ? "POST" : "DELETE" });
      dismissNotification(`social:friend-request:${requestId}`);
      setSearchResults((current) => current.map((result) => requests.some((request) => request.id === requestId && request.user_id === result.user_id)
        ? { ...result, relationship: accept ? "friends" : "none" }
        : result));
      toast.success(accept ? "Friend request accepted." : "Friend request declined.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this request.");
    } finally {
      setBusy(false);
    }
  }

  async function respondToGroupInvite(inviteId: number, accept: boolean) {
    setBusy(true);
    try {
      await apiRequest<void>(`/social/group-invites/${inviteId}${accept ? "/accept" : ""}`, { method: accept ? "POST" : "DELETE" });
      dismissNotification(`social:group-invite:${inviteId}`);
      toast.success(accept ? "You joined the shared group." : "Group invitation declined.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this group invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function openFriendProfile(friendId: number) {
    setBusy(true);
    try {
      const profile = await apiRequest<FriendProfile>(`/social/friends/${friendId}/profile`);
      friendProfileIdRef.current = friendId;
      setFriendProfile(profile);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load this profile.");
    } finally {
      setBusy(false);
    }
  }

  function closeFriendProfile() {
    friendProfileIdRef.current = null;
    setFriendProfile(null);
  }

  async function openGroupMemberProfile(friendId: number) {
    setBusy(true);
    try {
      const profile = await apiRequest<FriendProfile>(`/social/friends/${friendId}/profile`);
      memberProfileIdRef.current = friendId;
      setGroupMemberProfile(profile);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load this profile.");
    } finally {
      setBusy(false);
    }
  }

  function closeGroupMemberProfile() {
    memberProfileIdRef.current = null;
    setGroupMemberProfile(null);
  }

  function removeFriend(friendId: number) {
    const friend = friends.find((item) => item.user_id === friendId);
    if (friend) setFriendToRemove(friend);
  }

  async function confirmRemoveFriend(friendId: number) {
    setBusy(true);
    try {
      await apiRequest<void>(`/social/friends/${friendId}`, { method: "DELETE" });
      if (friendProfileIdRef.current === friendId) closeFriendProfile();
      if (memberProfileIdRef.current === friendId) closeGroupMemberProfile();
      setFriendToRemove(null);
      toast.success("Friend removed.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove this friend.");
    } finally {
      setBusy(false);
    }
  }

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!groupName.trim()) { toast.error("Enter a name for the group."); return; }
    if (!groupTarget || Number(groupTarget) <= 0) { toast.error("Enter a target or limit greater than zero."); return; }
    if (groupType === "spending" && !groupCategory) { toast.error("Choose a category for this group limit."); return; }
    setBusy(true);
    try {
      const group = await apiRequest<SocialGroupDetail>("/social/groups", {
        method: "POST",
        body: JSON.stringify({
          name: groupName,
          description: groupDescription || null,
          group_type: groupType,
          target_amount: groupTarget,
          category: groupType === "spending" ? groupCategory || null : null,
          member_ids: inviteIds,
        }),
      });
      const createdInvites = await apiRequest<GroupInviteStatus[]>(`/social/groups/${group.id}/invites`);
      setActiveGroup(group);
      setActiveGroupInvites(createdInvites);
      setActiveGroupInviteIds([]);
      setGroupName("");
      setGroupDescription("");
      setGroupTarget("");
      setGroupCategory("");
      setInviteIds([]);
      toast.success("Shared group created.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create this group.");
    } finally {
      setBusy(false);
    }
  }

  async function openGroup(groupId: number) {
    setBusy(true);
    try {
      const [group, invites] = await Promise.all([
        apiRequest<SocialGroupDetail>(`/social/groups/${groupId}`),
        apiRequest<GroupInviteStatus[]>(`/social/groups/${groupId}/invites`),
      ]);
      setActiveGroup(group);
      setActiveGroupInvites(invites);
      setActiveGroupInviteIds([]);
      closeGroupMemberProfile();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open this group.");
    } finally {
      setBusy(false);
    }
  }

  async function sendMoreGroupInvites(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeGroup || !activeGroupInviteIds.length) { toast.error("Choose at least one friend to invite."); return; }
    setBusy(true);
    try {
      const result = await apiRequest<{ invites_sent: number }>(`/social/groups/${activeGroup.id}/invites`, {
        method: "POST",
        body: JSON.stringify({ user_ids: activeGroupInviteIds }),
      });
      const invites = await apiRequest<GroupInviteStatus[]>(`/social/groups/${activeGroup.id}/invites`);
      setActiveGroupInvites(invites);
      setActiveGroupInviteIds([]);
      toast.success(result.invites_sent ? `${result.invites_sent} group invitation${result.invites_sent === 1 ? "" : "s"} sent.` : "Those friends are already members or have a pending invitation.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send group invitations.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmGroupAction() {
    if (!groupAction) return;
    const { group, action } = groupAction;
    setBusy(true);
    try {
      await apiRequest<void>(`/social/groups/${group.id}${action === "leave" ? "/leave" : ""}`, { method: "DELETE" });
      setGroupAction(null);
      setActiveGroup((current) => current?.id === group.id ? null : current);
      closeGroupMemberProfile();
      toast.success(action === "delete" ? "Group deleted." : "You left the group.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : action === "delete" ? "Could not delete the group." : "Could not leave the group.");
    } finally {
      setBusy(false);
    }
  }

  async function addGroupActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeGroup) return;
    const rawAmount = activityAmount.trim();
    if (!rawAmount) { toast.error("Enter an amount first."); return; }
    if (!Number.isFinite(Number(rawAmount)) || Number(rawAmount) <= 0) { toast.error("Enter an amount greater than zero."); return; }
    setBusy(true);
    try {
      const updated = await apiRequest<SocialGroupDetail>(`/social/groups/${activeGroup.id}/activities`, {
        method: "POST",
        body: JSON.stringify({ amount: rawAmount, description: activityDescription.trim() || null }),
      });
      setActiveGroup(updated);
      setActivityAmount("");
      setActivityDescription("");
      toast.success(activeGroup.group_type === "savings" ? "Contribution recorded." : "Group spending recorded.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record this activity.");
    } finally {
      setBusy(false);
    }
  }

  const myUserId = currentUserId();
  const totalSharedSaved = groups.reduce((total, group) => group.group_type === "savings" ? total + (Number(group.total_contributed) || 0) : total, 0);
  const inviteableFriends = activeGroup ? friends.filter((friend) => !activeGroup.members.some((member) => member.user_id === friend.user_id)) : [];
  const groupDetailTotal = activeGroup?.group_type === "savings" ? activeGroup.total_contributed : activeGroup?.current_period_spending;
  const groupDetailLabel = activeGroup?.group_type === "savings" ? "saved toward goal" : "spent this month";
  const activeComplete = activeGroup ? activeGroup.group_type === "savings" && Number(groupDetailTotal) >= Number(activeGroup.target_amount) : false;
  const activeOverLimit = activeGroup ? activeGroup.group_type === "spending" && Number(groupDetailTotal) > Number(activeGroup.target_amount) : false;

  return (
    <PageLayout>
      <div className="social-community space-y-5 pb-10">
        <header className="community-hero relative isolate overflow-hidden rounded-[28px] border border-border/70 bg-surface p-5 shadow-sm sm:p-7">
          <span aria-hidden="true" className="community-hero-glow community-hero-glow-one" />
          <span aria-hidden="true" className="community-hero-glow community-hero-glow-two" />
          <div className="relative flex flex-wrap items-end justify-between gap-6">
            <div className="min-w-0 max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent">CashFlow community</p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-text sm:text-4xl">Friends &amp; groups</h1>
              <p className="mt-2 text-sm leading-6 text-muted">Connect with people you trust, then plan a shared savings goal or monthly spending limit together.</p>
            </div>
            <div className="grid w-full grid-cols-3 gap-2 sm:w-auto sm:min-w-[320px]">
              <HeroStat label="Friends" value={friends.length} icon={<UsersIcon />} />
              <HeroStat label="Groups" value={groups.length} icon={<GroupsIcon />} />
              <HeroStat label="Saved together" value={amount(totalSharedSaved)} icon={<SparkIcon />} tone="accent" />
            </div>
          </div>
        </header>

        {loadError && <PageState kind="error" title="Friends are unavailable" message={loadError} />}
        {loading && <PageState kind="loading" title="Loading your community" message="Getting your friends, requests, and shared groups." />}

        {!loading && !loadError && requests.length > 0 && (
          <section className={`${panelClass} community-panel-primary`}>
            <PanelHeading kicker="Incoming" title="Friend requests" description="People who want to join your circle." count={requests.length} tone="primary" icon={<UsersIcon />} />
            <div className="mt-4 divide-y divide-border/60">
              {requests.map((request) => (
                <div key={request.id} className="community-request-row">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="community-request-icon" aria-hidden="true"><FriendPlusIcon /></span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-text">{request.name}</p>
                      <p className="text-xs text-muted">Sent {shortDate(request.created_at)}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, false)} aria-label={`Decline ${request.name}'s friend request`} className="community-icon-button community-icon-button-danger"><CloseIcon /></button>
                    <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, true)} aria-label={`Accept ${request.name}'s friend request`} className="community-icon-button community-icon-button-income"><CheckIcon /></button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {!loading && !loadError && groupInvites.length > 0 && (
          <section className={`${panelClass} community-panel-accent`}>
            <PanelHeading kicker="You’re invited" title="Group invitations" description="Join a plan your friends started." count={groupInvites.length} tone="accent" icon={<GroupsIcon />} />
            <div className="mt-4 divide-y divide-border/60">
              {groupInvites.map((invite) => (
                <div key={invite.id} className="community-request-row">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="community-request-icon community-request-icon-accent" aria-hidden="true">{invite.group_type === "savings" ? <SavingsIcon /> : <LimitIcon />}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-text">{invite.group_name}</p>
                      <p className="mt-0.5 text-xs leading-5 text-muted">{invite.inviter_name} invited you to a {invite.group_type === "savings" ? "shared savings goal" : `shared ${invite.category ?? "spending"} limit`} · {amount(invite.target_amount)}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" disabled={busy} onClick={() => void respondToGroupInvite(invite.id, false)} className="cursor-pointer rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted transition hover:border-danger/40 hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50">Decline</button>
                    <button type="button" disabled={busy} onClick={() => void respondToGroupInvite(invite.id, true)} className="cursor-pointer rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-background transition hover:-translate-y-0.5 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">Join group</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {!loading && !loadError && (
          <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,0.96fr)_minmax(0,1.04fr)]">
            <div className="flex min-w-0 flex-col gap-5">
              <section className={panelClass}>
                <div className="flex items-start gap-4">
                  <span className="community-section-icon" aria-hidden="true"><SearchIcon /></span>
                  <div className="min-w-0">
                    <p className="community-eyebrow text-accent">Find your people</p>
                    <h2 className="mt-1 text-xl font-semibold text-text">Add friends</h2>
                    <p className="mt-1 text-sm leading-5 text-muted">Search by first or last name. Email and financial records stay private.</p>
                  </div>
                </div>
                <div className="relative mt-4">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true"><SearchIcon /></span>
                  <input value={searchText} onChange={(event) => setSearchText(event.target.value)} minLength={2} placeholder="Start typing a name…" aria-label="Search people by name" aria-controls="friend-search-results" aria-expanded={searchResults.length > 0} role="combobox" aria-autocomplete="list" className={`${inputClass} pl-10`} />
                </div>
                {searching && <p className="mt-3 flex items-center gap-2 text-xs text-muted"><span className="size-3 animate-spin rounded-full border-2 border-accent/30 border-t-accent" aria-hidden="true" />Looking for matching names…</p>}
                {searchResults.length > 0 && (
                  <div id="friend-search-results" role="listbox" aria-label="People matching your search" aria-busy={searching} className="themed-scrollbar mt-4 max-h-80 divide-y divide-border/60 overflow-y-auto rounded-2xl border border-border/70 bg-background/35 px-3">
                    {searchResults.map((result) => (
                      <div key={result.user_id} className="social-search-result flex items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <CommunityAvatar name={result.name} image={result.avatar_data} frameId={result.equipped_profile_frame_id} />
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-1">
                            <span className="truncate text-sm font-semibold leading-5 text-text">{result.name}</span>
                            <TitleBadge titleId={result.equipped_title_id} />
                            <p className="w-full text-xs leading-5 text-muted">{result.relationship === "friends" ? "Already friends" : result.relationship === "incoming" ? "They sent you a request" : result.relationship === "outgoing" ? "Request sent" : "Profile details are private until they accept"}</p>
                          </div>
                        </div>
                        {result.relationship === "none" && <button type="button" disabled={busy || searching} onClick={() => void sendRequest(result.user_id)} className="shrink-0 cursor-pointer rounded-xl border border-accent/35 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent transition hover:bg-accent/15 disabled:opacity-50">Add friend</button>}
                        {result.relationship === "incoming" && (() => {
                          const request = requests.find((item) => item.user_id === result.user_id);
                          return request ? <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, true)} className="shrink-0 cursor-pointer rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-background transition hover:bg-primary-hover disabled:opacity-50">Accept request</button> : <span className="shrink-0 text-xs font-medium text-muted">Incoming request</span>;
                        })()}
                      </div>
                    ))}
                  </div>
                )}
                {searchCompleted && !searching && searchResults.length === 0 && <p className="mt-4 rounded-xl border border-dashed border-border/70 bg-background/35 px-4 py-3 text-sm text-muted">No people found for that name.</p>}
              </section>

              <section className={panelClass}>
                <PanelHeading kicker="Your circle" title="Friends" description="People you share plans with." count={friends.length} tone="accent" icon={<UsersIcon />} />
                {friends.length === 0 ? (
                  <p className="mt-4 rounded-2xl border border-dashed border-border bg-background/35 p-5 text-sm text-muted">Your friends will appear here after they accept your request.</p>
                ) : (
                  <div className="mt-3 divide-y divide-border/60">
                    {friends.map((friend) => (
                      <div key={friend.user_id} className="community-person-row">
                        <CommunityAvatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="truncate text-sm font-semibold text-text">{friend.first_name} {friend.last_name}</span>
                            <TitleBadge titleId={friend.equipped_title_id} />
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted">Friends since {shortDate(friend.since)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button type="button" disabled={busy} onClick={() => void openFriendProfile(friend.user_id)} className="cursor-pointer rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted transition hover:border-accent/40 hover:bg-accent/5 hover:text-accent disabled:opacity-50">View profile</button>
                          <button type="button" disabled={busy} onClick={() => void removeFriend(friend.user_id)} aria-label={`Remove ${friend.first_name} ${friend.last_name}`} title="Remove friend" className="cursor-pointer rounded-xl border border-border px-2.5 py-2 text-xs text-muted transition hover:border-danger/40 hover:bg-danger/10 hover:text-danger disabled:opacity-50"><TrashIcon /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {friendProfile && (
                  <div className="community-profile-card mt-4">
                    <div className="flex items-start gap-3 sm:items-center">
                      <CommunityAvatar name={`${friendProfile.first_name} ${friendProfile.last_name}`} image={friendProfile.avatar_data} frameId={friendProfile.equipped_profile_frame_id} large />
                      <div className="min-w-0 flex-1">
                        <p className="community-eyebrow text-accent">Friends-only profile</p>
                        <h3 className="mt-1 flex flex-wrap items-center gap-2 text-base font-semibold text-text">{friendProfile.first_name} {friendProfile.last_name}<TitleBadge titleId={friendProfile.equipped_title_id} /></h3>
                        <p className="mt-0.5 text-xs text-muted">{friendProfile.total_xp.toLocaleString("en-US")} lifetime XP</p>
                      </div>
                      <button type="button" onClick={closeFriendProfile} aria-label="Close friend profile" className="cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted transition hover:border-accent/40 hover:text-text">Close</button>
                    </div>
                    <LevelMeter xp={friendProfile.total_xp} />
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <ProfileStat label="Transactions" value={friendProfile.transaction_count.toLocaleString("en-US")} />
                      <ProfileStat label="Savings entries" value={friendProfile.savings_entry_count.toLocaleString("en-US")} />
                      <ProfileStat label="Saved all time" value={amount(friendProfile.total_savings)} />
                      <ProfileStat label="Spent all time" value={amount(friendProfile.total_spending)} />
                    </div>
                  </div>
                )}
              </section>

              <section className={panelClass}>
                <div className="flex items-start gap-4">
                  <span className="community-section-icon community-section-icon-primary" aria-hidden="true"><GroupsIcon /></span>
                  <div className="min-w-0">
                    <p className="community-eyebrow text-primary">Make a plan together</p>
                    <h2 className="mt-1 text-xl font-semibold text-text">Create a group</h2>
                    <p className="mt-1 text-sm leading-5 text-muted">Invite accepted friends to a shared savings goal or monthly spending limit. They can accept or decline before joining.</p>
                  </div>
                </div>
                <form noValidate onSubmit={createGroup} className="mt-5 space-y-3">
                  <label className="block text-xs font-medium text-muted">Group name <span className="text-danger">*</span><input maxLength={80} value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="e.g. Summer trip" aria-label="Group name" className={`${inputClass} mt-1.5`} /></label>
                  <input maxLength={240} value={groupDescription} onChange={(event) => setGroupDescription(event.target.value)} placeholder="Description (optional)" aria-label="Group description" className={inputClass} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <ThemedSelect id="shared-plan-type" value={groupType} ariaLabel="Group plan type" placeholder="Choose a plan" options={[{ value: "savings", label: "Savings goal" }, { value: "spending", label: "Monthly spending limit" }]} onChange={(value) => setGroupType(value as "savings" | "spending")} />
                    <label className="block text-xs font-medium text-muted">{groupType === "savings" ? "Savings target" : "Monthly limit"} <span className="text-danger">*</span><input type="number" min="0.01" step="0.01" value={groupTarget} onChange={(event) => setGroupTarget(event.target.value)} placeholder="0.00" aria-label={groupType === "savings" ? "Savings target" : "Monthly spending limit"} className={`${inputClass} mt-1.5`} /></label>
                  </div>
                  {groupType === "spending" && <div><p className="mb-1.5 text-xs font-medium text-muted">Category <span className="text-danger">*</span></p><ThemedSelect id="shared-limit-category" value={groupCategory} ariaLabel="Shared spending category" placeholder="Choose a spending category" options={["Home", "Food", "Transport", "Personal", "Leisure", "Other"].map((value) => ({ value, label: value }))} onChange={setGroupCategory} /></div>}
                  <div className="rounded-2xl border border-border/70 bg-background/45 p-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-text">Invite friends</p>
                      {inviteIds.length > 0 && <span className="rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">{inviteIds.length} selected</span>}
                    </div>
                    {friends.length === 0 ? <p className="text-xs text-muted">Add a friend first to invite them.</p> : (
                      <div className="themed-scrollbar max-h-40 space-y-1 overflow-y-auto pr-1">
                        {friends.map((friend) => (
                          <label key={friend.user_id} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-muted transition hover:bg-surface hover:text-text">
                            <input type="checkbox" checked={inviteIds.includes(friend.user_id)} onChange={(event) => setInviteIds((current) => event.target.checked ? [...current, friend.user_id] : current.filter((id) => id !== friend.user_id))} className="accent-[var(--color-accent)]" />
                            <CommunityAvatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} tiny />
                            <span className="truncate">{friend.first_name} {friend.last_name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                  <button type="submit" disabled={busy || (groupType === "spending" && !groupCategory)} className="w-full cursor-pointer rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-background shadow-lg shadow-accent/15 transition hover:-translate-y-0.5 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0">Create shared group</button>
                </form>
              </section>
            </div>

            <div className="flex min-w-0 flex-col gap-5">
              <section className={panelClass}>
                <PanelHeading kicker="Shared plans" title="Your groups" description="Savings goals and spending limits you share with friends." count={groups.length} tone="primary" icon={<GroupsIcon />} />
                {groups.length === 0 ? (
                  <p className="mt-4 rounded-2xl border border-dashed border-border bg-background/35 p-5 text-sm text-muted">Create a savings or spending group to start tracking together.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {groups.map((group) => {
                      const isSavings = group.group_type === "savings";
                      const current = isSavings ? group.total_contributed : group.current_period_spending;
                      const complete = isSavings && Number(current) >= Number(group.target_amount);
                      const overLimit = !isSavings && Number(current) > Number(group.target_amount);
                      const progress = Math.max(0, Math.min(group.progress_percentage, 100));
                      const creator = group.members.find((member) => member.role === "owner");
                      const isOwner = group.members.some((member) => member.user_id === myUserId && member.role === "owner");
                      return (
                        <article key={group.id} className={`shared-plan-card community-group-card relative overflow-hidden rounded-[22px] border p-4 shadow-sm transition sm:p-5 ${complete ? "shared-plan-card-complete" : overLimit ? "shared-plan-card-over" : "border-border/70 bg-background/40 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lg"}`}>
                          {complete && <span aria-hidden="true" className="plan-complete-fx" />}
                          {overLimit && <span aria-hidden="true" className="plan-over-fx" />}
                          <div className="relative">
                            <button type="button" onClick={() => void openGroup(group.id)} className="block w-full cursor-pointer text-left">
                              <span className="flex items-start justify-between gap-3">
                                <span className="flex min-w-0 items-start gap-3">
                                  <span className={`community-group-icon ${complete ? "is-complete" : overLimit ? "is-over" : isSavings ? "is-savings" : "is-limit"}`} aria-hidden="true">{isSavings ? <SavingsIcon /> : <LimitIcon />}</span>
                                  <span className="min-w-0">
                                    <span className="block truncate text-base font-bold text-text">{group.name}</span>
                                    <span className="mt-0.5 block truncate text-xs text-muted">{isSavings ? "Shared savings goal" : `Group limit · ${group.category ?? "Category"}`}</span>
                                    {group.description && <span className="mt-1 line-clamp-1 block text-[11px] text-muted">{group.description}</span>}
                                  </span>
                                </span>
                                <span className={`plan-status shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold tabular-nums ${complete ? "plan-status-complete" : overLimit ? "plan-status-over" : "border-accent/25 bg-accent/10 text-accent"}`}>
                                  {complete ? <><GoalCheckIcon /> Completed</> : overLimit ? "Over limit" : `${Math.round(group.progress_percentage)}%`}
                                </span>
                              </span>
                              <span className="mt-4 flex items-end justify-between gap-3">
                                <span className="text-lg font-bold tabular-nums text-text">{amount(current)} <span className="text-xs font-medium text-muted">/ {amount(group.target_amount)}</span></span>
                                <span className="text-[11px] text-muted">{isSavings ? "saved toward goal" : "spent this month"}</span>
                              </span>
                              <span className="progress-track mt-2.5 block h-2.5 overflow-hidden rounded-full bg-surface" style={{ "--progress-fill": complete ? "var(--color-accent)" : overLimit ? "var(--color-danger)" : isSavings ? "var(--color-accent)" : "var(--color-primary)" } as CSSProperties}>
                                <span className="progress-track-fill block h-full rounded-full transition-[width] duration-500" style={{ width: `${progress}%`, background: complete ? "var(--color-accent)" : overLimit ? "var(--color-danger)" : isSavings ? "var(--color-accent)" : "var(--color-primary)" }} />
                              </span>
                            </button>
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className="community-avatar-stack shrink-0" aria-hidden="true">
                                  {group.members.slice(0, 4).map((member) => <CommunityAvatar key={member.user_id} name={`${member.first_name} ${member.last_name}`} image={member.avatar_data} frameId={member.equipped_profile_frame_id} tiny />)}
                                </span>
                                <span className="truncate text-[11px] text-muted">{group.members.length} {group.members.length === 1 ? "member" : "members"}{creator ? ` · ${creator.first_name} started it` : ""}</span>
                              </div>
                              <button type="button" onClick={() => setGroupAction({ group, action: isOwner ? "delete" : "leave" })} aria-label={`${isOwner ? "Delete" : "Leave"} ${group.name}`} className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-muted transition hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger">{isOwner ? <TrashIcon /> : <LeaveIcon />}{isOwner ? "Delete" : "Leave"}</button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {activeGroup && (
                <section className={`${panelClass} community-active-group ${activeComplete ? "shared-plan-card-complete" : activeOverLimit ? "shared-plan-card-over" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className={`community-group-icon ${activeComplete ? "is-complete" : activeOverLimit ? "is-over" : activeGroup.group_type === "savings" ? "is-savings" : "is-limit"}`} aria-hidden="true">{activeGroup.group_type === "savings" ? <SavingsIcon /> : <LimitIcon />}</span>
                      <div className="min-w-0">
                        <p className="community-eyebrow text-accent">{activeGroup.group_type === "savings" ? "Savings group" : `Monthly ${activeGroup.category ?? "spending"} limit`}</p>
                        <h2 className="mt-1 truncate text-xl font-bold text-text">{activeGroup.name}</h2>
                        <p className="mt-1 text-xs leading-5 text-muted">{activeGroup.description || `${activeGroup.members.length} members`} · Created by {activeGroup.members.find((member) => member.role === "owner")?.first_name ?? "a member"} {activeGroup.members.find((member) => member.role === "owner")?.last_name ?? ""}</p>
                      </div>
                    </div>
                    <button type="button" onClick={() => { setActiveGroup(null); closeGroupMemberProfile(); }} aria-label="Close group details" className="cursor-pointer rounded-xl border border-border px-2.5 py-2 text-xs text-muted transition hover:border-accent/40 hover:text-text">Close</button>
                  </div>

                  <div className="relative mt-4 overflow-hidden rounded-2xl border border-border/70 bg-background/50 p-4">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <p className="text-xs text-muted">{groupDetailLabel}</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-text">{amount(groupDetailTotal ?? 0)}</p>
                      </div>
                      <p className="text-right text-xs text-muted">of {amount(activeGroup.target_amount)}<br /><span className="text-sm font-bold tabular-nums text-accent">{Math.round(activeGroup.progress_percentage)}%</span></p>
                    </div>
                    <div className="progress-track mt-3 h-2.5 overflow-hidden rounded-full bg-surface" style={{ "--progress-fill": activeComplete ? "var(--color-accent)" : activeOverLimit ? "var(--color-danger)" : activeGroup.group_type === "savings" ? "var(--color-accent)" : "var(--color-primary)" } as CSSProperties}>
                      <div className="progress-track-fill h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(activeGroup.progress_percentage, 100))}%`, background: activeComplete ? "var(--color-accent)" : activeOverLimit ? "var(--color-danger)" : activeGroup.group_type === "savings" ? "var(--color-accent)" : "var(--color-primary)" }} />
                    </div>
                    {activeComplete && <p className="plan-completed-badge mt-3 inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold"><GoalCheckIcon /> Group goal completed</p>}
                    {activeOverLimit && <p className="mt-3 inline-flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-semibold text-danger">This group passed its monthly limit.</p>}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {activeGroup.members.map((member) => (
                      <button key={member.user_id} type="button" onClick={() => void openGroupMemberProfile(member.user_id)} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-border/70 bg-background/45 py-1 pl-1 pr-3 text-xs text-muted transition hover:border-accent/45 hover:bg-accent/10 hover:text-text">
                        <CommunityAvatar name={`${member.first_name} ${member.last_name}`} image={member.avatar_data} frameId={member.equipped_profile_frame_id} tiny />
                        <span>{member.first_name}</span>
                        {member.role === "owner" && <span className="text-accent" title="Group creator" aria-label="Group creator"><CrownIcon /></span>}
                        <TitleBadge titleId={member.equipped_title_id} />
                      </button>
                    ))}
                  </div>

                  {inviteableFriends.length > 0 && (
                    <form onSubmit={sendMoreGroupInvites} className="mt-4 rounded-2xl border border-border/70 bg-background/35 p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-3"><p className="text-xs font-semibold text-text">Invite more friends</p><span className="text-[10px] text-muted">They’ll need to accept</span></div>
                      <div className="themed-scrollbar flex max-h-32 flex-wrap gap-2 overflow-y-auto py-1">
                        {inviteableFriends.map((friend) => {
                          const pending = activeGroupInvites.find((invite) => invite.invited_user_id === friend.user_id && invite.status === "pending");
                          return (
                            <label key={friend.user_id} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs transition ${pending ? "border-accent/25 bg-accent/5 text-muted" : "border-border/70 bg-surface text-muted hover:border-accent/35 hover:text-text"}`}>
                              <input type="checkbox" checked={activeGroupInviteIds.includes(friend.user_id)} disabled={Boolean(pending)} onChange={(event) => setActiveGroupInviteIds((current) => event.target.checked ? [...current, friend.user_id] : current.filter((id) => id !== friend.user_id))} className="accent-[var(--color-accent)]" />
                              <CommunityAvatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} tiny />
                              <span>{friend.first_name}</span>{pending && <span className="text-[10px] text-accent">Invited</span>}
                            </label>
                          );
                        })}
                      </div>
                      <button type="submit" disabled={busy || !activeGroupInviteIds.length} className="mt-3 cursor-pointer rounded-xl border border-accent/25 bg-accent/10 px-3.5 py-2 text-xs font-semibold text-accent transition hover:-translate-y-0.5 hover:border-accent/45 hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0">Send invitation{activeGroupInviteIds.length === 1 ? "" : "s"}</button>
                    </form>
                  )}

                  {groupMemberProfile && (
                    <div className="community-profile-card mt-4">
                      <div className="flex items-start gap-3">
                        <CommunityAvatar name={`${groupMemberProfile.first_name} ${groupMemberProfile.last_name}`} image={groupMemberProfile.avatar_data} frameId={groupMemberProfile.equipped_profile_frame_id} large />
                        <div className="min-w-0 flex-1">
                          <p className="community-eyebrow text-accent">Group member</p>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-text">{groupMemberProfile.first_name} {groupMemberProfile.last_name}<TitleBadge titleId={groupMemberProfile.equipped_title_id} /></p>
                          <p className="mt-1 text-xs text-muted">{groupMemberProfile.transaction_count} transactions · {groupMemberProfile.savings_entry_count} savings entries · Saved {amount(groupMemberProfile.total_savings)} · Spent {amount(groupMemberProfile.total_spending)}</p>
                        </div>
                        <button type="button" onClick={closeGroupMemberProfile} aria-label="Close group member profile" className="cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted transition hover:border-accent/40 hover:text-text">Close</button>
                      </div>
                      <LevelMeter xp={groupMemberProfile.total_xp} />
                    </div>
                  )}

                  {activeGroup.group_type === "savings" && !activeComplete ? (
                    <form noValidate onSubmit={addGroupActivity} className="mt-4 space-y-2 border-t border-border/70 pt-4">
                      <p className="text-sm font-semibold text-text">Add to the group goal</p>
                      <div className="grid gap-2 sm:grid-cols-[0.8fr_1.2fr_auto]">
                        <label className="block text-xs font-medium text-muted">Amount <span className="text-danger">*</span><input type="number" inputMode="decimal" min="0.01" step="0.01" value={activityAmount} onChange={(event) => setActivityAmount(event.target.value)} placeholder="0.00" aria-label="Group contribution amount" className={`${inputClass} mt-1.5`} /></label>
                        <input value={activityDescription} onChange={(event) => setActivityDescription(event.target.value)} placeholder="What are you saving for?" aria-label="Group contribution description" className={inputClass} />
                        <button type="submit" disabled={busy} className="cursor-pointer rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-background transition hover:-translate-y-0.5 hover:bg-primary-hover disabled:opacity-50 disabled:hover:translate-y-0">{busy ? "Adding…" : "Add savings"}</button>
                      </div>
                    </form>
                  ) : activeGroup.group_type === "spending" ? (
                    <p className="mt-4 border-t border-border/70 pt-4 text-xs leading-5 text-muted">Expenses in <strong className="text-text">{activeGroup.category}</strong> are counted automatically from every member’s transactions for this month.</p>
                  ) : null}

                  <div className="mt-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-text">{activeGroup.group_type === "savings" ? "Savings history" : "Spending history"}</h3>
                      {activeGroup.activities.length > 0 && <span className="shared-history-count">{activeGroup.activities.length} {activeGroup.activities.length === 1 ? "entry" : "entries"}</span>}
                    </div>
                    {activeGroup.activities.length === 0 ? (
                      <p className="mt-2 rounded-xl border border-dashed border-border/70 bg-background/35 px-3 py-3 text-xs text-muted">{activeGroup.group_type === "savings" ? "No contributions yet. Add the first one above." : "No member expenses in this category this month."}</p>
                    ) : (
                      <ul className="themed-scrollbar shared-history-list mt-2.5 divide-y divide-border/50 overflow-y-auto">
                        {activeGroup.activities.map((activity) => {
                          const titleName = getRewardTitleName(activity.equipped_title_id);
                          const note = activity.description || (activity.activity_type === "contribution" ? "Saved" : "Spent");
                          return (
                            <li key={`${activity.activity_type}-${activity.user_id}-${activity.id}`} className="shared-history-row">
                              <button type="button" onClick={() => void openGroupMemberProfile(activity.user_id)} aria-label={`View ${activity.name}'s profile`} className="shrink-0 cursor-pointer rounded-full transition hover:ring-2 hover:ring-accent/50">
                                <CommunityAvatar name={activity.name} image={activity.avatar_data} frameId={activity.equipped_profile_frame_id} tiny />
                              </button>
                              <button type="button" onClick={() => void openGroupMemberProfile(activity.user_id)} className="min-w-0 flex-1 cursor-pointer text-left transition hover:text-accent">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate text-xs font-semibold text-text">{activity.name}</span>
                                  {titleName && <span className={`shared-history-title ${activity.equipped_title_id === LEVEL_TEN_TITLE_ID ? "shared-history-title-legend" : ""}`}>{titleName}</span>}
                                </span>
                                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-muted">
                                  <span className="truncate">{note}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="shrink-0">{shortDate(activity.created_at)}</span>
                                </span>
                              </button>
                              <span className={`shared-history-amount shrink-0 text-sm font-semibold tabular-nums ${activity.activity_type === "contribution" ? "text-cashflow-income" : "text-cashflow-expense"}`}>{activity.activity_type === "contribution" ? "+" : "−"}{amount(activity.amount)}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}
      </div>

      {friendToRemove && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setFriendToRemove(null); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="remove-friend-title" className="w-full max-w-md rounded-[24px] border border-border bg-surface p-6 shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-danger">Confirmation</p>
            <h2 id="remove-friend-title" className="mt-2 text-xl font-bold text-text">Remove this friend?</h2>
            <p className="mt-2 text-sm leading-6 text-muted">{friendToRemove.first_name} {friendToRemove.last_name} will no longer be able to see your friends-only profile.</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setFriendToRemove(null)} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
              <button type="button" disabled={busy} onClick={() => void confirmRemoveFriend(friendToRemove.user_id)} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Removing…" : "Yes, remove friend"}</button>
            </div>
          </section>
        </div>
      )}
      {groupAction && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setGroupAction(null); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="group-action-title" className="w-full max-w-md rounded-[24px] border border-border bg-surface p-6 shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-danger">Confirmation</p>
            <h2 id="group-action-title" className="mt-2 text-xl font-bold text-text">{groupAction.action === "delete" ? "Delete this group?" : "Leave this group?"}</h2>
            <p className="mt-2 text-sm leading-6 text-muted">{groupAction.action === "delete" ? `“${groupAction.group.name}” and its shared history will be removed for every member.` : `You will leave “${groupAction.group.name}” and lose access to its shared history.`}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setGroupAction(null)} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
              <button type="button" disabled={busy} onClick={() => void confirmGroupAction()} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Please wait…" : groupAction.action === "delete" ? "Yes, delete group" : "Yes, leave group"}</button>
            </div>
          </section>
        </div>
      )}
    </PageLayout>
  );
}

function PanelHeading({ kicker, title, description, count, tone, icon }: { kicker: string; title: string; description?: string; count?: number; tone: "accent" | "primary"; icon: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3.5">
        <span className={`community-section-icon ${tone === "primary" ? "community-section-icon-primary" : ""}`} aria-hidden="true">{icon}</span>
        <div className="min-w-0">
          <p className={`community-eyebrow ${tone === "primary" ? "text-primary" : "text-accent"}`}>{kicker}</p>
          <h2 className="mt-1 text-xl font-semibold text-text">{title}</h2>
          {description && <p className="mt-1 text-sm leading-5 text-muted">{description}</p>}
        </div>
      </div>
      {count !== undefined && <span className={`community-count ${tone === "primary" ? "community-count-primary" : ""}`}>{count}</span>}
    </div>
  );
}

function HeroStat({ label, value, icon, tone = "default" }: { label: string; value: string | number; icon: ReactNode; tone?: "default" | "accent" }) {
  return (
    <div className={`community-stat ${tone === "accent" ? "community-stat-accent" : ""}`}>
      <span className="community-stat-icon" aria-hidden="true">{icon}</span>
      <p className="mt-2 truncate text-base font-bold tabular-nums text-text">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
    </div>
  );
}

function LevelMeter({ xp }: { xp: number }) {
  const info = getLevelInfo(xp);
  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - info.progressPercent / 100);
  return (
    <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border/70 bg-background/50 p-3">
      <span className="relative flex size-11 shrink-0 items-center justify-center" role="img" aria-label={`Level ${info.level} of ${MAX_LEVEL}`}>
        <svg viewBox="0 0 44 44" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
          <circle cx="22" cy="22" r={radius} fill="none" stroke="var(--color-border)" strokeWidth="3.5" />
          <circle cx="22" cy="22" r={radius} fill="none" stroke="var(--color-accent)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} />
        </svg>
        <span className="relative text-xs font-bold tabular-nums text-text">{String(info.level).padStart(2, "0")}</span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
          <span className="truncate font-semibold text-text">Level {info.level} · {info.rank}</span>
          <span className="shrink-0 tabular-nums text-muted">{info.isMaxLevel ? "Max level" : `${info.xpIntoLevel.toLocaleString("en-US")} / ${XP_PER_LEVEL.toLocaleString("en-US")} XP`}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${info.progressPercent}%` }} />
        </div>
        <p className="mt-1 text-[10px] text-muted">{info.isMaxLevel ? "CashFlow Legend reached" : `${info.xpToNextLevel.toLocaleString("en-US")} XP to level ${info.level + 1}`}</p>
      </div>
    </div>
  );
}

function TitleBadge({ titleId }: { titleId?: string | null }) {
  const name = getRewardTitleName(titleId);
  if (!name) return null;
  if (titleId === LEVEL_TEN_TITLE_ID) {
    return <span className="legend-title-badge shrink-0" title="Level 10 exclusive title"><svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="relative z-[1] size-3"><path d="M10 1.6l2.2 5.1 5.5.5-4.2 3.6 1.3 5.4L10 13.4l-4.8 2.8 1.3-5.4L2.3 7.2l5.5-.5L10 1.6Z"/></svg><span className="legend-title-text relative z-[1]">{name}</span></span>;
  }
  return <span className="inline-flex shrink-0 rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] leading-4 font-semibold text-accent">{name}</span>;
}

function CommunityAvatar({ name, image, frameId = null, large = false, tiny = false }: { name: string; image: string | null; frameId?: string | null; large?: boolean; tiny?: boolean }) {
  const size = tiny ? "size-7 text-[10px]" : large ? "size-14 text-lg" : "size-10 text-sm";
  const isLegend = frameId === LEGEND_FRAME_ID;
  const isOrbit = frameId === ORBIT_FRAME_ID;
  const initials = name.split(" ").filter(Boolean).map((part) => part[0] ?? "").slice(0, 2).join("").toUpperCase() || "?";
  return (
    <span className={`avatar-shell relative inline-flex shrink-0 items-center justify-center ${size} ${isLegend ? "legend-avatar-shell" : isOrbit ? "orbit-avatar-shell" : ""}`}>
      {isLegend && (
        <>
          <span className="legend-avatar-ring legend-avatar-ring-one" aria-hidden="true" />
          <span className="legend-avatar-ring legend-avatar-ring-two" aria-hidden="true" />
          {Array.from({ length: 8 }, (_, index) => <span key={index} className={`legend-avatar-spark legend-avatar-spark-${index + 1}`} aria-hidden="true" />)}
        </>
      )}
      {isOrbit && (
        <>
          <span className="orbit-avatar-ring orbit-avatar-ring-one" aria-hidden="true" />
          <span className="orbit-avatar-ring orbit-avatar-ring-two" aria-hidden="true" />
          {Array.from({ length: 4 }, (_, index) => <span key={index} className={`orbit-avatar-spark orbit-avatar-spark-${index + 1}`} aria-hidden="true" />)}
        </>
      )}
      <span className={`avatar-core relative z-[1] flex size-full items-center justify-center overflow-hidden rounded-full border bg-background font-semibold text-accent ${isLegend ? "legend-avatar-core" : isOrbit ? "orbit-avatar-core" : getProfileFrameAvatarClass(frameId)}`}>
        {image ? <img src={image} alt="" className="size-full object-cover" /> : initials}
        {isLegend && <span className="legend-avatar-shine" aria-hidden="true" />}
        {isOrbit && <span className="orbit-avatar-shine" aria-hidden="true" />}
      </span>
    </span>
  );
}

function ProfileStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="community-profile-stat">
      <p className="truncate text-[10px] font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
      <p className="mt-1 truncate text-sm font-bold tabular-nums text-text">{value}</p>
    </div>
  );
}

function UsersIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><circle cx="7.5" cy="6.5" r="2.7" stroke="currentColor" strokeWidth="1.5" /><path d="M2.5 16a5 5 0 0 1 10 0M13 4.2a2.6 2.6 0 0 1 0 4.9M14.6 11.6a4.4 4.4 0 0 1 2.9 4.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

function GroupsIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><circle cx="10" cy="10" r="3.2" stroke="currentColor" strokeWidth="1.5" /><path d="M10 2.5a7.5 7.5 0 0 1 6.5 3.75M17.5 10a7.5 7.5 0 0 1-3.75 6.5M10 17.5A7.5 7.5 0 0 1 3.5 13.75M2.5 10a7.5 7.5 0 0 1 3.75-6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

function SparkIcon() {
  return <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="size-4"><path d="M10 1.6l2.2 5.1 5.5.5-4.2 3.6 1.3 5.4L10 13.4l-4.8 2.8 1.3-5.4L2.3 7.2l5.5-.5L10 1.6Z" /></svg>;
}

function SearchIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.6" /><path d="m13.2 13.2 3.3 3.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;
}

function SavingsIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><path d="M4 8.5C4 6 6.2 4 9 4s5 2 5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><circle cx="10" cy="11.5" r="4.5" stroke="currentColor" strokeWidth="1.5" /><path d="M10 9.5v4M8 11.5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><path d="M14 8.5h2.2M15.6 6.6v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

function LimitIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><path d="M10 2.6a7.4 7.4 0 1 0 0 14.8 7.4 7.4 0 0 0 0-14.8Z" stroke="currentColor" strokeWidth="1.5" /><path d="M6 14 14 6M7.4 10a2.6 2.6 0 0 0 5.2 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

function GoalCheckIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3"><path d="m4 10.5 4 4 8-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function FriendPlusIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><circle cx="7.5" cy="6.5" r="2.8" stroke="currentColor" strokeWidth="1.5" /><path d="M2.5 16a5 5 0 0 1 10 0M15.5 6.5v6m-3-3h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

function CrownIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true" className="size-3.5 fill-current"><path d="M3 15.5 2 6l4 3 4-5 4 5 4-3-1 9.5H3Zm.4 1.5h13.2v1H3.4v-1Z" /></svg>;
}

function TrashIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3.5"><path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 3v4m3-4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function LeaveIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3.5"><path d="M8 4H4v12h4m3-3 3-3-3-3m3 3H7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function CheckIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function CloseIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>;
}
