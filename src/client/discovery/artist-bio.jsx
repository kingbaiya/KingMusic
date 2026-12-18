import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
export function Biography({ id, request, summary }) {
  const profile = useQuery(
    {
      queryKey: ['artist-bio', id],
      queryFn: ({ signal }) =>
        request('/explore', { op: 'biography', key: 'netease', id }, signal),
      staleTime: 3600000,
    },
    queryClient,
  );
  const text = profile.data?.intro || summary;
  return (
    <details className="kmBio">
      <summary>歌手简介</summary>
      {text ? (
        <p>{text}</p>
      ) : (
        <p>{profile.isFetching ? '正在读取资料…' : '平台暂未提供简介'}</p>
      )}
      {profile.data?.sections?.map(({ title, body }, i) => (
        <details key={i}>
          <summary>{title}</summary>
          <p>{body}</p>
        </details>
      ))}
    </details>
  );
}
