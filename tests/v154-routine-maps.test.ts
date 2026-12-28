// 1.54: a map for one training in a routine.
import { describe, expect, it, vi } from 'vitest';

const rlj = vi.hoisted(() => {
  const calls: string[] = [];
  const w = { rlj: new Proxy({}, { get: (_t, k) => (...a: unknown[]) => (k === 'mapsLoad' && calls.push(String(a[0])), Promise.resolve(null)) }), addEventListener() {}, setTimeout, clearTimeout, matchMedia: () => ({ matches: false, addEventListener() {} }) };
  vi.stubGlobal('window', w);
  return { calls };
});

import { createDefaultData, createRoutine, createSeason, findOrCreateActivity, normalizeData, startRoutineOnDay } from '../src/renderer/lib/journal';
import { itemPlace, placeOf, prepare } from '../src/renderer/lib/maps';
import { startRoutineItemTimer } from '../src/renderer/lib/routineTimer';
import { useStore } from '../src/renderer/store';
import { EMPTY_MAPS, type MapItem, type MapsState } from '../src/shared/maps';

const map = (name: string): MapItem => ({ id: name, path: `D:\\Maps\\${name}.upk`, file: `${name}.upk`, name, ext: 'UPK', size: 1, modified: 1 });
const rings = map('Rings');
const dribble = map('Dribble');
const maps: MapsState = { ...EMPTY_MAPS, dir: 'D:\\Maps', dirOk: true, underpass: 'original', maps: [rings, dribble] };

function setup() {
  const data = createDefaultData();
  data.settings.trainingMaps = 'load';
  const air = findOrCreateActivity(data, 'sec-training', 'Air dribbles', 'time');
  air.place = placeOf(rings);
  const base = { activityId: air.id, minutes: 10 };
  const routine = createRoutine(data, 'Mix', [base, { ...base, place: placeOf(dribble) }, { ...base, place: { kind: 'none' } }, { ...base, place: { kind: 'freeplay' } }]);
  const season = createSeason(data, 25, '2026-12-09', 30);
  const day = season.days[0];
  return { data, air, routine, season, day, dr: startRoutineOnDay(day, routine) };
}

describe('a map for one training in a routine', () => {
  it('wins over the training’s own map; without one that map is used', () => {
    const { air, dr } = setup();
    expect(dr.items.map((i) => itemPlace(i, air))).toEqual([placeOf(rings), placeOf(dribble), undefined, { kind: 'freeplay' }]);
    delete air.place;
    expect(itemPlace(dr.items[0], air)).toBeUndefined();
    expect(itemPlace(dr.items[1], air)).toEqual(placeOf(dribble));
  });

  it('survives a save, in the routine and on the day; broken ones are dropped', () => {
    const { data, routine, dr } = setup();
    (routine.items[3] as any).place = { kind: 'map' };
    (dr.items[3] as any).place = 'x';
    const back = normalizeData(JSON.parse(JSON.stringify(data)));
    const want = [undefined, placeOf(dribble), { kind: 'none' }, undefined];
    expect(back.routines[0].items.map((i) => i.place)).toEqual(want);
    expect(back.seasons[0].days[0].routines![0].items.map((i) => i.place)).toEqual(want);
  });

  it('is loaded when the routine gets to that training', async () => {
    const { data, season, day, dr } = setup();
    useStore.setState({ data, maps, timer: null, liveStatus: { state: 'connected', inMatch: false } });
    const start = (n: number) => startRoutineItemTimer({ seasonId: season.id, dayId: day.id, dayRoutineId: dr.id, itemId: dr.items[n].id });
    await start(0);
    await start(1);
    await start(2);
    expect(rlj.calls).toEqual(['Rings', 'Dribble']);
    await start(3);
    expect(rlj.calls).toEqual(['Rings', 'Dribble']);
    expect(useStore.getState().prompt?.title).toBe('Air dribbles: Free Play');
  });

  it('asks again for the same training on another map', () => {
    const { data, air } = setup();
    data.settings.trainingMaps = 'ask';
    const ask = (m: MapItem) => prepare(data, { ...air, place: placeOf(m) }, maps, { state: 'connected', inMatch: false });
    const [a, b] = [ask(rings), ask(dribble)];
    expect(a.do === 'ask' && b.do === 'ask' && a.prompt.id !== b.prompt.id).toBe(true);
  });
});
