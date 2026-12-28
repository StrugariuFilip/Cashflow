import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { toast } from "sonner";

import CommunityAvatar from "../components/CommunityAvatar";
import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import ThemedSelect from "../components/ThemedSelect";
import TitleBadge from "../components/TitleBadge";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { dismissNotification } from "../lib/notifications";
import {
  getLevelInfo,
  getRewardTitleName,
  MAX_LEVEL,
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
const cardClass = "min-w-0 rounded-[22px] border border-border/70 bg-surface p-5";
const headingClass = "page-title text-lg text-text";
const countClass = "ml-1 font-sans text-xs font-normal tabular-nums text-muted";
const primaryButtonClass = "min-h-10 shrink-0 cursor-pointer rounded-xl bg-accent px-3.5 text-xs font-semibold text-white transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass = "min-h-10 shrink-0 cursor-pointer rounded-xl border border-border px-3 text-xs font-semibold text-text transition hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50";
const iconButtonClass = "inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-muted transition hover:border-accent/40 hover:text-text disabled:cursor-not-allowed disabled:opacity-50";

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
  const [creatingGroup, setCreatingGroup] = useState(false);
  const groupFormOpenerRef = useRef<HTMLButtonElement>(null);
  const activeGroupRef = useRef<HTMLElement>(null);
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
        // A failed background refresh keeps the last loaded data.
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

  const closeGroupForm = useCallback(() => {
    setCreatingGroup(false);
    groupFormOpenerRef.current?.focus();
  }, []);

  function openGroupForm(event: MouseEvent<HTMLButtonElement>) {
    groupFormOpenerRef.current = event.currentTarget;
    setCreatingGroup(true);
  }

  useEffect(() => {
    if (!creatingGroup) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !document.querySelector('[aria-modal="true"] [aria-expanded="true"]')) closeGroupForm();
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [creatingGroup, busy, closeGroupForm]);

  useEffect(() => {
    activeGroupRef.current?.scrollIntoView?.({ block: "start" });
  }, [activeGroup?.id]);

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
      setGroupName("");
      setGroupDescription("");
      setGroupTarget("");
      setGroupCategory("");
      setInviteIds([]);
      setCreatingGroup(false);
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
      closeGroupMemberProfile();
      activeGroupRef.current?.scrollIntoView?.({ block: "start" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open this group.");
    } finally {
      setBusy(false);
    }
  }

  async function inviteFriendToGroup(friendId: number) {
    if (!activeGroup) return;
    setBusy(true);
    try {
      const result = await apiRequest<{ invites_sent: number }>(`/social/groups/${activeGroup.id}/invites`, {
        method: "POST",
        body: JSON.stringify({ user_ids: [friendId] }),
      });
      const invites = await apiRequest<GroupInviteStatus[]>(`/social/groups/${activeGroup.id}/invites`);
      setActiveGroupInvites(invites);
      toast.success(result.invites_sent ? "Group invitation sent." : "That friend is already a member or has a pending invitation.");
      window.dispatchEvent(new Event("cashflow:social-updated"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send this group invitation.");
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
  const ready = !loading && !loadError;
  const activeView = activeGroup ? getGroupView(activeGroup) : null;
  const activeCreator = activeGroup?.members.find((member) => member.role === "owner");
  const currentGroups = groups.filter((group) => !getGroupView(group).complete).sort((a, b) => Number(getGroupView(b).overLimit) - Number(getGroupView(a).overLimit));
  const completedGroups = groups.filter((group) => getGroupView(group).complete);

  function renderGroupCard(group: SocialGroup) {
    const creator = group.members.find((member) => member.role === "owner");
    const isOwner = creator?.user_id === myUserId;
    const members = group.members.length === 1 && isOwner
      ? "Only you"
      : `${group.members.length} ${group.members.length === 1 ? "member" : "members"}${creator ? ` · ${isOwner ? "started by you" : `by ${creator.first_name}`}` : ""}`;
    return (
      <article key={group.id} onClick={() => void openGroup(group.id)} className="flex min-w-0 cursor-pointer flex-col rounded-[22px] border border-border/70 bg-surface p-5 transition hover:border-accent/40">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3><button type="button" className="page-title block cursor-pointer text-left text-lg leading-snug text-text shadow-none! [overflow-wrap:anywhere]">{group.name}</button></h3>
            <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted">{getGroupSubtitle(group)}</p>
          </div>
          <GroupStatus group={group} />
        </div>
        <GroupProgress group={group} />
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-4">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2.5">
              <span className="flex shrink-0 gap-3" aria-hidden="true">
                {group.members.slice(0, 4).map((member) => <CommunityAvatar key={member.user_id} name={`${member.first_name} ${member.last_name}`} image={member.avatar_data} frameId={member.equipped_profile_frame_id} tiny />)}
              </span>
              <span className="text-xs text-muted">{members}</span>
            </div>
            <button type="button" onClick={(event) => { event.stopPropagation(); setGroupAction({ group, action: isOwner ? "delete" : "leave" }); }} aria-label={`${isOwner ? "Delete" : "Leave"} ${group.name}`} className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-current/50 bg-current/5 px-3 text-xs font-semibold text-cashflow-expense transition hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">{isOwner ? <TrashIcon /> : <LeaveIcon />}{isOwner ? "Delete" : "Leave"}</button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <PageLayout
      title="Friends & groups"
      summary={ready && <>{friends.length} {friends.length === 1 ? "friend" : "friends"} · {groups.length} {groups.length === 1 ? "group" : "groups"} · <span className="font-semibold tabular-nums text-text">{amount(totalSharedSaved)}</span> saved together</>}
      actions={<button type="button" disabled={!ready} onClick={openGroupForm} className="flex-1 cursor-pointer whitespace-nowrap rounded-xl bg-accent px-4 py-[11px] text-sm font-semibold text-white transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none">+ New group</button>}
    >
      <div className="space-y-5">
        {loadError && <PageState kind="error" title="Friends are unavailable" message={loadError} />}
        {loading && <PageState kind="loading" title="Loading your community" message="Getting your friends, requests, and shared groups." />}

        {ready && requests.length > 0 && (
          <section className={cardClass}>
            <h2 className={headingClass}>Friend requests <span className={countClass}>{requests.length}</span></h2>
            <ul className="mt-2 divide-y divide-border/60">
              {requests.map((request) => (
                <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text [overflow-wrap:anywhere]">{request.name}</p>
                    <p className="mt-0.5 text-xs text-muted">Sent {shortDate(request.created_at)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, false)} aria-label={`Decline ${request.name}'s friend request`} className={secondaryButtonClass}>Decline</button>
                    <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, true)} aria-label={`Accept ${request.name}'s friend request`} className={primaryButtonClass}>Accept</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {ready && groupInvites.length > 0 && (
          <section className={cardClass}>
            <h2 className={headingClass}>Group invitations <span className={countClass}>{groupInvites.length}</span></h2>
            <ul className="mt-2 divide-y divide-border/60">
              {groupInvites.map((invite) => (
                <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text [overflow-wrap:anywhere]">{invite.group_name}</p>
                    <p className="mt-0.5 text-xs leading-5 text-muted">{invite.inviter_name} invited you to a {invite.group_type === "savings" ? "shared savings goal" : `shared ${invite.category ?? "spending"} limit`} · {amount(invite.target_amount)}</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" disabled={busy} onClick={() => void respondToGroupInvite(invite.id, false)} aria-label={`Decline the invitation to ${invite.group_name}`} className={secondaryButtonClass}>Decline</button>
                    <button type="button" disabled={busy} onClick={() => void respondToGroupInvite(invite.id, true)} className={primaryButtonClass}>Join group</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {ready && (
          <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="min-w-0 space-y-5">
              {groups.length === 0 && <p className="rounded-[22px] border border-dashed border-border bg-surface/60 px-5 py-8 text-center text-sm text-muted">Create a savings or spending group to start tracking together.</p>}
              {currentGroups.length > 0 && (
                <section>
                  <h2 className="sr-only">Active groups</h2>
                  <div className="grid gap-5 sm:grid-cols-2">
                    {currentGroups.map(renderGroupCard)}
                    {currentGroups.length % 2 === 1 && (
                      <button type="button" onClick={openGroupForm} className="group hidden min-w-0 cursor-pointer flex-col items-center justify-center rounded-[22px] border border-dashed border-muted/60 p-5 text-center transition hover:border-accent sm:flex">
                        <span className="grid size-12 place-items-center rounded-full border border-muted/60 text-muted transition group-hover:border-accent group-hover:text-accent"><PlusIcon /></span>
                        <span className="mt-3 text-sm font-semibold text-text">New group</span>
                        <span className="mt-1 text-xs text-muted">Save together with friends</span>
                      </button>
                    )}
                  </div>
                </section>
              )}
              {completedGroups.length > 0 && (
                <section>
                  <h2 className={`${headingClass} mb-3`}>Completed <span className={countClass}>{completedGroups.length}</span></h2>
                  <div className="grid gap-5 sm:grid-cols-2">{completedGroups.map(renderGroupCard)}</div>
                </section>
              )}

              {activeGroup && activeView && (
                <section ref={activeGroupRef} aria-label={`${activeGroup.name} details`} className={`${cardClass} scroll-mt-4`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="page-title text-2xl leading-tight text-text [overflow-wrap:anywhere]">{activeGroup.name}</h2>
                      <p className="mt-1 text-xs leading-5 text-muted">{getGroupSubtitle(activeGroup)} · Created by {activeCreator ? `${activeCreator.first_name} ${activeCreator.last_name}` : "a member"}</p>
                    </div>
                    <button type="button" onClick={() => { setActiveGroup(null); closeGroupMemberProfile(); }} aria-label="Close group details" className={iconButtonClass}><CloseIcon /></button>
                  </div>

                  <GroupProgress group={activeGroup} showStatus />

                  <div className="mt-5 border-t border-border/70 pt-4">
                    <h3 className="text-sm font-semibold text-text">Members</h3>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                      {activeGroup.members.map((member) => (
                        <button key={member.user_id} type="button" onClick={() => void openGroupMemberProfile(member.user_id)} aria-label={`View ${member.first_name} ${member.last_name}'s profile`} className="inline-flex min-h-11 cursor-pointer items-center gap-3.5 rounded-xl text-sm text-text shadow-none! transition hover:text-accent">
                          <CommunityAvatar name={`${member.first_name} ${member.last_name}`} image={member.avatar_data} frameId={member.equipped_profile_frame_id} tiny />
                          <span>{member.first_name}</span>
                          {member.role === "owner" && <span className="text-accent" title="Group creator"><CrownIcon /></span>}
                          <TitleBadge titleId={member.equipped_title_id} />
                        </button>
                      ))}
                    </div>
                  </div>

                  {groupMemberProfile && <ProfileDetails profile={groupMemberProfile} closeLabel="Close group member profile" onClose={closeGroupMemberProfile} />}

                  {inviteableFriends.length > 0 && (
                    <div className="mt-5 border-t border-border/70 pt-4">
                      <h3 className="text-sm font-semibold text-text">Invite more friends</h3>
                      <p className="mt-0.5 text-xs text-muted">They’ll need to accept.</p>
                      <ul className="themed-scrollbar mt-1 max-h-40 max-w-[420px] overflow-y-auto py-1.5">
                        {inviteableFriends.map((friend) => {
                          const pending = activeGroupInvites.some((invite) => invite.invited_user_id === friend.user_id && invite.status === "pending");
                          return (
                            <li key={friend.user_id} className="flex min-h-11 items-center gap-4 px-2 text-sm text-text">
                              <CommunityAvatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} tiny />
                              <span className="min-w-0 flex-1 truncate">{friend.first_name} {friend.last_name}</span>
                              {pending ? <span className="shrink-0 px-3 text-xs text-muted">Invited</span> : (
                                <button type="button" disabled={busy} onClick={() => void inviteFriendToGroup(friend.user_id)} aria-label={`Invite ${friend.first_name} ${friend.last_name}`} className={`${secondaryButtonClass} min-h-8!`}>Invite</button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {activeGroup.group_type === "savings" && !activeView.complete ? (
                    <form noValidate onSubmit={addGroupActivity} className="mt-5 border-t border-border/70 pt-4">
                      <h3 className="text-sm font-semibold text-text">Add to the group goal</h3>
                      <div className="mt-2 grid items-end gap-3 sm:grid-cols-[0.8fr_1.2fr_auto]">
                        <label className="block text-xs font-medium text-muted">Amount <span className="text-danger">*</span><input type="number" inputMode="decimal" min="0.01" step="0.01" value={activityAmount} onChange={(event) => setActivityAmount(event.target.value)} placeholder="0.00" aria-label="Group contribution amount" className={`${inputClass} mt-1.5`} /></label>
                        <label className="block text-xs font-medium text-muted">Note<input value={activityDescription} onChange={(event) => setActivityDescription(event.target.value)} placeholder="What are you saving for?" aria-label="Group contribution description" className={`${inputClass} mt-1.5`} /></label>
                        <button type="submit" disabled={busy} className="cursor-pointer rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Adding…" : "Add savings"}</button>
                      </div>
                    </form>
                  ) : activeGroup.group_type === "spending" ? (
                    <p className="mt-5 border-t border-border/70 pt-4 text-xs leading-5 text-muted">Expenses in <strong className="text-text">{activeGroup.category}</strong> are counted automatically from every member’s transactions for this month.</p>
                  ) : null}

                  <div className="mt-5 border-t border-border/70 pt-4">
                    <h3 className="text-sm font-semibold text-text">{activeGroup.group_type === "savings" ? "Savings history" : "Spending history"} {activeGroup.activities.length > 0 && <span className={countClass}>{activeGroup.activities.length}</span>}</h3>
                    {activeGroup.activities.length === 0 ? (
                      <p className="mt-2 text-xs leading-5 text-muted">{activeGroup.group_type === "savings" ? "No contributions yet. Add the first one above." : "No member expenses in this category this month."}</p>
                    ) : (
                      <ul className="themed-scrollbar -mx-2 mt-2 max-h-72 divide-y divide-border/60 overflow-y-auto px-2.5">
                        {activeGroup.activities.map((activity) => (
                          <li key={`${activity.activity_type}-${activity.user_id}-${activity.id}`} className="flex items-center gap-3 py-3">
                            <button type="button" onClick={() => void openGroupMemberProfile(activity.user_id)} aria-label={`View ${activity.name}'s profile`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 rounded-xl text-left shadow-none!">
                              <CommunityAvatar name={activity.name} image={activity.avatar_data} frameId={activity.equipped_profile_frame_id} tiny />
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-text">{activity.name}<TitleBadge titleId={activity.equipped_title_id} /></span>
                                <span className="mt-0.5 block text-xs leading-5 text-muted [overflow-wrap:anywhere]">{activity.description || (activity.activity_type === "contribution" ? "Saved" : "Spent")} · {shortDate(activity.created_at)}</span>
                              </span>
                            </button>
                            <span className={`shrink-0 text-sm font-semibold tabular-nums ${activity.activity_type === "contribution" ? "text-cashflow-income" : "text-cashflow-expense"}`}>{activity.activity_type === "contribution" ? "+" : "−"}{amount(activity.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              )}
            </div>

            <section className={cardClass}>
              <h2 className={headingClass}>Friends</h2>
              <input value={searchText} onChange={(event) => setSearchText(event.target.value)} minLength={2} placeholder="Add a friend by name" aria-label="Add a friend by name" aria-controls="friend-search-results" aria-expanded={searchResults.length > 0} role="combobox" aria-autocomplete="list" className={`${inputClass} mt-3`} />
              {searching && <p role="status" className="mt-3 text-xs text-muted">Looking for matching names…</p>}
              {searchResults.length > 0 && (
                <div id="friend-search-results" role="listbox" aria-label="People matching your search" aria-busy={searching} className="themed-scrollbar -mx-2 mt-2 max-h-80 divide-y divide-border/60 overflow-y-auto px-2">
                  {searchResults.map((result) => {
                    const request = result.relationship === "incoming" ? requests.find((item) => item.user_id === result.user_id) : undefined;
                    const status = result.relationship === "friends" ? "Already friends" : result.relationship === "incoming" ? "Sent you a request" : result.relationship === "outgoing" ? "Request sent" : "";
                    return (
                      <div key={result.user_id} className="flex items-center gap-3.5 py-3">
                        <CommunityAvatar name={result.name} image={result.avatar_data} frameId={result.equipped_profile_frame_id} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-text [overflow-wrap:anywhere]">{result.name}</p>
                          <TitleBadge titleId={result.equipped_title_id} />
                          {status && <p className="mt-0.5 text-xs text-muted">{status}</p>}
                        </div>
                        {result.relationship === "none" && <button type="button" disabled={busy || searching} onClick={() => void sendRequest(result.user_id)} aria-label={`Add friend ${result.name}`} className={primaryButtonClass}>Add</button>}
                        {request && <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, true)} aria-label={`Accept request from ${result.name}`} className={primaryButtonClass}>Accept</button>}
                      </div>
                    );
                  })}
                </div>
              )}
              {searchCompleted && !searching && searchResults.length === 0 && <p role="status" className="mt-3 text-xs text-muted">No people found for that name.</p>}

              {friends.length === 0 ? (
                <p className="mt-4 border-t border-border/70 pt-4 text-sm leading-6 text-muted">Your friends will appear here after they accept your request.</p>
              ) : (
                <ul className="mt-4 divide-y divide-border/60 border-t border-border/70">
                  {friends.map((friend) => (
                    <li key={friend.user_id} className="flex items-center gap-3.5 py-3">
                      <CommunityAvatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-text [overflow-wrap:anywhere]">{friend.first_name} {friend.last_name}</p>
                        {getRewardTitleName(friend.equipped_title_id) ? <TitleBadge titleId={friend.equipped_title_id} /> : <p className="mt-0.5 text-xs text-muted">Friends since {shortDate(friend.since)}</p>}
                      </div>
                      <div className="-ml-1.5 flex shrink-0 gap-1">
                        <button type="button" disabled={busy} onClick={() => void openFriendProfile(friend.user_id)} aria-label={`View profile of ${friend.first_name} ${friend.last_name}`} className={secondaryButtonClass}>Profile</button>
                        <button type="button" disabled={busy} onClick={() => removeFriend(friend.user_id)} aria-label={`Remove ${friend.first_name} ${friend.last_name}`} title="Remove friend" className={`${iconButtonClass} hover:border-danger/40 hover:text-danger`}><CloseIcon /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {friendProfile && <ProfileDetails profile={friendProfile} closeLabel="Close friend profile" onClose={closeFriendProfile} />}
              <p className="mt-3 border-t border-border/70 pt-4 text-xs leading-5 text-muted">Friends can see your total saved and spent. Your email stays private.</p>
            </section>
          </div>
        )}
      </div>

      {creatingGroup && (
        <div role="presentation" className="fixed inset-0 z-[200] flex justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="create-group-title" className="my-auto w-full max-w-xl rounded-[26px] border border-border bg-surface p-5 shadow-2xl sm:p-7">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="create-group-title" className="text-xl font-bold text-text">Create a group</h2>
                <p className="mt-1.5 text-sm leading-6 text-muted">Invited friends can accept or decline before joining.</p>
              </div>
              <button type="button" disabled={busy} onClick={closeGroupForm} aria-label="Close dialog" className={iconButtonClass}><CloseIcon /></button>
            </div>
            <form noValidate onSubmit={createGroup} className="space-y-4">
              <label className="block text-xs font-medium text-muted">Group name <span className="text-danger">*</span><input autoFocus maxLength={80} value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="e.g. Summer trip" aria-label="Group name" className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-xs font-medium text-muted">Description (optional)<input maxLength={240} value={groupDescription} onChange={(event) => setGroupDescription(event.target.value)} aria-label="Group description" className={`${inputClass} mt-1.5`} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><p className="mb-1.5 text-xs font-medium text-muted">Plan type</p><ThemedSelect id="shared-plan-type" value={groupType} ariaLabel="Group plan type" placeholder="Choose a plan" options={[{ value: "savings", label: "Savings goal" }, { value: "spending", label: "Monthly spending limit" }]} onChange={(value) => setGroupType(value as "savings" | "spending")} /></div>
                <label className="block text-xs font-medium text-muted">{groupType === "savings" ? "Savings target" : "Monthly limit"} <span className="text-danger">*</span><input type="number" min="0.01" step="0.01" value={groupTarget} onChange={(event) => setGroupTarget(event.target.value)} placeholder="0.00" aria-label={groupType === "savings" ? "Savings target" : "Monthly spending limit"} className={`${inputClass} mt-1.5`} /></label>
              </div>
              {groupType === "spending" && <div><p className="mb-1.5 text-xs font-medium text-muted">Category <span className="text-danger">*</span></p><ThemedSelect id="shared-limit-category" value={groupCategory} ariaLabel="Shared spending category" placeholder="Choose a spending category" options={["Home", "Food", "Transport", "Personal", "Leisure", "Other"].map((value) => ({ value, label: value }))} onChange={setGroupCategory} /></div>}
              <div>
                <p className="text-xs font-medium text-muted">Invite friends{inviteIds.length > 0 && ` · ${inviteIds.length} selected`}</p>
                {friends.length === 0 ? <p className="mt-1.5 text-sm text-muted">Add a friend first to invite them.</p> : (
                  <div className="themed-scrollbar -mx-1.5 grid max-h-40 gap-2 overflow-y-auto p-1.5">
                    {friends.map((friend) => <FriendCheckbox key={friend.user_id} friend={friend} checked={inviteIds.includes(friend.user_id)} onChange={(checked) => setInviteIds((current) => checked ? [...current, friend.user_id] : current.filter((id) => id !== friend.user_id))} />)}
                  </div>
                )}
              </div>
              <button type="submit" disabled={busy || (groupType === "spending" && !groupCategory)} className="w-full cursor-pointer rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Creating…" : "Create shared group"}</button>
            </form>
          </section>
        </div>
      )}
      {friendToRemove && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setFriendToRemove(null); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="remove-friend-title" className="w-full max-w-md rounded-[24px] border border-border bg-surface p-6 shadow-2xl">
            <h2 id="remove-friend-title" className="text-xl font-bold text-text">Remove this friend?</h2>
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
            <h2 id="group-action-title" className="text-xl font-bold text-text">{groupAction.action === "delete" ? "Delete this group?" : "Leave this group?"}</h2>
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

function getGroupView(group: SocialGroup) {
  const isSavings = group.group_type === "savings";
  const current = Number(isSavings ? group.total_contributed : group.current_period_spending);
  const target = Number(group.target_amount);
  const complete = isSavings && current >= target;
  const overLimit = !isSavings && current > target;
  const difference = amount(Math.abs(target - current));
  const note = complete ? "Goal reached" : overLimit ? `${difference} over this month` : isSavings ? `${difference} to go` : `${difference} left this month`;
  return { current, complete, overLimit, note };
}

function getGroupSubtitle(group: SocialGroup) {
  return [group.group_type === "savings" ? "Savings" : "Monthly limit", group.category, group.description].filter(Boolean).join(" · ");
}

function GroupStatus({ group }: { group: SocialGroup }) {
  const { complete, overLimit } = getGroupView(group);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 pt-1 text-xs font-semibold tabular-nums ${complete ? "text-accent" : overLimit ? "text-cashflow-expense" : "text-muted"}`}>
      {complete ? <><CheckIcon /> Reached</> : overLimit ? "Over limit" : `${Math.floor(group.progress_percentage)}%`}
    </span>
  );
}

function GroupProgress({ group, showStatus = false }: { group: SocialGroup; showStatus?: boolean }) {
  const { current, overLimit, note } = getGroupView(group);
  const progress = Math.max(0, Math.min(group.progress_percentage, 100));
  return (
    <div className="mt-3">
      <div className="flex items-end justify-between gap-3">
        <p className="min-w-0 text-sm tabular-nums text-muted [overflow-wrap:anywhere]"><span className={`text-2xl font-bold ${overLimit ? "text-cashflow-expense" : "text-text"}`}>{amount(current)}</span> of {amount(group.target_amount)}</p>
        {showStatus && <GroupStatus group={group} />}
      </div>
      <div role="progressbar" aria-label={`${group.name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(progress)} aria-valuetext={note} className="mt-2.5 h-2 overflow-hidden rounded-full bg-border/60">
        <div className={`h-full rounded-full transition-[width] duration-500 ${overLimit ? "bg-cashflow-expense" : "bg-accent"}`} style={{ width: `${progress}%` }} />
      </div>
      <p className="mt-2 text-xs tabular-nums text-muted">{note}</p>
    </div>
  );
}

function FriendCheckbox({ friend, checked, onChange }: { friend: Friend; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={`relative flex min-h-12 min-w-0 items-center gap-3 rounded-xl border px-3 text-sm text-text transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--gold-text,var(--color-accent))] ${checked ? "accent-mark border-[var(--gold-text,var(--color-accent))] bg-accent/10 hover:bg-accent/15" : "border-border/70 hover:border-accent/40 hover:bg-background"}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="absolute inset-0 z-[2] size-full cursor-pointer scroll-my-2 opacity-0" />
      <CommunityAvatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} tiny />
      <span className="min-w-0 flex-1 truncate">{friend.first_name} {friend.last_name}</span>
      <span aria-hidden="true" className={`grid size-[22px] shrink-0 place-items-center rounded-full border transition ${checked ? "border-[var(--gold-text,var(--color-accent))] bg-accent text-white" : "border-muted/60"}`}>{checked && <CheckIcon />}</span>
    </label>
  );
}

function ProfileDetails({ profile, closeLabel, onClose }: { profile: FriendProfile; closeLabel: string; onClose: () => void }) {
  const stats = [
    ["Transactions", profile.transaction_count.toLocaleString("en-US")],
    ["Savings entries", profile.savings_entry_count.toLocaleString("en-US")],
    ["Saved all time", amount(profile.total_savings)],
    ["Spent all time", amount(profile.total_spending)],
  ];
  return (
    <div className="mt-4 border-t border-border/70 pt-4">
      <div className="flex items-start gap-4">
        <CommunityAvatar name={`${profile.first_name} ${profile.last_name}`} image={profile.avatar_data} frameId={profile.equipped_profile_frame_id} large />
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-text [overflow-wrap:anywhere]">{profile.first_name} {profile.last_name}</h3>
          <TitleBadge titleId={profile.equipped_title_id} />
          <p className="mt-0.5 text-xs text-muted">{profile.total_xp.toLocaleString("en-US")} lifetime XP</p>
        </div>
        <button type="button" onClick={onClose} aria-label={closeLabel} className={iconButtonClass}><CloseIcon /></button>
      </div>
      <LevelMeter xp={profile.total_xp} />
      <dl className="mt-3 divide-y divide-border/60 text-sm">
        {stats.map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-2"><dt className="text-muted">{label}</dt><dd className="font-semibold tabular-nums text-text">{value}</dd></div>)}
      </dl>
    </div>
  );
}

function LevelMeter({ xp }: { xp: number }) {
  const info = getLevelInfo(xp);
  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - info.progressPercent / 100);
  return (
    <div className="mt-4 flex items-center gap-3">
      <span className="relative flex size-11 shrink-0 items-center justify-center" role="img" aria-label={`Level ${info.level} of ${MAX_LEVEL}`}>
        <svg viewBox="0 0 44 44" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
          <circle cx="22" cy="22" r={radius} fill="none" stroke="var(--color-border)" strokeWidth="3.5" />
          <circle className="accent-mark" cx="22" cy="22" r={radius} fill="none" stroke="var(--color-accent)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} />
        </svg>
        <span className="relative text-xs font-bold tabular-nums text-text">{String(info.level).padStart(2, "0")}</span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
          <span className="truncate font-semibold text-text">Level {info.level} · {info.rank}</span>
          <span className="shrink-0 tabular-nums text-muted">{info.isMaxLevel ? "Max level" : `${info.xpIntoLevel.toLocaleString("en-US")} / ${XP_PER_LEVEL.toLocaleString("en-US")} XP`}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border/60">
          <div className="accent-mark h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${info.progressPercent}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">{info.isMaxLevel ? "CashFlow Legend reached" : `${info.xpToNextLevel.toLocaleString("en-US")} XP to level ${info.level + 1}`}</p>
      </div>
    </div>
  );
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

function PlusIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-6"><path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>;
}

function CloseIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>;
}
