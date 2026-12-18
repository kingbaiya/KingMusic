import { documentChanged } from '../state/profile-client.mjs';
import { request } from '../state/client.mjs';
import React, { useState, useEffect, useMemo } from 'react';
import { get, update } from 'idb-keyval';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
const empty = { versions: [], selected: 'auto', offset: 0 };
export function useLyricLibrary(
  track,
  enabled,
  automatic,
  basic,
  precise,
  revision,
) {
  const [roman, toggle] = useState(
    () => localStorage.getItem('km.roman') || 'native',
  );
  const [reader, ready] = useState(null);
  useEffect(() => {
    if (enabled && roman === 'auto' && !reader)
      import('./reading.mjs')
        .then((m) => ready(() => m.reading))
        .catch(() => toggle('native'));
  }, [enabled, roman, reader]);
  const id = 'lyrics:edits:' + track.id,
    queryKey = ['lyric-edits', id];
  const read = useQuery(
    {
      queryKey,
      queryFn: async () => (await get(id)) || empty,
      enabled,
      staleTime: Infinity,
    },
    queryClient,
  );
  const copyKey = ['copy', track.id];
  const copy = useQuery(
    {
      queryKey: copyKey,
      enabled,
      queryFn: () => request('/lyric-copy/' + track.id, { op: 'read' }),
      staleTime: 60000,
    },
    queryClient,
  );
  const stored = read.data || empty;
  const choices = [
    {
      id: 'auto',
      name: '自动匹配',
      data: copy.data?.lines ? copy.data : automatic,
    },
    ...(copy.data?.lines
      ? [
          { id: 'disk', name: '曲库版', data: copy.data },
          { id: 'originalAuto', name: '平台自动匹配', data: automatic },
        ]
      : []),
    ...(basic?.lines?.length
      ? [{ id: 'normal', name: basic.source || '原始歌词', data: basic }]
      : []),
    ...precise.map((v) => ({
      id: v.id,
      name: v.data.source || v.id,
      data: v.data,
    })),
    ...stored.versions,
  ];
  const current = choices.find((v) => v.id === stored.selected) || choices[0];
  async function edit(fn) {
    let next;
    await update(id, (value) => {
      next = fn(value || empty);
      return next;
    });
    queryClient.setQueryData(queryKey, next);
    documentChanged(id);
  }
  const data = useMemo(() => {
    if (!current.data?.lines || roman === 'native' || !enabled)
      return current.data;
    return {
      ...current.data,
      lines: current.data.lines.map((l) => ({
        ...l,
        roman: roman === 'off' ? '' : reader ? reader(l) : l.roman,
      })),
    };
  }, [current.data, roman, reader, enabled]);
  return {
    current,
    choices,
    publish: async (lines) => {
      const value = await request('/lyric-copy/' + track.id, {
        op: 'save',
        lines,
      });
      queryClient.setQueryData(copyKey, value);
      await edit((s) => ({ ...s, selected: 'disk' }));
    },
    data,
    roman,
    readMode(v) {
      toggle(v);
      localStorage.setItem('km.roman', v);
    },
    preferred: stored.selected,
    offset: stored.offset || 0,
    select: (selected) => edit((s) => ({ ...s, selected })),
    shift: (offset) =>
      edit((s) => ({ ...s, offset: Math.max(-30, Math.min(30, offset)) })),
    remove: (key) =>
      edit((s) => ({
        ...s,
        selected: s.selected === key ? 'auto' : s.selected,
        versions: s.versions.filter((v) => v.id !== key),
      })),
    save: (lines, name) =>
      edit((s) => {
        const v = {
          id: crypto.randomUUID(),
          name,
          custom: true,
          createdAt: Date.now(),
          data: {
            source: name,
            lines,
            text: lines.map((l) => l.text).join('\n'),
          },
        };
        return {
          ...s,
          selected: v.id,
          versions: [v, ...s.versions].slice(0, 5),
        };
      }),
  };
}
