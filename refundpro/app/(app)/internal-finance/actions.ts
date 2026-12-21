'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { str } from '@/lib/utils';

export async function addInternalNote(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await assertPerm('view_confidential_finance');
    const supabase = await createClient();
    const body = str(fd, 'body');
    if (!body) throw new Error('Write the note');
    let companyId = str(fd, 'company_id');
    const appId = str(fd, 'application_id');
    if (appId) { const { data } = await supabase.from('refund_applications').select('company_id').eq('id', appId).single(); companyId = data?.company_id ?? companyId; }
    check(await supabase.from('internal_finance_notes').insert({ body, company_id: companyId, application_id: appId }));
    revalidatePath('/internal-finance');
  });
}
