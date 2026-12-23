import { useEffect, useState } from 'react';
import { supabase } from '../lib/env';
import { disablePush, enablePush, pushStatus, type PushStatus } from '../lib/push';
import { useApp } from './app';

export function usePush() {
  const { household, demo, toast } = useApp();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!demo) void pushStatus().then(setStatus); }, [demo]);
  const run = (f: () => Promise<PushStatus>, done?: string) => async () => {
    setBusy(true);
    try { const s = await f(); setStatus(s); if (done && (s === 'on' || s === 'off')) toast(s === 'on' ? done : 'Notifications désactivées'); }
    catch { toast('Notifications indisponibles. Vérifiez la connexion.'); }
    setBusy(false);
  };
  return {
    status, busy,
    enable: run(() => enablePush(supabase!, household.id), 'Notifications activées'),
    disable: run(async () => { await disablePush(supabase!); return 'off'; }, 'x'),
    test: async () => {
      const { error } = await supabase!.rpc('test_push', { p_household: household.id });
      toast(error ? 'L’essai n’a pas pu être envoyé' : 'Essai envoyé, il arrive dans quelques secondes');
    },
  };
}
