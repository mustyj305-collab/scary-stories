'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mic, Square, Paperclip, Send } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { ActionForm } from '@/components/client-ui';
import { sendMessage, markRoomRead } from '../actions';

/** Realtime refresh + read receipts for a room. */
export function RoomLive({ roomId, unreadIds }: { roomId: string; unreadIds: string[] }) {
  const router = useRouter();
  useEffect(() => { markRoomRead(roomId, unreadIds); }, [roomId, unreadIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const supabase = createClient();
    const ch = supabase.channel(`room-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` }, () => router.refresh())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reads' }, () => router.refresh())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [roomId, router]);
  useEffect(() => { document.getElementById('chat-end')?.scrollIntoView({ block: 'end' }); }, []);
  return null;
}

export function Composer({ roomId, parentId, placeholder }: { roomId: string; parentId?: string; placeholder?: string }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [voice, setVoice] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState('');
  const voiceInput = useRef<HTMLInputElement>(null);
  const start = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const r = new MediaRecorder(stream); const chunks: Blob[] = [];
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
      setVoice(blob);
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'voice-note.webm', { type: blob.type }));
      if (voiceInput.current) voiceInput.current.files = dt.files;
    };
    r.start(); setRec(r);
  };
  const stop = () => { rec?.stop(); setRec(null); };
  return (
    <ActionForm action={sendMessage} resetOnSuccess onSuccess={() => { setVoice(null); setFileName(''); }} className="space-y-2">
      <div className="flex items-end gap-2">
        <input type="hidden" name="room_id" value={roomId} />
        {parentId && <input type="hidden" name="parent_id" value={parentId} />}
        <textarea name="body" rows={2} placeholder={placeholder ?? 'Message… use @name to mention'} className="input flex-1 resize-none"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
        <label className="btn-ghost btn-sm cursor-pointer" title="Attach file"><Paperclip className="h-4 w-4" /><input type="file" name="file" className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name ?? '')} /></label>
        <input ref={voiceInput} type="file" name="voice" className="hidden" />
        {rec ? <button type="button" onClick={stop} className="btn-danger btn-sm" title="Stop recording"><Square className="h-4 w-4" /></button>
          : <button type="button" onClick={start} className="btn-ghost btn-sm" title="Record voice note"><Mic className="h-4 w-4" /></button>}
        <button className="btn-primary btn-sm" title="Send"><Send className="h-4 w-4" /></button>
      </div>
      {(fileName || voice || rec) && <p className="text-xs text-slate-500">{rec ? 'Recording… press stop when done.' : voice ? `Voice note ready (${Math.round(voice.size / 1024)} KB)` : `Attached: ${fileName}`}</p>}
    </ActionForm>
  );
}
