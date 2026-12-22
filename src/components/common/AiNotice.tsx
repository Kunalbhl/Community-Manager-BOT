import React, { useEffect, useState } from 'react';

/**
 * Shows a short note when the AI helper cannot work (no key, or the AI account is out of credit),
 * so people are told up front instead of pressing a button that fails. Renders nothing when AI works.
 */
export function AiNotice({ communityId, what }: { communityId: string; what: string }) {
  const [st, setSt] = useState<{ available: boolean; reason: string } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/v1/communities/${encodeURIComponent(communityId)}/toolkit/ai-status`, { credentials: 'include', headers: { 'x-community-id': communityId } })
      .then((r) => r.json()).then((j) => { if (live && j?.success) setSt(j.data); }).catch(() => undefined);
    return () => { live = false; };
  }, [communityId]);
  if (!st || st.available) return null;
  return (
    <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
      {what} is on hold: the AI helper is {({ 'no-key': 'not set up yet', 'out-of-credit': 'out of free quota or credit for now', 'bad-key': 'refusing the saved AI key (it may be wrong or expired)', unreachable: 'not answering right now' } as Record<string, string>)[st.reason] || 'not available right now'}. Everything else works as normal, and it comes back by itself once the AI helper is available again.
    </div>
  );
}
