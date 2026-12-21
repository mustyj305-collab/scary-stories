'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertPerm, getSession } from '@/lib/auth';
import { run, check, type ActionResult } from '@/lib/action';
import { parseDateInput } from '@/lib/dates';
import { str } from '@/lib/utils';
import { uploadDocument } from '@/lib/storage';

export async function createTask(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await assertPerm('create');
    const supabase = await createClient();
    const reminder = str(fd, 'reminder_at');
    let companyId = str(fd, 'company_id');
    if (!companyId && str(fd, 'application_id')) {
      const { data } = await supabase.from('refund_applications').select('company_id').eq('id', str(fd, 'application_id')).single();
      companyId = data?.company_id ?? null;
    }
    const docs: string[] = [];
    for (const f of fd.getAll('documents')) if (f instanceof File && f.size > 0) docs.push(await uploadDocument({ file: f, companyId, folderPrefix: '17.', description: `Task: ${str(fd, 'title')}` }));
    check(await supabase.from('tasks').insert({ supporting_document_ids: docs,
      title: str(fd, 'title'), description: str(fd, 'description'), company_id: companyId,
      application_id: str(fd, 'application_id'), assigned_to: str(fd, 'assigned_to') ?? s.userId, priority: str(fd, 'priority') ?? 'medium',
      start_date: parseDateInput(str(fd, 'start_date')), due_date: parseDateInput(str(fd, 'due_date')),
      reminder_at: reminder ? new Date(`${reminder}:00+01:00`).toISOString() : null, recurrence: str(fd, 'recurrence') ?? 'none',
    }));
    revalidatePath('/tasks');
    return { message: 'Task created.' };
  });
}

export async function updateTaskStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const supabase = await createClient();
    const id = str(fd, 'id')!;
    const patch: Record<string, unknown> = { status: str(fd, 'status') };
    if (str(fd, 'evidence_document_id')) patch.completion_evidence_document_id = str(fd, 'evidence_document_id');
    const ev = fd.get('evidence');
    if (ev instanceof File && ev.size > 0) {
      const { data: t } = await supabase.from('tasks').select('company_id, title').eq('id', id).single();
      patch.completion_evidence_document_id = await uploadDocument({ file: ev, companyId: t?.company_id, folderPrefix: '17.', description: `Completion evidence: ${t?.title ?? ''}` });
    }
    if (str(fd, 'assigned_to')) patch.assigned_to = str(fd, 'assigned_to');
    if (fd.has('due_date')) patch.due_date = parseDateInput(str(fd, 'due_date'));
    check(await supabase.from('tasks').update(patch).eq('id', id));
    revalidatePath('/tasks');
  });
}

export async function addTaskComment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await getSession();
    if (!s) throw new Error('Not authenticated');
    const supabase = await createClient();
    check(await supabase.from('task_comments').insert({ task_id: str(fd, 'task_id'), body: str(fd, 'body'), author_id: s.userId }));
    revalidatePath('/tasks');
  });
}

export async function createReminder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const s = await getSession();
    if (!s) throw new Error('Not authenticated');
    const at = str(fd, 'remind_at');
    if (!at) throw new Error('Reminder time required');
    const supabase = await createClient();
    check(await supabase.from('reminders').insert({
      user_id: s.userId, title: str(fd, 'title'), note: str(fd, 'note'), remind_at: new Date(`${at}:00+01:00`).toISOString(),
      recurrence: str(fd, 'recurrence') ?? 'none', company_id: str(fd, 'company_id'), task_id: str(fd, 'task_id'),
    }));
    revalidatePath('/tasks');
    return { message: 'Reminder set.' };
  });
}

export async function deleteReminder(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const supabase = await createClient();
    check(await supabase.from('reminders').delete().eq('id', str(fd, 'id')!));
    revalidatePath('/tasks');
  });
}
