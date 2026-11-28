import { std } from '../std.ts';

type ContactLike = { uid: string; notes?: string | null };

const CLOUDTAK_UID_PREFIX = 'ANDROID-CloudTAK-';

/**
 * Hiding is presentation only: the key is the OTS account name (contact `notes`) or a uid.
 */
export function isHiddenContact(keys: ReadonlySet<string>, contact: ContactLike): boolean {
    if (keys.size === 0) return false;
    if (keys.has(contact.uid)) return true;

    const notes = (contact.notes ?? '').trim();
    if (notes && keys.has(notes)) return true;

    if (contact.uid.startsWith(CLOUDTAK_UID_PREFIX) && keys.has(contact.uid.slice(CLOUDTAK_UID_PREFIX.length))) {
        return true;
    }

    return false;
}

export function hiddenUids(keys: ReadonlySet<string>, contacts: ContactLike[]): Set<string> {
    return new Set(contacts.filter((c) => isHiddenContact(keys, c)).map((c) => c.uid));
}

export default class HiddenAccounts {
    private static cached: Promise<Set<string>> | undefined;

    /**
     * By default a failed fetch yields an empty set (fail-open). With
     * `throwOnError` the error is rethrown so a caller can keep its last known set.
     */
    static async keys(opts: { refresh?: boolean, throwOnError?: boolean } = {}): Promise<Set<string>> {
        if (!this.cached || opts.refresh) {
            const pending = (async () => {
                const res = await std('/api/hidden-accounts') as { items?: Array<{ key: string }> };
                return new Set((res.items ?? []).map((i) => i.key));
            })();
            this.cached = pending;
            // A failed fetch is not cached: the next keys() retries
            pending.catch(() => { if (this.cached === pending) this.cached = undefined; });
        }

        try {
            return await this.cached;
        } catch (err) {
            if (opts.throwOnError) throw err;
            console.error('Failed to load hidden accounts', err);
            return new Set<string>();
        }
    }

    static async filter<T extends ContactLike>(contacts: T[]): Promise<T[]> {
        const keys = await this.keys();
        return contacts.filter((c) => !isHiddenContact(keys, c));
    }

    static reset(): void {
        this.cached = undefined;
    }
}
