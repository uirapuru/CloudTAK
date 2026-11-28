import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createNotification } = vi.hoisted(() => ({
    createNotification: vi.fn(async () => undefined),
}));

vi.mock('../base/notification.ts', () => ({
    default: { create: createNotification },
    NotificationType: { Contact: 'Contact' },
}));

import { db } from '../database.ts';
import AtlasDatabase from '../workers/atlas-database.ts';
import FeatureOutbox from '../base/feature-outbox.ts';
import FeatureWriter from '../base/feature-writer.ts';
import HiddenAccounts from '../base/hidden-accounts.ts';
import COT from '../base/cot.ts';
import type Atlas from '../workers/atlas.ts';
import type { InputFeature } from '../types.ts';
import type { Polygon } from 'geojson';

let keys = new Set<string>();
let failFetch = false;

function skittle(uid: string, coordinates: [number, number] = [1, 2]): InputFeature {
    const now = Date.now();

    return {
        id: uid,
        type: 'Feature',
        path: '/',
        properties: {
            type: 'a-f-G-E-V-C',
            how: 'm-g',
            callsign: uid,
            group: { name: 'Cyan', role: 'Team Member' },
            time: new Date(now).toISOString(),
            start: new Date(now).toISOString(),
            stale: new Date(now + 60 * 60 * 1000).toISOString(),
        },
        geometry: { type: 'Point', coordinates },
    } as unknown as InputFeature;
}

function setup(): AtlasDatabase {
    const atlas = {
        token: 'token',
        postMessage: vi.fn(async () => {}),
        profile: {
            uid: () => 'me',
            display_stale: { value: 'Immediate' },
            creator: async () => ({ uid: 'me', type: 'a-f-G-E-V-C', callsign: 'ME', time: '2026-01-01T00:00:00Z' }),
        },
    } as unknown as Atlas;

    vi.spyOn(FeatureOutbox, 'push').mockResolvedValue(true);

    return new AtlasDatabase(atlas);
}

function addedIds(diff: { add?: Array<{ id?: unknown }> }): unknown[] {
    return (diff.add ?? []).map((f) => f.id);
}

function updatedIds(diff: { update?: Array<{ id: unknown }> }): unknown[] {
    return (diff.update ?? []).map((f) => f.id);
}

beforeEach(async () => {
    keys = new Set();
    failFetch = false;
    vi.spyOn(HiddenAccounts, 'keys').mockImplementation(async (opts) => {
        if (failFetch) {
            if (opts?.throwOnError) throw new Error('offline');
            return new Set();
        }
        return new Set(keys);
    });
    createNotification.mockClear();
    FeatureWriter.reset();
    await db.feature.clear();
    await db.contact.clear();
    FeatureOutbox.pending.clear();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('AtlasDatabase hidden accounts', () => {
    it('hidden account SA marker is not added to the map diff', async () => {
        await db.contact.put({ uid: 'U1', notes: 'bot', callsign: 'U1' } as never);
        keys = new Set(['bot']);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('U1'), { skipMissionLookup: true });
        await store.add(skittle('U2'), { skipMissionLookup: true });

        const diff = await store.diff();
        expect(addedIds(diff)).not.toContain(COT.vectorId('U1'));
        expect(addedIds(diff)).toContain(COT.vectorId('U2'));
        // Presentation only: the data stays
        expect(store.cots.has('U1')).toBe(true);
    });

    it('snapshot omits a hidden account', async () => {
        await db.contact.put({ uid: 'U1', notes: 'bot', callsign: 'U1' } as never);
        keys = new Set(['bot']);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('U1'), { skipMissionLookup: true });
        await store.add(skittle('U2'), { skipMissionLookup: true });

        const ids = (await store.snapshot()).map((f) => f.id);
        expect(ids).not.toContain(COT.vectorId('U1'));
        expect(ids).toContain(COT.vectorId('U2'));
    });

    it('position updates of a hidden marker never reach the diff', async () => {
        await db.contact.put({ uid: 'U1', notes: 'bot', callsign: 'U1' } as never);
        keys = new Set(['bot']);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('U1'), { skipMissionLookup: true });
        await store.diff();

        await store.add(skittle('U1', [3, 4]), { skipMissionLookup: true });
        const diff = await store.diff();

        expect(addedIds(diff)).not.toContain(COT.vectorId('U1'));
        expect(updatedIds(diff)).not.toContain(COT.vectorId('U1'));
    });

    it('isAccountHidden ignores case like the contact lists (keys come lowercased)', async () => {
        await db.contact.put({ uid: 'U7', notes: 'Jan', callsign: 'U7' } as never);
        keys = new Set(['jan']);
        const store = setup();
        await store.refreshHiddenAccounts();

        expect(store.isAccountHidden('U7')).toBe(true);
        expect(store.isAccountHidden('ANDROID-CloudTAK-JAN')).toBe(true);
        expect(store.isAccountHidden('ANDROID-CloudTAK-janek')).toBe(false);
    });

    it('hidden by uid without a contact entry', async () => {
        keys = new Set(['ANDROID-CloudTAK-bot2', 'bot3']);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('ANDROID-CloudTAK-bot2'), { skipMissionLookup: true });
        await store.add(skittle('ANDROID-CloudTAK-bot3'), { skipMissionLookup: true });

        const diff = await store.diff();
        expect(addedIds(diff)).not.toContain(COT.vectorId('ANDROID-CloudTAK-bot2'));
        expect(addedIds(diff)).not.toContain(COT.vectorId('ANDROID-CloudTAK-bot3'));
        expect(store.isAccountHidden('ANDROID-CloudTAK-bot2')).toBe(true);
        expect(store.isAccountHidden('ANDROID-CloudTAK-bot3')).toBe(true);
    });

    it('unhiding re-adds the marker on the next diff', async () => {
        await db.contact.put({ uid: 'U1', notes: 'bot', callsign: 'U1' } as never);
        keys = new Set(['bot']);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('U1'), { skipMissionLookup: true });
        expect(addedIds(await store.diff())).not.toContain(COT.vectorId('U1'));

        keys = new Set();
        await store.refreshHiddenAccounts();

        expect(addedIds(await store.diff())).toContain(COT.vectorId('U1'));
    });

    it('hiding a visible marker removes it on the next diff', async () => {
        await db.contact.put({ uid: 'U1', notes: 'bot', callsign: 'U1' } as never);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('U1'), { skipMissionLookup: true });
        expect(addedIds(await store.diff())).toContain(COT.vectorId('U1'));

        keys = new Set(['bot']);
        await store.refreshHiddenAccounts();

        const diff = await store.diff();
        expect(diff.remove).toContain(COT.vectorId('U1'));
        expect(store.cots.has('U1')).toBe(true);

        // Stays off the map on later diffs
        await store.add(skittle('U1', [3, 4]), { skipMissionLookup: true });
        const later = await store.diff();
        expect(addedIds(later)).not.toContain(COT.vectorId('U1'));
        expect(updatedIds(later)).not.toContain(COT.vectorId('U1'));
    });

    it('no online notification for a hidden contact', async () => {
        keys = new Set(['bot']);
        const store = setup();
        await store.refreshHiddenAccounts();

        await store.add(skittle('ANDROID-CloudTAK-bot'), { skipMissionLookup: true });
        expect(createNotification).not.toHaveBeenCalled();

        await store.add(skittle('U9'), { skipMissionLookup: true });
        expect(createNotification).toHaveBeenCalledTimes(1);
    });

    async function hiddenU1(): Promise<AtlasDatabase> {
        await db.contact.put({ uid: 'U1', notes: 'bot', callsign: 'U1' } as never);
        keys = new Set(['bot']);
        const store = setup();
        await store.refreshHiddenAccounts();
        await store.add(skittle('U1'), { skipMissionLookup: true });
        await store.add(skittle('U2'), { skipMissionLookup: true });
        return store;
    }

    it('search skips a hidden account', async () => {
        const store = await hiddenU1();
        const ids = [...await store.search('U')].map((c) => c.id);
        expect(ids).not.toContain('U1');
        expect(ids).toContain('U2');
    });

    it('map snapshot for chat skips a hidden account', async () => {
        const store = await hiddenU1();
        const ids = (await store.snapshotFeatures()).map((f) => f.id);
        expect(ids).not.toContain('U1');
        expect(ids).toContain('U2');
    });

    it('filter skips a hidden account unless includeHidden', async () => {
        const store = await hiddenU1();
        const filtered = [...await store.filter('$exists(properties.group)')].map((c) => c.id);
        expect(filtered).not.toContain('U1');
        expect(filtered).toContain('U2');

        const raw = [...await store.filter('$exists(properties.group)', { includeHidden: true })].map((c) => c.id);
        expect(raw).toContain('U1');
    });

    it('filterRemove still reaches a hidden account', async () => {
        const store = await hiddenU1();
        vi.spyOn(store, 'remove').mockResolvedValue(undefined);
        await store.filterRemove('properties.callsign = "U1"', { skipNetwork: true });
        expect(store.remove).toHaveBeenCalledWith('U1', expect.anything());
    });

    it('lasso touching skips a hidden account', async () => {
        const store = await hiddenU1();
        const poly = { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 3], [0, 3], [0, 0]]] } as Polygon;
        const ids = [...await store.touching(poly)].map((c) => c.id);
        expect(ids).not.toContain('U1');
        expect(ids).toContain('U2');
    });

    it('a failed key fetch keeps the last known hidden set', async () => {
        const store = await hiddenU1();
        await store.diff();

        failFetch = true;
        await store.refreshHiddenAccounts();

        expect(store.isAccountHidden('U1')).toBe(true);
        expect(addedIds(await store.diff())).not.toContain(COT.vectorId('U1'));
    });

    it('a stale refresh completing late does not override a newer one', async () => {
        const store = await hiddenU1();
        await store.diff();

        let release!: (v: Set<string>) => void;
        vi.mocked(HiddenAccounts.keys)
            .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }))
            .mockImplementationOnce(async () => new Set(['bot']));

        // Older refresh would unhide, newer keeps it hidden
        const older = store.refreshHiddenAccounts();
        await store.refreshHiddenAccounts();
        release(new Set());
        await older;

        expect(store.isAccountHidden('U1')).toBe(true);
        expect(addedIds(await store.diff())).not.toContain(COT.vectorId('U1'));
    });

    it('unhide and stale delete in the same diff leave no marker', async () => {
        const store = await hiddenU1();
        await store.diff();

        const cot = store.cots.get('U1')!;
        cot.properties.stale = new Date(Date.now() - 1000).toISOString();

        keys = new Set();
        await store.refreshHiddenAccounts();

        const diff = await store.diff();
        expect(addedIds(diff)).not.toContain(COT.vectorId('U1'));
        expect(diff.remove).toContain(COT.vectorId('U1'));
        expect(store.cots.has('U1')).toBe(false);
    });
});
