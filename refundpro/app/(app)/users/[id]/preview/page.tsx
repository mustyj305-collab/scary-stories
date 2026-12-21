import { notFound } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, Alert } from '@/components/ui';
import { ClientPortal } from '@/components/client-portal';

export const metadata = { title: 'Preview as client' };

export default async function PreviewAsClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireSession({ staff: true, perm: 'manage_users' });
  const { id } = await params; const sp = await searchParams;
  const supabase = await createClient();
  const { data: m } = await supabase.from('profiles').select('full_name, email, user_type, status').eq('id', id).maybeSingle();
  if (!m) notFound();
  await supabase.rpc('log_event', { p_action: 'user.preview_as_client', p_table: 'profiles', p_record: id });
  return (
    <div>
      <PageHeader title={`Preview as ${m.full_name ?? m.email}`} back={{ href: `/users/${id}`, label: 'Member' }} description="Exactly what this client sees, produced by the same database functions as their portal. Downloads are disabled in preview." />
      {m.user_type !== 'client' && <Alert tone="warning">This member is not an external (client) user; the portal is shown for reference only.</Alert>}
      {m.status !== 'active' && <Alert tone="info">This account is {m.status}; the client cannot see this yet.</Alert>}
      <div className="rounded-2xl border-2 border-dashed border-emerald/40 p-4"><ClientPortal previewUser={id} selected={sp.app} /></div>
    </div>
  );
}
