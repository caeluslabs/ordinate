// Translate the original hash router, including pinned links shared before Starlight.
import { demos } from './demos.js';
import { latestStable } from './versions.js';
import releases from '../../../../docs/releases/index.json';
const query = new URLSearchParams(location.search).get('version') ?? 'next';
const version = query === 'latest' ? latestStable(releases) : query;
const archived = version !== 'next';
const base = archived ? '/docs/v/' + version + '/' : '/docs/';
const route = location.hash.slice(1).split('/');
const detail =
  route[1] &&
  Object.keys(demos).some((type) => type.toLowerCase() === route[1]?.replaceAll('-', ''));
const page =
  !archived && route[0] === 'charts' && detail ? route.splice(0, 2).join('/') : route.shift();
const path = !page || page === (archived ? 'release' : 'introduction') ? '' : page + '/';
if (archived && !releases.some((item) => item.version === version)) {
  location.replace('/docs/unavailable/');
} else {
  const target =
    base + (/^[a-z0-9/-]*$/.test(path) ? path : '') + (route.length ? '#' + route.join('/') : '');
  if (target !== location.pathname + location.search + location.hash) location.replace(target);
}
