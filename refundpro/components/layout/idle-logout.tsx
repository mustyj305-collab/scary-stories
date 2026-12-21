'use client';
import { useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';

/** Signs the user out after a period of inactivity (session expiration). */
export function IdleLogout({ minutes }: { minutes: number }) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await createClient().auth.signOut();
        window.location.href = '/login?error=idle';
      }, minutes * 60_000);
    };
    const events = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [minutes]);
  return null;
}
