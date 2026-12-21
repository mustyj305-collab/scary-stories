'use client';
import { useEffect } from 'react';
import { markAnnouncementsRead } from './actions';

export function MarkRead({ ids }: { ids: string[] }) {
  useEffect(() => { if (ids.length) void markAnnouncementsRead(ids); }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
