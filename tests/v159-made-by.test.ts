// 1.59: the Updates page says who made each update.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as any).window = { rlj: { version: async () => '1.59.0' } };
});

import { compareVersions, newerUpdates, UPDATES } from '../src/renderer/lib/changelog';
import { UpdatesList } from '../src/renderer/pages/UpdatesPage';

const by = (version: string, app?: string) => UPDATES.find((u) => u.version === version && u.app === app)?.by;

describe('who made an update', () => {
  it('is known for every update up to 1.59.0', () => {
    expect(UPDATES.filter((u) => compareVersions(u.version, '1.59.0') <= 0 && !u.by).map((u) => u.version)).toEqual([]);
    expect(['1.0.0', '1.10.2', '1.51.0', '1.52.0', '1.53.0', '1.55.0'].map((v) => by(v))).toEqual(Array(6).fill('Skully'));
    expect(['1.49.0', '1.50.0', '1.54.0', '1.54.1', '1.54.2', '1.56.0', '1.57.0', '1.58.0', '1.59.0'].map((v) => by(v))).toEqual(Array(9).fill('Ascend'));
    expect([by('1.44.0', 'classic'), by('1.44.0', 'newpath')]).toEqual(['Skully', 'Ascend']);
  });

  it('comes from the release notes, and is left out when they do not say', () => {
    const notes = { 'v9.0.0.md': '- **Bold**\n\n<!-- 2027-01-02 Skully -->', 'v9.1.0.md': '- **Bold**\n\n<!-- 2027-01-03 -->' };
    expect(newerUpdates(notes, '1.50.0').map((u) => [u.date, u.by])).toEqual([['2027-01-03', undefined], ['2027-01-02', 'Skully']]);
  });

  it('shows on the page', () => {
    const html = renderToStaticMarkup(createElement(UpdatesList, { version: '1.59.0', which: 'all', onWhich: () => undefined }));
    expect(html).toContain('<span class="upd-by ascend">by Ascend</span>');
    expect(html).toContain('<span class="upd-by skully">by Skully</span>');
  });
});
