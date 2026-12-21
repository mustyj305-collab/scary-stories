'use client';
import { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/client-ui';
import { uploadFiles } from './actions';

export function UploadZone({ folderId, canConfidential }: { folderId: string | null; canConfidential: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  return (
    <ActionForm action={uploadFiles} resetOnSuccess className="space-y-2" onSuccess={() => setNames([])}>
      <input type="hidden" name="folder_id" value={folderId ?? ''} />
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (input.current && e.dataTransfer.files.length) { input.current.files = e.dataTransfer.files; setNames(Array.from(e.dataTransfer.files).map((f) => f.name)); } }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center text-sm transition ${over ? 'border-emerald bg-emerald/5' : 'border-slate-300 dark:border-navy-600'}`}>
        <UploadCloud className="mb-1 h-6 w-6 text-slate-400" />
        <span>{names.length ? names.join(', ') : 'Drag & drop files here, or click to choose'}</span>
        <span className="text-xs text-slate-500">PDF, Word, Excel, CSV, JPEG, PNG, PowerPoint, ZIP · up to 50 MB each</span>
        <input ref={input} type="file" name="files" multiple className="sr-only" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.ppt,.pptx,.zip"
          onChange={(e) => setNames(Array.from(e.target.files ?? []).map((f) => f.name))} />
      </label>
      {names.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input name="description" placeholder="Description (optional)" className="input" />
          <input type="date" name="expires_on" className="input" aria-label="Expiry date" title="Expiry date (reminder)" />
          <div className="flex flex-wrap gap-3 text-xs sm:col-span-2">
            {canConfidential && <label className="flex items-center gap-1"><input type="checkbox" name="is_confidential" /> Confidential</label>}
            <label className="flex items-center gap-1"><input type="checkbox" name="restricted" /> Restricted (named users only)</label>
            <label className="flex items-center gap-1"><input type="checkbox" name="client_visible" /> Approved for client portal</label>
          </div>
          <SubmitButton pendingText="Uploading…">Upload {names.length} file(s)</SubmitButton>
        </div>)}
    </ActionForm>
  );
}
