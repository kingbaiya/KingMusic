import React from 'react';
import { artistParts } from '../../shared/library/discovery.mjs';
export function ArtistLinks({ artist, onSearch }) {
  return artistParts(artist).map((part, i) =>
    part.name ? (
      <button
        key={i}
        className="artistLink"
        title={'搜索歌手：' + part.name}
        aria-label={'搜索歌手 ' + part.name}
        onClick={() => onSearch(part.name)}
      >
        {part.name}
      </button>
    ) : (
      part.text
    ),
  );
}
