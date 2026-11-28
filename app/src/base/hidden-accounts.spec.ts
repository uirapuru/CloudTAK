import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { std } = vi.hoisted(() => ({
    std: vi.fn(async (...args: unknown[]): Promise<unknown> => { void args; return {}; }),
}));

vi.mock('../std.ts', () => ({
    std,
    server: {},
    stdurl: (url: string) => new URL(url, 'http://localhost'),
    getRuntimeToken: async () => null,
    downloadUrl: vi.fn(),
}));

import { db } from '../database.ts';
import ContactManager from './contact.ts';
import HiddenAccounts, { isHiddenContact } from './hidden-accounts.ts';

const contacts = [
    { uid: 'A1', callsign: 'Bot', notes: 'bot' },
    { uid: 'ANDROID-xyz', callsign: 'Xyz', notes: '' },
    { uid: 'ANDROID-CloudTAK-bot2', callsign: 'Bot2', notes: '' },
    { uid: 'A4', callsign: 'Jan', notes: 'jan' },
];

describe('hidden accounts', () => {
    beforeEach(async () => {
        std.mockReset();
        std.mockResolvedValue({ items: [
            { key: 'bot', created: '', username: 'a' },
            { key: 'ANDROID-xyz', created: '', username: 'a' },
            { key: 'bot2', created: '', username: 'a' },
        ] });
        HiddenAccounts.reset();
        await db.contact.clear();
        await db.contact.bulkPut(contacts as never);
        await db.cache.put({ key: 'contact', updated: Date.now() } as never);
    });

    it('isHiddenContact matches notes, direct uid and ANDROID-CloudTAK uid', () => {
        const keys = new Set(['bot', 'ANDROID-xyz']);
        expect(isHiddenContact(keys, { uid: 'A1', notes: 'bot' })).toBe(true);
        expect(isHiddenContact(keys, { uid: 'ANDROID-xyz', notes: '' })).toBe(true);
        expect(isHiddenContact(keys, { uid: 'ANDROID-CloudTAK-bot', notes: '' })).toBe(true);
        expect(isHiddenContact(keys, { uid: 'A2', notes: ' ' })).toBe(false);
        expect(isHiddenContact(keys, { uid: 'A3', notes: 'jan' })).toBe(false);
    });

    it('list hides by notes, direct uid and ANDROID-CloudTAK uid', async () => {
        const list = await ContactManager.list();
        expect(list.map((c) => c.callsign)).toEqual(['Jan']);
    });

    it('liveCount skips hidden contacts', async () => {
        const first = await new Promise<number>((resolve, reject) => {
            const sub = ContactManager.liveCount().subscribe({
                next: (n) => { sub.unsubscribe(); resolve(n); },
                error: reject,
            });
        });
        expect(first).toBe(1);
    });

    it('getByCallsign still finds a hidden contact', async () => {
        expect((await ContactManager.getByCallsign('Bot'))?.uid).toBe('A1');
    });

    it('fetch error shows everything', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        std.mockRejectedValue(new Error('boom'));
        expect(await ContactManager.list()).toHaveLength(4);
        expect(err).toHaveBeenCalled();
        err.mockRestore();
    });

    it('keys is fetched once until refresh', async () => {
        await HiddenAccounts.keys();
        await HiddenAccounts.keys();
        expect(std).toHaveBeenCalledTimes(1);
        await HiddenAccounts.keys({ refresh: true });
        expect(std).toHaveBeenCalledTimes(2);
    });

    it('a failed fetch is retried on the next call', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        std.mockRejectedValueOnce(new Error('boom'));
        expect((await HiddenAccounts.keys()).size).toBe(0);
        expect((await HiddenAccounts.keys()).has('bot')).toBe(true);
        expect(std).toHaveBeenCalledTimes(2);
        err.mockRestore();
    });

    it('throwOnError rethrows a failed fetch instead of an empty set', async () => {
        std.mockRejectedValueOnce(new Error('boom'));
        await expect(HiddenAccounts.keys({ throwOnError: true })).rejects.toThrow('boom');
        expect((await HiddenAccounts.keys()).has('bot')).toBe(true);
    });

    it('count and listAll', async () => {
        expect(await ContactManager.count()).toBe(1);
        expect(await ContactManager.listAll()).toHaveLength(4);
    });
});
