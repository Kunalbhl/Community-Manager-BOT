import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Save, HandHeart, ScrollText, Bot } from 'lucide-react';
import { SubTabs } from '../../common/SubTabs.js';
import { ChannelSelect, RoleSelect, useDiscordResources } from '../../common/DiscordPickers.js';
import { TemplateField } from '../../common/TemplateField.js';
import { RulesCard, useApi, Card } from './ServerToolsView.js';

/** Variables the welcome messages understand (filled in when a new member joins). */
const WELCOME_VARS = [
  { token: 'member', label: '@New member', sample: '@Aarav' },
  { token: 'memberName', label: 'Member name', sample: 'Aarav' },
  { token: 'communityName', label: 'Server name', sample: 'K. Tech Services' },
  { token: 'memberCount', label: 'Member count', sample: '1,248' },
  { token: 'recruiter', label: '@Recruiter', sample: '@Kunal' },
  { token: 'recruiterName', label: 'Recruiter name', sample: 'Kunal' },
  { token: 'recruiterCode', label: 'Recruiter code', sample: 'KTECH-07' },
];

/** Variables the goodbye messages understand. */
const LEAVE_VARS = WELCOME_VARS.filter((v) => ['memberName', 'communityName', 'memberCount'].includes(v.token));
const LEAVE_DEFAULT = '👋 {{memberName}} has left {{communityName}}. We wish them well!';
const LEAVE_DM_DEFAULT = 'Hi {{memberName}}, we are sorry to see you leave {{communityName}}. 💙\n\nThank you for being part of the community. You are always welcome back, and your feedback helps us improve.';

const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
    className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-indigo-600' : 'bg-slate-300'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${on ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
);

function Row({ title, hint, on, onToggle, children }: { title: string; hint: string; on: boolean; onToggle: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="flex items-start justify-between gap-4">
        <div><div className="font-bold text-slate-900">{title}</div><p className="text-sm text-slate-500">{hint}</p></div>
        <Toggle on={on} onChange={onToggle} label={title} />
      </div>
      {on && children && <div className="mt-4 space-y-3">{children}</div>}
    </div>
  );
}

/**
 * Welcome & rules: what a new member sees when they join after approval, and the one rules list
 * used by the apply flow and the rules quiz.
 */
export function WelcomeRulesView({ communityId }: { communityId: string }) {
  const toolkitApi = useApi(communityId);
  const res: any = useDiscordResources(communityId);
  const [cfg, setCfg] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sub, setSub] = useState('welcome');
  const url = `/api/v1/community/welcome-config?communityId=${encodeURIComponent(communityId)}`;

  const load = useCallback(() => fetch(url, { credentials: 'include', headers: { 'x-community-id': communityId } })
    .then((r) => r.json()).then((j) => setCfg(j.data || {})).catch(() => setCfg({})), [url, communityId]);
  useEffect(() => { load(); }, [load]);

  const set = (patch: any) => setCfg((c: any) => ({ ...c, ...patch }));
  const save = async () => {
    const r = await fetch(url, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json', 'x-community-id': communityId }, body: JSON.stringify({ ...cfg, communityId }) });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: j?.message || j?.error?.message || 'Could not save.' });
    setTimeout(() => setMsg(null), 4000);
  };

  if (!cfg) return <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60" />;
  return (
    <div className="space-y-6">
      <SubTabs value={sub} onChange={setSub} tabs={[{ id: 'welcome', label: 'Welcome & goodbye', icon: HandHeart }, { id: 'rules', label: 'Rules', icon: ScrollText }, { id: 'bots', label: 'New bots', icon: Bot }]} />
      {sub === 'welcome' && <Card title="Welcome and goodbye" desc="Welcome runs when an approved applicant joins; goodbye runs when someone leaves. Use variables and mentions; the preview shows what they will see."
        right={<button onClick={save} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"><Save className="h-4 w-4" />Save</button>}>
        {msg && <p className={`mb-3 flex items-center gap-2 text-sm font-semibold ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.ok && <CheckCircle2 className="h-4 w-4" />}{msg.text}</p>}
        <div className="space-y-3">
          <Row title="Post a welcome in a channel" hint="Everyone sees it, so the server can greet the new member." on={!!cfg.enableServerWelcome} onToggle={(v) => set({ enableServerWelcome: v })}>
            <label className="block text-sm font-semibold text-slate-700">Channel <span className="font-normal text-slate-500">· where the welcome is posted, usually #welcome or #general</span>
              <div className="mt-1"><ChannelSelect communityId={communityId} value={cfg.welcomeChannelId || ''} onChange={(id) => set({ welcomeChannelId: id, welcomeChannelNameSnapshot: res?.textChannels?.find((c: any) => c.id === id)?.name })} /></div>
              {!cfg.welcomeChannelId && <div className="mt-2 text-xs text-slate-600">No channel yet. <button type="button" className="font-bold text-indigo-700 underline" onClick={async () => { try { const r = await toolkitApi('/provision', 'POST', { kind: 'welcome' }); setMsg({ ok: !r.errors?.length, text: r.errors?.length ? r.errors[0] : 'Welcome channel ready. Reloading…' }); if (!r.errors?.length) load(); } catch (e: any) { setMsg({ ok: false, text: e.message }); } }}>Create it for me</button> (reuses an existing welcome channel first; needs Manage Channels)</div>}
            </label>
            <TemplateField label="Message" value={cfg.serverWelcomeMessage || ''} onChange={(v) => set({ serverWelcomeMessage: v })} vars={WELCOME_VARS} braces="double" rows={3} />
            <WelcomeCardEditor communityId={communityId} card={cfg.welcomeCard || {}} onChange={(c: any) => set({ welcomeCard: c })} />
          </Row>
          <Row title="Send a private welcome (DM)" hint="Only the new member sees it. Good for first steps and useful links." on={!!cfg.enablePersonalDm} onToggle={(v) => set({ enablePersonalDm: v })}>
            <TemplateField label="Message" value={cfg.personalWelcomeMessage || ''} onChange={(v) => set({ personalWelcomeMessage: v })} vars={WELCOME_VARS} braces="double" rows={3} />
          </Row>
          <Row title="Say goodbye in a channel when someone leaves" hint="A short note so the server notices. People removed by a moderator (kick or ban) and bots are skipped." on={!!cfg.enableLeaveMessage} onToggle={(v) => set({ enableLeaveMessage: v, ...(v && !cfg.leaveMessage ? { leaveMessage: LEAVE_DEFAULT } : {}) })}>
            <label className="block text-sm font-semibold text-slate-700">Channel <span className="font-normal text-slate-500">· leave empty to use the welcome channel</span>
              <div className="mt-1"><ChannelSelect communityId={communityId} value={cfg.leaveChannelId || ''} onChange={(id) => set({ leaveChannelId: id })} /></div>
            </label>
            <TemplateField label="Message" value={cfg.leaveMessage ?? LEAVE_DEFAULT} onChange={(v) => set({ leaveMessage: v })} vars={LEAVE_VARS} braces="double" rows={2} />
          </Row>
          <Row title="Send a private goodbye (DM)" hint="Only the person who left sees it. Discord can block DMs once someone no longer shares a server with the bot, so this is best effort." on={!!cfg.enableLeaveDm} onToggle={(v) => set({ enableLeaveDm: v, ...(v && !cfg.leaveDm ? { leaveDm: LEAVE_DM_DEFAULT } : {}) })}>
            <TemplateField label="Message" value={cfg.leaveDm ?? LEAVE_DM_DEFAULT} onChange={(v) => set({ leaveDm: v })} vars={LEAVE_VARS} braces="double" rows={4} />
          </Row>
          <Row title="Give a role when they join" hint="For example a Member role, so they can see the server. If you use Secure Setup (Moderation → Bulk tools), its join and approval roles replace this one." on={!!cfg.enableAutoRoleAssignment} onToggle={(v) => set({ enableAutoRoleAssignment: v })}>
            <label className="block text-sm font-semibold text-slate-700">Role
              <div className="mt-1"><RoleSelect communityId={communityId} value={cfg.newMemberRoleId || ''} onChange={(id) => set({ newMemberRoleId: id, newMemberRoleNameSnapshot: res?.roles?.find((r: any) => r.id === id)?.name })} /></div>
            </label>
          </Row>
        </div>
      </Card>}
      {sub === 'rules' && <>
      <Card title="Rules channels" desc="Channels that hold your rules or server guide. The bot links these instead of a web page. The first one is your main rules channel."
        right={<button onClick={save} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"><Save className="h-4 w-4" />Save</button>}>
            {(() => {
              const list: string[] = cfg.rulesChannelIds?.length ? cfg.rulesChannelIds : cfg.rulesChannelId ? [cfg.rulesChannelId] : [];
              const setList = (l: string[]) => set({ rulesChannelIds: l, rulesChannelId: l[0] || '' });
              return <>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {list.map((id, i) => <span key={id} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">#{res?.textChannels?.find((c: any) => c.id === id)?.name || 'channel'}{i === 0 && <span className="text-indigo-400">· main</span>}<button type="button" aria-label="Remove" onClick={() => setList(list.filter((x) => x !== id))}>×</button></span>)}
                  {!list.length && <span className="text-xs text-slate-500">None picked yet</span>}
                </div>
                <div className="mt-2 max-w-md"><ChannelSelect communityId={communityId} value="" exclude={list} onChange={(id) => id && setList([...list, id])} placeholder="Add a rules or guide channel" /></div>
              </>;
            })()}
      </Card>
      {res && <RulesCard api={toolkitApi} res={res} />}
      </>}
      {sub === 'bots' && <BotRoleCard communityId={communityId} />}
    </div>
  );
}

/** Bots are told apart from people automatically; bots that join get this role. */
function BotRoleCard({ communityId }: { communityId: string }) {
  const api = useApi(communityId);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [saved, setSaved] = useState('');
  useEffect(() => { api('').then((d: any) => setRoleId(d.config.roleRules?.botRoleId || '')).catch(() => setRoleId('')); }, [api]);
  return (
    <Card title="Role for new bots" desc="The bot can tell bots and people apart. Bots added to the server get this role automatically, and they never get welcome messages, XP or applicant steps.">
      {roleId === null ? <div className="h-10 animate-pulse rounded-lg bg-slate-200/60" /> : (
        <div className="flex max-w-xl items-end gap-3">
          <div className="flex-1"><RoleSelect communityId={communityId} value={roleId} onChange={setRoleId} placeholder="No role (off)" /></div>
          <button onClick={() => api('/bot-role', 'PUT', { botRoleId: roleId }).then(() => { setSaved('Saved.'); setTimeout(() => setSaved(''), 3000); })} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700"><Save className="h-4 w-4" />Save</button>
          {saved && <span className="text-sm font-semibold text-emerald-700">{saved}</span>}
        </div>
      )}
    </Card>
  );
}


/** The welcome picture: avatar, "<name> just joined the server" and the member number, with a live preview. */
function WelcomeCardEditor({ communityId, card, onChange }: { communityId: string; card: any; onChange: (c: any) => void }) {
  const set = (p: any) => onChange({ ...card, ...p });
  const [nonce, setNonce] = useState(0);
  const q = new URLSearchParams({ communityId, title: card.title || '{{memberName}} just joined the server', subtitle: card.subtitle ?? 'Member #{{memberCount}}', bg: card.bgColor || '#0b0d12', accent: card.accentColor || '#ffffff', text: card.textColor || '#ffffff', ...(card.backgroundUrl ? { image: card.backgroundUrl } : {}), v: String(nonce) });
  useEffect(() => { const t = setTimeout(() => setNonce((n) => n + 1), 600); return () => clearTimeout(t); }, [card.title, card.subtitle, card.bgColor, card.accentColor, card.textColor, card.backgroundUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = (label: string, key: string, d: string) => <label className="text-sm font-semibold text-slate-700">{label}<input type="color" className="mt-1 block h-9 w-full cursor-pointer rounded-lg border border-slate-300 bg-white p-1" value={card[key] || d} onChange={(e) => set({ [key]: e.target.value })} /></label>;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <label className="flex items-center gap-2 text-sm font-bold text-slate-900"><input type="checkbox" checked={!!card.enabled} onChange={(e) => set({ enabled: e.target.checked })} />Add a welcome picture <span className="font-normal text-slate-500">· the member’s avatar, their name and their member number</span></label>
      {card.enabled && <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-slate-700">Big text<input className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={card.title ?? '{{memberName}} just joined the server'} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="block text-sm font-semibold text-slate-700">Small text<input className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={card.subtitle ?? 'Member #{{memberCount}}'} maxLength={120} onChange={(e) => set({ subtitle: e.target.value })} /></label>
          <p className="text-xs text-slate-500">You can use <code>{'{{memberName}}'}</code>, <code>{'{{memberCount}}'}</code> and <code>{'{{communityName}}'}</code>.</p>
          <div className="grid grid-cols-3 gap-3">{color('Background', 'bgColor', '#0b0d12')}{color('Ring', 'accentColor', '#ffffff')}{color('Text', 'textColor', '#ffffff')}</div>
          <label className="block text-sm font-semibold text-slate-700">Background picture <span className="font-normal text-slate-500">· optional, a link starting with https://</span><input className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={card.backgroundUrl || ''} placeholder="https://…/banner.png" onChange={(e) => set({ backgroundUrl: e.target.value.trim() })} /></label>
        </div>
        <div><div className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">Preview</div><img alt="Welcome picture preview" className="w-full rounded-lg border border-slate-200 bg-black" src={`/api/v1/community/welcome-card/preview?${q}`} /></div>
      </div>}
    </div>
  );
}
