import type { SupabaseClient } from '@supabase/supabase-js';

export type PushStatus = 'unsupported' | 'denied' | 'off' | 'on';
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** `ready` attend sans fin si aucun service worker n'est installé : on vérifie d'abord. */
const registration = async () => (await navigator.serviceWorker.getRegistration()) ? navigator.serviceWorker.ready : null;
const current = async () => (await registration())?.pushManager.getSubscription() ?? null;

export async function pushStatus(): Promise<PushStatus> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}
async function save(sb: SupabaseClient, household: string, s: PushSubscription) {
  const k = s.toJSON().keys!;
  const { error } = await sb.rpc('subscribe_push', { p_household: household, p_endpoint: s.endpoint, p_p256dh: k.p256dh, p_auth: k.auth });
  if (error) throw new Error(error.message);
}
export async function enablePush(sb: SupabaseClient, household: string): Promise<PushStatus> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const [reg, key] = await Promise.all([registration(), sb.rpc('push_public_key')]);
  if (!reg || key.error || !key.data) throw new Error('indisponible');
  const bytes = Uint8Array.from(atob((key.data as string).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  await save(sb, household, await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
  return 'on';
}
export async function disablePush(sb: SupabaseClient) {
  try {
    const s = supported() ? await current() : null;
    if (!s) return;
    await sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
    await s.unsubscribe();
  } catch { /* hors ligne : l'abonnement expirera de lui-même */ }
}
/** Le navigateur renouvelle parfois l'abonnement : on le réenregistre à l'ouverture. */
export async function syncPush(sb: SupabaseClient, household: string) {
  try { if (await pushStatus() === 'on') await save(sb, household, (await current())!); } catch { /* prochaine ouverture */ }
}
