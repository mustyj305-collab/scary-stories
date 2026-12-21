import 'server-only';
import { createClient } from './supabase/server';

export async function staffOptions() {
  const supabase = await createClient();
  const { data } = await supabase.from('profiles').select('id, full_name, email').eq('user_type', 'staff').eq('status', 'active').order('full_name');
  return (data ?? []).map((p) => ({ id: p.id as string, label: (p.full_name ?? p.email) as string }));
}
export async function facilitatorOptions() {
  const supabase = await createClient();
  const { data } = await supabase.from('facilitators').select('id, full_name, category').is('archived_at', null).order('full_name');
  return (data ?? []).map((p) => ({ id: p.id as string, label: `${p.full_name} (${String(p.category).replace(/_/g, ' ')})` }));
}
export async function companyOptions() {
  const supabase = await createClient();
  const { data } = await supabase.from('companies').select('id, name, reference').is('archived_at', null).order('name');
  return (data ?? []).map((c) => ({ id: c.id as string, label: `${c.name} (${c.reference})` }));
}
export async function bankAccountOptions() {
  const supabase = await createClient();
  const { data } = await supabase.from('bank_accounts').select('id, bank_name, account_name, account_number_last4').eq('status', 'active').order('bank_name');
  return (data ?? []).map((b) => ({ id: b.id as string, label: `${b.bank_name} · ${b.account_name} ••${b.account_number_last4 ?? ''}` }));
}
export async function profileNames(): Promise<Map<string, string>> {
  const supabase = await createClient();
  const { data } = await supabase.from('profiles').select('id, full_name, email');
  return new Map((data ?? []).map((p) => [p.id as string, (p.full_name ?? p.email) as string]));
}
