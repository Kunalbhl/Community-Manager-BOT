/** The people currently in the server (no bots), used to pre-fill the import templates. */
export interface Person { id: string; username: string; displayName: string; nickname: string; shownName?: string; xp?: number | null }

export async function fetchPeople(communityId: string): Promise<Person[]> {
  const r = await fetch(`/api/v1/communities/${encodeURIComponent(communityId)}/features/members/list`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'x-community-id': communityId }, body: '{}',
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(j?.error?.message || j?.message || 'Could not read the member list. Try again in a minute.');
  return j.data as Person[];
}
