import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import type { Club } from '../game/types';
import { Crest } from './Crest';

const cache = new Map<string, string>();

/** Club badge as an image URL: the custom badge if one was designed, else the generated crest. */
export function crestDataUrl(club: Club, size = 256): string {
  if (club.customBadge) return club.customBadge;
  const key = `${club.id}|${size}|${club.colors.primary}|${club.crest.pattern}`;
  let url = cache.get(key);
  if (!url) {
    let svg = renderToStaticMarkup(createElement(Crest, { club, size }));
    if (!svg.includes('xmlns=')) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    cache.set(key, url);
  }
  return url;
}
