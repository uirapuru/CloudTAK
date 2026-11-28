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

let keys = new Set<string>();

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
    vi.spyOn(HiddenAccounts, 'keys').mockImplementation(async () => new Set(keys));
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
});
