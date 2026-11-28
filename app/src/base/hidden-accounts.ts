import Dexie from 'dexie';
import { std } from '../std.ts';
import { db } from '../database.ts';

type ContactLike = { uid: string; notes?: string | null };

const CLOUDTAK_UID_PREFIX = 'ANDROID-CloudTAK-';

/** Main thread re-fetches the list after this long (the worker refreshes on each Contact sync). */
export const HIDDEN_ACCOUNTS_TTL_MS = 60 * 1000;

/**
 * Last fetched key set, shared between the worker and the main thread through
 * Dexie: a liveQuery that reads it (filter()) re-runs as soon as any context
 * stores a changed set, so contact lists follow the map without a reload.
 */
export const HIDDEN_ACCOUNTS_KV_KEY = 'taklab::hidden-accounts';

function has(keys: ReadonlySet<string>, value: string): boolean {
    return keys.has(value) || keys.has(value.toLowerCase());
}

/**
 * Hiding is presentation only: the key is the OTS account name (contact `notes`) or a uid.
 * OTS matches account names case-insensitively, so keys() lowercases the keys
 * and the contact side is compared lowercased as well.
 */
export function isHiddenContact(keys: ReadonlySet<string>, contact: ContactLike): boolean {
    if (keys.size === 0) return false;
    if (has(keys, contact.uid)) return true;

    const notes = (contact.notes ?? '').trim();
    if (notes && has(keys, notes)) return true;

    if (
        contact.uid.toLowerCase().startsWith(CLOUDTAK_UID_PREFIX.toLowerCase())
        && has(keys, contact.uid.slice(CLOUDTAK_UID_PREFIX.length))
    ) {
        return true;
    }

    return false;
}

export function hiddenUids(keys: ReadonlySet<string>, contacts: ContactLike[]): Set<string> {
    return new Set(contacts.filter((c) => isHiddenContact(keys, c)).map((c) => c.uid));
}

function serialize(keys: ReadonlySet<string>): string {
    return JSON.stringify([...keys].sort());
}

function parse(value: string | undefined): Set<string> | undefined {
    if (!value) return undefined;
    try {
        const list = JSON.parse(value) as unknown;
        if (!Array.isArray(list)) return undefined;
        return new Set(list.filter((k): k is string => typeof k === 'string'));
    } catch {
        return undefined;
    }
}

export default class HiddenAccounts {
    private static cached: Promise<Set<string>> | undefined;
    private static fetchedAt = 0;
    // serialize() of the set held in `cached` once it resolved
    private static current: string | undefined;
    private static generation = 0;

    /**
     * By default a failed fetch yields an empty set (fail-open). With
     * `throwOnError` the error is rethrown so a caller can keep its last known set.
     */
    static async keys(opts: { refresh?: boolean, throwOnError?: boolean } = {}): Promise<Set<string>> {
        const stale = Date.now() - this.fetchedAt >= HIDDEN_ACCOUNTS_TTL_MS;
        if (!this.cached || opts.refresh || stale) {
            const generation = ++this.generation;
            const pending = (async () => {
                const res = await std('/api/hidden-accounts') as { items?: Array<{ key: string }> };
                const keys = new Set((res.items ?? []).map((i) => i.key.toLowerCase()));
                // Only the latest fetch, not overtaken by an adopted shared set, is shared
                if (generation === this.generation) {
                    this.current = serialize(keys);
                    this.share(this.current);
                }
                return keys;
            })();
            this.cached = pending;
            this.fetchedAt = Date.now();
            // A failed fetch is not cached: the next keys() retries
            pending.catch(() => {
                if (this.cached === pending) {
                    this.cached = undefined;
                    this.fetchedAt = 0;
                }
            });
        }

        try {
            return await this.cached;
        } catch (err) {
            if (opts.throwOnError) throw err;
            console.error('Failed to load hidden accounts', err);
            return new Set<string>();
        }
    }

    /**
     * Inside a liveQuery this also subscribes to the shared key set, so the
     * view re-evaluates when another context (the worker) fetched a new one.
     */
    static async filter<T extends ContactLike>(contacts: T[]): Promise<T[]> {
        await this.adoptShared();
        const keys = await this.keys();
        return contacts.filter((c) => !isHiddenContact(keys, c));
    }

    static reset(): void {
        this.cached = undefined;
        this.fetchedAt = 0;
        this.current = undefined;
    }

    /** Take a newer set stored by another context instead of waiting for the TTL. */
    private static async adoptShared(): Promise<void> {
        let value: string | undefined;
        try {
            value = (await db.kv.get(HIDDEN_ACCOUNTS_KV_KEY))?.value;
        } catch (err) {
            console.error('Failed to read shared hidden accounts', err);
            return;
        }
        const shared = parse(value);
        if (!shared || value === this.current) return;
        this.current = value;
        this.generation++;
        this.cached = Promise.resolve(shared);
        this.fetchedAt = Date.now();
    }

    /** Store a changed set for the other contexts; detached from any liveQuery in progress. */
    private static share(value: string): void {
        void Dexie.ignoreTransaction(async () => {
            const stored = (await db.kv.get(HIDDEN_ACCOUNTS_KV_KEY))?.value;
            if (stored !== value) await db.kv.put({ key: HIDDEN_ACCOUNTS_KV_KEY, value });
        }).catch((err: unknown) => {
            console.error('Failed to share hidden accounts', err);
        });
    }
}
