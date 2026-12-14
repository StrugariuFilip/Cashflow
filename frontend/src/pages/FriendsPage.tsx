import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import ThemedSelect from "../components/ThemedSelect";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { dismissNotification } from "../lib/notifications";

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
const panelClass = "rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-6";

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
    const activeGroupId = activeGroup?.id;
    const refreshSocialData = () => {
      void (async () => {
        await refresh();
        if (!activeGroupId) return;
        const [group, invites] = await Promise.all([
          apiRequest<SocialGroupDetail>(`/social/groups/${activeGroupId}`),
          apiRequest<GroupInviteStatus[]>(`/social/groups/${activeGroupId}/invites`),
        ]);
        setActiveGroup(group);
        setActiveGroupInvites(invites);
      })().catch(() => undefined);
    };
    window.addEventListener("cashflow:social-updated", refreshSocialData);
    return () => window.removeEventListener("cashflow:social-updated", refreshSocialData);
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
      setFriendProfile(await apiRequest<FriendProfile>(`/social/friends/${friendId}/profile`));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load this profile.");
    } finally {
      setBusy(false);
    }
  }

  async function openGroupMemberProfile(friendId: number) {
    setBusy(true);
    try {
      setGroupMemberProfile(await apiRequest<FriendProfile>(`/social/friends/${friendId}/profile`));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load this profile.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFriend(friendId: number) {
    const friend = friends.find((item) => item.user_id === friendId);
    if (friend) setFriendToRemove(friend);
  }

  async function confirmRemoveFriend(friendId: number) {
    setBusy(true);
    try {
      await apiRequest<void>(`/social/friends/${friendId}`, { method: "DELETE" });
      setFriendProfile((current) => current?.user_id === friendId ? null : current);
      setFriendToRemove(null);
      toast.success("Friend removed.");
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
      setGroupMemberProfile(null);
      toast.success(action === "delete" ? "Group deleted." : "You left the group.");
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
    if (!activityAmount || Number(activityAmount) <= 0) { toast.error("Enter an amount greater than zero."); return; }
    setBusy(true);
    try {
      setActiveGroup(await apiRequest<SocialGroupDetail>(`/social/groups/${activeGroup.id}/activities`, {
        method: "POST",
        body: JSON.stringify({ amount: activityAmount, description: activityDescription || null }),
      }));
      setActivityAmount("");
      setActivityDescription("");
      toast.success(activeGroup.group_type === "savings" ? "Contribution recorded." : "Group spending recorded.");
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record this activity.");
    } finally {
      setBusy(false);
    }
  }

  const groupTotal = activeGroup?.group_type === "savings" ? activeGroup.total_contributed : activeGroup?.current_period_spending;
  const groupProgressLabel = activeGroup?.group_type === "savings" ? "saved toward goal" : "spent this month";
  const myUserId = currentUserId();

  return (
    <PageLayout>
      <div className="social-community">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-accent">CashFlow community</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-text">Friends & groups</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted">Connect with people you trust, then plan a shared savings goal or monthly spending limit.</p>
        </div>
        <div className="flex gap-2 text-xs text-muted">
          <span className="rounded-full border border-border bg-surface px-3 py-1.5">{friends.length} friends</span>
          <span className="rounded-full border border-border bg-surface px-3 py-1.5">{groups.length} groups</span>
        </div>
      </header>

      {loadError && <PageState kind="error" title="Friends are unavailable" message={loadError} />}
      {loading && <PageState kind="loading" title="Loading your community" message="Getting your friends, requests, and shared groups." />}

      {!loading && !loadError && requests.length > 0 && <section className={`${panelClass} mb-5 border-primary/25`}>
        <div className="mb-3 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Incoming</p><h2 className="mt-1 text-lg font-semibold text-text">Friend requests</h2></div><span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{requests.length}</span></div>
        <div className="divide-y divide-border/70">{requests.map((request) => <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><p className="text-sm font-semibold text-text">{request.name}</p><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, false)} aria-label={`Decline ${request.name}'s friend request`} className="flex size-9 cursor-pointer items-center justify-center rounded-xl border border-danger/25 bg-danger/8 text-danger transition hover:border-danger/50 hover:bg-danger/15 disabled:cursor-not-allowed disabled:opacity-50"><CloseIcon /></button><button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, true)} aria-label={`Accept ${request.name}'s friend request`} className="flex size-9 cursor-pointer items-center justify-center rounded-xl border border-income/25 bg-income/10 text-income transition hover:border-income/50 hover:bg-income/15 disabled:cursor-not-allowed disabled:opacity-50"><CheckIcon /></button></div></div>)}</div>
      </section>}

      {!loading && !loadError && groupInvites.length > 0 && <section className={`${panelClass} mb-5 border-accent/30`}>
        <div className="mb-3 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">You’re invited</p><h2 className="mt-1 text-lg font-semibold text-text">Group invitations</h2></div><span className="rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent">{groupInvites.length}</span></div>
        <div className="divide-y divide-border/70">{groupInvites.map((invite) => <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-text">{invite.group_name}</p><p className="mt-1 text-xs text-muted">{invite.inviter_name} invited you to a {invite.group_type === "savings" ? "shared savings goal" : `shared ${invite.category ?? "spending"} limit`} · {amount(invite.target_amount)}</p></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void respondToGroupInvite(invite.id, false)} className="cursor-pointer rounded-lg border border-border px-3 py-2 text-xs font-semibold text-muted transition hover:border-danger/40 hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50">Decline</button><button type="button" disabled={busy} onClick={() => void respondToGroupInvite(invite.id, true)} className="cursor-pointer rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-background transition hover:-translate-y-0.5 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">Join group</button></div></div>)}</div>
      </section>}

      {!loading && !loadError && <div className="social-community-grid grid min-w-0 items-start gap-5 xl:grid-cols-2">
        <div className="contents">
          <section className={`${panelClass} xl:col-start-1 xl:row-start-1`}>
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Find your people</p>
              <h2 className="mt-1 text-xl font-semibold text-text">Add friends</h2>
              <p className="mt-1 text-sm text-muted">Search by first or last name. Email and financial records stay private.</p>
            </div>
            <div>
              <input value={searchText} onChange={(event) => setSearchText(event.target.value)} minLength={2} placeholder="Start typing a name…" aria-label="Search people by name" aria-controls="friend-search-results" aria-expanded={searchResults.length > 0} role="combobox" aria-autocomplete="list" className={inputClass} />
            </div>
            {searching && <p className="mt-3 text-xs text-muted">Looking for matching names…</p>}
            {searchResults.length > 0 && <div id="friend-search-results" role="listbox" aria-label="People matching your search" aria-busy={searching} className="mt-4 divide-y divide-border/70 rounded-2xl border border-border/70 px-4">
              {searchResults.map((result) => <div key={result.user_id} className="social-search-result flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3"><Avatar name={result.name} image={result.avatar_data} frameId={result.equipped_profile_frame_id} /><div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-1"><span className="truncate text-sm font-semibold leading-5 text-text">{result.name}</span>{result.equipped_title_id === "steady-builder" && <span className="inline-flex shrink-0 rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-[10px] leading-4 font-semibold text-accent">Steady Builder</span>}<p className="w-full text-xs leading-5 text-muted">{result.relationship === "friends" ? "Already friends" : result.relationship === "incoming" ? "They sent you a request" : result.relationship === "outgoing" ? "Request sent" : "Profile details are private until they accept"}</p></div></div>
                {result.relationship === "none" && <button type="button" disabled={busy || searching} onClick={() => void sendRequest(result.user_id)} className="shrink-0 rounded-lg border border-accent/35 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent transition hover:bg-accent/15 disabled:opacity-50">Add friend</button>}
                {result.relationship === "incoming" && (() => {
                  const request = requests.find((item) => item.user_id === result.user_id);
                  return request ? <button type="button" disabled={busy} onClick={() => void respondToRequest(request.id, true)} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-background transition hover:bg-primary-hover disabled:opacity-50">Accept request</button> : <span className="shrink-0 text-xs font-medium text-muted">Incoming request</span>;
                })()}
              </div>)}
            </div>}
            {searchCompleted && !searching && searchResults.length === 0 && <p className="mt-4 text-sm text-muted">No people found for that name.</p>}
          </section>

          <section className={`${panelClass} xl:col-start-2 xl:row-start-1`}>
            <div className="mb-3 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Your circle</p><h2 className="mt-1 text-lg font-semibold text-text">Friends</h2></div><span className="text-xs text-muted">{friends.length} accepted</span></div>
            {friends.length === 0 ? <p className="rounded-2xl border border-dashed border-border p-5 text-sm text-muted">Your friends will appear here after they accept your request.</p> : <div className="divide-y divide-border/70">
              {friends.map((friend) => <div key={friend.user_id} className="flex items-start gap-3 overflow-visible py-3.5">
                <Avatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} />
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-semibold text-text">{friend.first_name} {friend.last_name}</span>{friend.equipped_title_id === "steady-builder" && <span className="inline-flex rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-[10px] leading-4 font-semibold text-accent">Steady Builder</span>}</div>
                <button type="button" disabled={busy} onClick={() => void openFriendProfile(friend.user_id)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-muted transition hover:border-accent/40 hover:text-accent disabled:opacity-50">View profile</button>
                <button type="button" disabled={busy} onClick={() => void removeFriend(friend.user_id)} aria-label={`Remove ${friend.first_name} ${friend.last_name}`} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted transition hover:border-danger/40 hover:text-danger disabled:opacity-50">Remove</button>
              </div>)}
            </div>}
            {friendProfile && <div className="mt-5 overflow-hidden rounded-[22px] border border-accent/25 bg-background/45">
              <div className="flex items-center gap-3 border-b border-border/70 bg-accent/5 p-4">
                <Avatar name={`${friendProfile.first_name} ${friendProfile.last_name}`} image={friendProfile.avatar_data} frameId={friendProfile.equipped_profile_frame_id} large />
                <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-accent">Private account · visible to friends</p><h3 className="mt-1 truncate text-base font-semibold text-text">{friendProfile.first_name} {friendProfile.last_name}{friendProfile.equipped_title_id === "steady-builder" && <span className="ml-2 rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">Steady Builder</span>}</h3><p className="mt-1 text-xs text-muted">{friendProfile.total_xp.toLocaleString("en-US")} XP</p></div>
                <button type="button" onClick={() => setFriendProfile(null)} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted hover:text-text">Close</button>
              </div>
              <div className="grid grid-cols-2 gap-px bg-border/60 sm:grid-cols-4">
                <ProfileStat label="Transactions" value={friendProfile.transaction_count.toLocaleString("en-US")} />
                <ProfileStat label="Savings entries" value={friendProfile.savings_entry_count.toLocaleString("en-US")} />
                <ProfileStat label="Saved all time" value={amount(friendProfile.total_savings)} />
                <ProfileStat label="Spent all time" value={amount(friendProfile.total_spending)} />
              </div>
            </div>}
          </section>
        </div>

        <div className="contents">
          <section className={`${panelClass} xl:col-start-1 xl:row-start-2`}>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Make a plan together</p>
            <h2 className="mt-1 text-xl font-semibold text-text">Create a group</h2>
            <p className="mt-1 text-sm leading-5 text-muted">Invite accepted friends to a shared savings goal or monthly spending limit. They can accept or decline before joining.</p>
            <form noValidate onSubmit={createGroup} className="mt-5 space-y-3">
              <label className="block text-xs font-medium text-muted">Group name <span className="text-danger">*</span><input maxLength={80} value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="e.g. Summer trip" aria-label="Group name" className={`${inputClass} mt-1.5`} /></label>
              <input maxLength={240} value={groupDescription} onChange={(event) => setGroupDescription(event.target.value)} placeholder="Description (optional)" aria-label="Group description" className={inputClass} />
              <div className="grid gap-3 sm:grid-cols-2">
                <ThemedSelect id="shared-plan-type" value={groupType} ariaLabel="Group plan type" placeholder="Choose a plan" options={[{ value: "savings", label: "Savings goal" }, { value: "spending", label: "Monthly spending limit" }]} onChange={(value) => setGroupType(value as "savings" | "spending")} />
                <label className="block text-xs font-medium text-muted">{groupType === "savings" ? "Savings target" : "Monthly limit"} <span className="text-danger">*</span><input type="number" min="0.01" step="0.01" value={groupTarget} onChange={(event) => setGroupTarget(event.target.value)} placeholder="0.00" aria-label={groupType === "savings" ? "Savings target" : "Monthly spending limit"} className={`${inputClass} mt-1.5`} /></label>
              </div>
              {groupType === "spending" && <div><p className="mb-1.5 text-xs font-medium text-muted">Category <span className="text-danger">*</span></p><ThemedSelect id="shared-limit-category" value={groupCategory} ariaLabel="Shared spending category" placeholder="Choose a spending category" options={["Home", "Food", "Transport", "Personal", "Leisure", "Other"].map((value) => ({ value, label: value }))} onChange={setGroupCategory} /></div>}
              <div className="rounded-2xl border border-border/70 bg-background/45 p-3">
                <p className="mb-2 text-xs font-semibold text-text">Invite friends</p>
                {friends.length === 0 ? <p className="text-xs text-muted">Add a friend first to invite them.</p> : <div className="max-h-36 space-y-1 overflow-y-auto">
                  {friends.map((friend) => <label key={friend.user_id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted hover:bg-surface hover:text-text"><input type="checkbox" checked={inviteIds.includes(friend.user_id)} onChange={(event) => setInviteIds((current) => event.target.checked ? [...current, friend.user_id] : current.filter((id) => id !== friend.user_id))} className="accent-[var(--color-accent)]" />{friend.first_name} {friend.last_name}</label>)}
                </div>}
              </div>
              <button type="submit" disabled={busy || (groupType === "spending" && !groupCategory)} className="w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">Create shared group</button>
            </form>
          </section>

          <section className={`${panelClass} xl:col-start-2 xl:row-start-2`}>
            <div className="mb-3 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Shared plans</p><h2 className="mt-1 text-lg font-semibold text-text">Your groups</h2></div><span className="text-xs text-muted">{groups.length} total</span></div>
            {groups.length === 0 ? <p className="rounded-2xl border border-dashed border-border p-5 text-sm text-muted">Create a savings or spending group to start tracking together.</p> : <div className="space-y-2">
              {groups.map((group) => {
                const current = group.group_type === "savings" ? group.total_contributed : group.current_period_spending;
                const overLimit = group.group_type === "spending" && Number(current) > Number(group.target_amount);
                const creator = group.members.find((member) => member.role === "owner");
                const isOwner = group.members.some((member) => member.user_id === myUserId && member.role === "owner");
                return <article key={group.id} className="overflow-hidden rounded-2xl border border-border/70 bg-background/40 transition hover:border-accent/35">
                  <button type="button" onClick={() => void openGroup(group.id)} className="w-full p-4 text-left transition hover:bg-accent/5">
                    <span className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="block truncate font-semibold text-text">{group.name}</span><span className="mt-1 block text-xs text-muted">{group.group_type === "savings" ? "Shared savings goal" : `Group limit · ${group.category ?? "Category"}`} · {group.members.length} members</span><span className="mt-1 block text-[11px] text-muted">Created by {creator ? `${creator.first_name} ${creator.last_name}` : "a group member"}</span></span><span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${overLimit ? "border-danger/30 bg-danger/10 text-danger" : "border-accent/25 bg-accent/10 text-accent"}`}>{overLimit ? "Over limit" : `${group.progress_percentage}%`}</span></span>
                    <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-surface"><span className={`block h-full rounded-full ${group.group_type === "savings" ? "bg-primary" : "bg-accent"}`} style={{ width: `${group.progress_percentage}%` }} /></span>
                    <span className="mt-2 block text-xs tabular-nums text-muted">{amount(current)} / {amount(group.target_amount)}</span>
                  </button>
                  <div className="flex items-center justify-between gap-3 border-t border-border/60 px-4 py-2.5"><span className="text-[11px] text-muted">{isOwner ? "Group creator" : "Group member"}</span><button type="button" onClick={() => setGroupAction({ group, action: isOwner ? "delete" : "leave" })} aria-label={`${isOwner ? "Delete" : "Leave"} ${group.name}`} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-muted transition hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger">{isOwner ? <TrashIcon /> : <LeaveIcon />}{isOwner ? "Delete group" : "Leave group"}</button></div>
                </article>;
              })}
            </div>}
          </section>

          {activeGroup && <section className={`${panelClass} border-accent/30 xl:col-span-2 xl:col-start-1 xl:row-start-4`}>
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">{activeGroup.group_type === "savings" ? "Savings group" : `Monthly ${activeGroup.category} limit`}</p><h2 className="mt-1 truncate text-lg font-semibold text-text">{activeGroup.name}</h2><p className="mt-1 text-xs text-muted">{activeGroup.description || `${activeGroup.members.length} members`}</p><p className="mt-1 text-xs text-muted">Created by {activeGroup.members.find((member) => member.role === "owner")?.first_name} {activeGroup.members.find((member) => member.role === "owner")?.last_name}</p></div><button type="button" onClick={() => setActiveGroup(null)} aria-label="Close group details" className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted transition hover:border-accent/40 hover:text-text">Close</button></div>
            <div className="mt-4 rounded-2xl border border-border/70 bg-background/45 p-4"><div className="flex items-end justify-between gap-2"><div><p className="text-xs text-muted">{groupProgressLabel}</p><p className="mt-1 text-2xl font-semibold tabular-nums text-text">{amount(groupTotal ?? 0)}</p></div><p className="text-right text-xs text-muted">of {amount(activeGroup.target_amount)}<br />{activeGroup.progress_percentage}%</p></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-surface"><div className={`h-full rounded-full ${activeGroup.group_type === "savings" ? "bg-primary" : "bg-accent"}`} style={{ width: `${activeGroup.progress_percentage}%` }} /></div></div>
            <div className="mt-4 flex flex-wrap gap-2">{activeGroup.members.map((member) => <button key={member.user_id} type="button" onClick={() => void openGroupMemberProfile(member.user_id)} className="inline-flex min-h-10 items-center gap-2 overflow-visible rounded-full border border-border/70 bg-background/45 py-1 pl-1 pr-3 text-xs text-muted transition hover:border-accent/40 hover:bg-accent/10 hover:text-text"><Avatar name={`${member.first_name} ${member.last_name}`} image={member.avatar_data} frameId={member.equipped_profile_frame_id} tiny /><span>{member.first_name}</span>{member.role === "owner" && <span className="text-accent" title="Group creator" aria-label="Group creator"><CrownIcon /></span>}{member.equipped_title_id === "steady-builder" && <span className="rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">Steady Builder</span>}</button>)}</div>
            {friends.some((friend) => !activeGroup.members.some((member) => member.user_id === friend.user_id)) && <form onSubmit={sendMoreGroupInvites} className="mt-4 rounded-2xl border border-border/70 bg-background/35 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-3"><p className="text-xs font-semibold text-text">Invite more friends</p><span className="text-[10px] text-muted">They’ll need to accept</span></div>
              <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto py-1">{friends.filter((friend) => !activeGroup.members.some((member) => member.user_id === friend.user_id)).map((friend) => {
                const pending = activeGroupInvites.find((invite) => invite.invited_user_id === friend.user_id && invite.status === "pending");
                return <label key={friend.user_id} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs transition ${pending ? "border-accent/25 bg-accent/5 text-muted" : "border-border/70 bg-surface text-muted hover:border-accent/35 hover:text-text"}`}>
                  <input type="checkbox" checked={activeGroupInviteIds.includes(friend.user_id)} disabled={Boolean(pending)} onChange={(event) => setActiveGroupInviteIds((current) => event.target.checked ? [...current, friend.user_id] : current.filter((id) => id !== friend.user_id))} className="accent-[var(--color-accent)]" />
                  <Avatar name={`${friend.first_name} ${friend.last_name}`} image={friend.avatar_data} frameId={friend.equipped_profile_frame_id} tiny />
                  <span>{friend.first_name}</span>{pending && <span className="text-[10px] text-accent">Invited</span>}
                </label>;
              })}</div>
              <button type="submit" disabled={busy || !activeGroupInviteIds.length} className="mt-3 cursor-pointer rounded-xl border border-accent/25 bg-accent/10 px-3.5 py-2 text-xs font-semibold text-accent transition hover:-translate-y-0.5 hover:border-accent/45 hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50">Send invitation{activeGroupInviteIds.length === 1 ? "" : "s"}</button>
            </form>}
            {groupMemberProfile && <div className="mt-4 flex items-center gap-3 rounded-2xl border border-accent/25 bg-accent/5 p-3.5"><Avatar name={`${groupMemberProfile.first_name} ${groupMemberProfile.last_name}`} image={groupMemberProfile.avatar_data} frameId={groupMemberProfile.equipped_profile_frame_id} large /><div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-accent">Group member</p><p className="mt-1 truncate text-sm font-semibold text-text">{groupMemberProfile.first_name} {groupMemberProfile.last_name}{groupMemberProfile.equipped_title_id === "steady-builder" && <span className="ml-2 inline-flex rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent">Steady Builder</span>}</p><p className="mt-1 text-xs text-muted">{groupMemberProfile.total_xp.toLocaleString("en-US")} XP · {groupMemberProfile.transaction_count} transactions · {groupMemberProfile.savings_entry_count} savings entries</p><p className="mt-1 text-xs text-muted">Saved {amount(groupMemberProfile.total_savings)} · Spent {amount(groupMemberProfile.total_spending)}</p></div><button type="button" onClick={() => setGroupMemberProfile(null)} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted transition hover:border-accent/40 hover:text-text">Close</button></div>}
            {activeGroup.group_type === "savings" ? <form noValidate onSubmit={addGroupActivity} className="mt-4 space-y-2 border-t border-border/70 pt-4"><p className="text-sm font-semibold text-text">Add to the group goal</p><div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]"><label className="block text-xs font-medium text-muted">Amount <span className="text-danger">*</span><input type="number" min="0.01" step="0.01" value={activityAmount} onChange={(event) => setActivityAmount(event.target.value)} placeholder="0.00" aria-label="Group contribution amount" className={`${inputClass} mt-1.5`} /></label><input value={activityDescription} onChange={(event) => setActivityDescription(event.target.value)} placeholder="What are you saving for?" aria-label="Group contribution description" className={inputClass} /><button type="submit" disabled={busy} className="rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-background transition hover:bg-primary-hover disabled:opacity-50">Add savings</button></div></form> : <p className="mt-4 border-t border-border/70 pt-4 text-xs leading-5 text-muted">Expenses in <strong className="text-text">{activeGroup.category}</strong> are counted automatically from every member’s transactions for this month.</p>}
            <div className="mt-4"><h3 className="text-sm font-semibold text-text">{activeGroup.group_type === "savings" ? "Savings history" : "Spending history"}</h3>{activeGroup.activities.length === 0 ? <p className="mt-2 text-xs text-muted">{activeGroup.group_type === "savings" ? "No savings yet. Add the first contribution above." : "No member expenses in this category this month."}</p> : <div className="mt-2 max-h-52 divide-y divide-border/70 overflow-y-auto">{activeGroup.activities.map((activity) => <div key={`${activity.activity_type}-${activity.user_id}-${activity.id}`} className="flex items-center gap-3 py-2.5"><button type="button" onClick={() => void openGroupMemberProfile(activity.user_id)} aria-label={`View ${activity.name}'s profile`} className="shrink-0 rounded-full transition hover:ring-2 hover:ring-accent/50"><Avatar name={activity.name} image={activity.avatar_data} frameId={activity.equipped_profile_frame_id} tiny /></button><button type="button" onClick={() => void openGroupMemberProfile(activity.user_id)} className="min-w-0 flex-1 text-left transition hover:text-accent"><span className="block truncate text-xs font-medium text-text">{activity.name}{activity.equipped_title_id === "steady-builder" && <span className="ml-1.5 inline-flex rounded-full border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[9px] leading-4 font-semibold text-accent">Steady Builder</span>}</span><span className="block truncate text-[11px] text-muted">{activity.description || (activity.activity_type === "contribution" ? "Saved" : "Spent")} · {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(activity.created_at))}</span></button><span className={`shrink-0 text-sm font-semibold tabular-nums ${activity.activity_type === "contribution" ? "text-cashflow-income" : "text-cashflow-expense"}`}>{activity.activity_type === "contribution" ? "+" : "−"}{amount(activity.amount)}</span></div>)}</div>}</div>
          </section>}
        </div>
      </div>}
      </div>
      {friendToRemove && <div className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setFriendToRemove(null); }}>
        <section role="alertdialog" aria-modal="true" aria-labelledby="remove-friend-title" className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-danger">Confirmation</p>
          <h2 id="remove-friend-title" className="mt-2 text-xl font-bold text-text">Remove this friend?</h2>
          <p className="mt-2 text-sm text-muted">{friendToRemove.first_name} {friendToRemove.last_name} will no longer be able to see your friends-only profile.</p>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" disabled={busy} onClick={() => setFriendToRemove(null)} className="cursor-pointer rounded-xl border border-border px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void confirmRemoveFriend(friendToRemove.user_id)} className="cursor-pointer rounded-xl bg-danger px-4 py-2 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Removing…" : "Yes, remove friend"}</button>
          </div>
        </section>
      </div>}
      {groupAction && <div className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setGroupAction(null); }}>
        <section role="alertdialog" aria-modal="true" aria-labelledby="group-action-title" className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-danger">Confirmation</p>
          <h2 id="group-action-title" className="mt-2 text-xl font-bold text-text">{groupAction.action === "delete" ? "Delete this group?" : "Leave this group?"}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">{groupAction.action === "delete" ? `“${groupAction.group.name}” and its shared history will be removed for every member.` : `You will leave “${groupAction.group.name}” and lose access to its shared history.`}</p>
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" disabled={busy} onClick={() => setGroupAction(null)} className="cursor-pointer rounded-xl border border-border px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void confirmGroupAction()} className="cursor-pointer rounded-xl bg-danger px-4 py-2 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Please wait…" : groupAction.action === "delete" ? "Yes, delete group" : "Yes, leave group"}</button>
          </div>
        </section>
      </div>}
    </PageLayout>
  );
}

function Avatar({ name, image, frameId = null, large = false, tiny = false }: { name: string; image: string | null; frameId?: string | null; large?: boolean; tiny?: boolean }) {
  const size = tiny ? "size-7 text-[10px]" : large ? "size-14 text-lg" : "size-10 text-sm";
  return <span className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-full border bg-background font-semibold text-accent ${frameId === "orbit-frame" ? "orbit-frame-avatar" : "border-border"}`}>
    {image ? <img src={image} alt="" className="size-full object-cover" /> : name.split(" ").map((part) => part[0] ?? "").slice(0, 2).join("").toUpperCase()}
  </span>;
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

function ProfileStat({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 bg-surface px-3 py-3.5 sm:px-4"><p className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</p><p className="mt-1 truncate text-sm font-bold tabular-nums text-text">{value}</p></div>;
}
