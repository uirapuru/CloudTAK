import type { RtcKind } from './message.ts';

/**
 * taklab: prywatne grupy głosowe, przeniesione z wtyczki (PrivateGroup, GroupBook, MeshPolicy,
 * FloorControl). Skład zmienia tylko założyciel, każda zmiana podnosi wersję; członek przyjmuje
 * skład tylko od założyciela i tylko nowszy.
 */

export const MAX_MEMBERS = 8;
export const RESYNC_MS = 60_000;
export const STORE_KEY = 'taklab.groups';

export type Member = { uid: string; callsign: string };

export type PrivateGroup = {
    id: string;
    name: string;
    founder: string;
    version: number;
    members: Member[];
    deleted?: boolean;
};

export function createGroup(id: string, name: string, founder: Member): PrivateGroup {
    return { id, name, founder: founder.uid, version: 1, members: [founder] };
}

export function hasMember(g: PrivateGroup, uid: string): boolean {
    return g.members.some((m) => m.uid === uid);
}

export function withMember(g: PrivateGroup, m: Member): PrivateGroup {
    if (hasMember(g, m.uid)) return g;
    if (g.members.length >= MAX_MEMBERS) throw new Error(`Grupa ma już ${MAX_MEMBERS} osób`);
    return { ...g, version: g.version + 1, members: [...g.members, m] };
}

export function withoutMember(g: PrivateGroup, uid: string): PrivateGroup {
    if (uid === g.founder) throw new Error('Założyciel nie wychodzi z własnej grupy');
    if (!hasMember(g, uid)) return g;
    return { ...g, version: g.version + 1, members: g.members.filter((m) => m.uid !== uid) };
}

/** Null, gdy czegoś brakuje albo założyciel nie jest członkiem (jak PrivateGroup.fromJson). */
export function groupFromJson(o: unknown): PrivateGroup | null {
    if (!o || typeof o !== 'object') return null;
    const r = o as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id || typeof r.founder !== 'string') return null;
    if (typeof r.version !== 'number' || !Number.isInteger(r.version) || r.version < 1) return null;
    if (!Array.isArray(r.members)) return null;
    const members: Member[] = [];
    for (const m of r.members.slice(0, MAX_MEMBERS)) {
        if (!m || typeof m !== 'object' || typeof (m as Member).uid !== 'string') return null;
        const uid = (m as Member).uid;
        const callsign = typeof (m as Member).callsign === 'string' ? (m as Member).callsign : uid;
        members.push({ uid, callsign });
    }
    if (!members.some((m) => m.uid === r.founder)) return null;
    return {
        id: r.id,
        name: typeof r.name === 'string' ? r.name : '',
        founder: r.founder,
        version: r.version,
        members,
        ...(r.deleted === true ? { deleted: true } : {}),
    };
}

export function groupToJson(g: PrivateGroup): Record<string, unknown> {
    return {
        id: g.id, name: g.name, founder: g.founder, version: g.version,
        members: g.members.map((m) => ({ uid: m.uid, callsign: m.callsign })),
        ...(g.deleted ? { deleted: true } : {}),
    };
}

export interface GroupStorage {
    all(): PrivateGroup[];
    get(id: string): PrivateGroup | null;
    put(g: PrivateGroup): void;
    remove(id: string): void;
}

/** Grupy w localStorage przeglądarki (jak preferencje ATAK we wtyczce). */
export class LocalGroupStorage implements GroupStorage {
    constructor(private readonly storage: Storage = localStorage, private readonly key = STORE_KEY) {}

    all(): PrivateGroup[] {
        try {
            const raw: unknown = JSON.parse(this.storage.getItem(this.key) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw.map(groupFromJson).filter((g): g is PrivateGroup => g !== null);
        } catch {
            return [];
        }
    }

    get(id: string): PrivateGroup | null {
        return this.all().find((g) => g.id === id) || null;
    }

    put(g: PrivateGroup): void {
        const next = this.all().filter((x) => x.id !== g.id);
        next.push(g);
        this.storage.setItem(this.key, JSON.stringify(next.map(groupToJson)));
    }

    remove(id: string): void {
        this.storage.setItem(this.key, JSON.stringify(this.all().filter((g) => g.id !== id).map(groupToJson)));
    }
}

export interface GroupOut {
    send(kind: RtcKind, groupId: string, dest: string, data: Record<string, unknown>): void;
    changed(): void;
}

export class GroupBook {
    private readonly lastSync = new Map<string, number>();

    constructor(
        readonly selfUid: string,
        private readonly selfCallsign: string,
        private readonly store: GroupStorage,
        private readonly out: GroupOut,
        private readonly now: () => number = Date.now,
        private readonly makeId: () => string = () => crypto.randomUUID(),
    ) {}

    groups(): PrivateGroup[] { return this.store.all(); }

    get(id: string): PrivateGroup | null { return this.store.get(id); }

    isFounder(g: PrivateGroup | null): boolean { return !!g && g.founder === this.selfUid; }

    create(name: string): PrivateGroup {
        const g = createGroup(this.makeId(), name, { uid: this.selfUid, callsign: this.selfCallsign });
        this.store.put(g);
        this.out.changed();
        return g;
    }

    add(groupId: string, m: Member): boolean {
        const g = this.store.get(groupId);
        if (!g || !this.isFounder(g) || hasMember(g, m.uid)) return false;
        this.publish(withMember(g, m), null);
        return true;
    }

    remove(groupId: string, uid: string): boolean {
        const g = this.store.get(groupId);
        if (!g || !this.isFounder(g) || uid === this.selfUid || !hasMember(g, uid)) return false;
        this.publish(withoutMember(g, uid), uid);
        return true;
    }

    delete(groupId: string): boolean {
        const g = this.store.get(groupId);
        if (!g || !this.isFounder(g)) return false;
        const d: PrivateGroup = { ...g, version: g.version + 1, deleted: true };
        for (const m of g.members) if (m.uid !== this.selfUid) this.sync(d, m.uid);
        this.store.remove(groupId);
        this.out.changed();
        return true;
    }

    leave(groupId: string): boolean {
        const g = this.store.get(groupId);
        if (!g || this.isFounder(g)) return false;
        this.out.send('group-leave', groupId, g.founder, {});
        this.store.remove(groupId);
        this.out.changed();
        return true;
    }

    onMessage(kind: RtcKind, groupId: string, from: string, data: Record<string, unknown>): void {
        if (kind === 'group-sync') {
            this.onSync(groupId, from, data.group);
        } else if (kind === 'group-leave') {
            const g = this.store.get(groupId);
            if (g && this.isFounder(g) && hasMember(g, from) && from !== this.selfUid) this.publish(withoutMember(g, from), null);
        }
    }

    onSeen(uid: string): void {
        if (uid === this.selfUid) return;
        const now = this.now();
        for (const g of this.store.all()) {
            if (!this.isFounder(g) || !hasMember(g, uid)) continue;
            const last = this.lastSync.get(`${g.id}/${uid}`);
            if (last !== undefined && now - last < RESYNC_MS) continue;
            this.sync(g, uid);
        }
    }

    private onSync(groupId: string, from: string, raw: unknown): void {
        const g = groupFromJson(raw);
        if (!g || g.id !== groupId || g.founder !== from) return;
        const local = this.store.get(groupId);
        if (local && (local.founder !== from || local.version >= g.version)) return;
        if (g.deleted || !hasMember(g, this.selfUid)) {
            if (local) {
                this.store.remove(groupId);
                this.out.changed();
            }
            return;
        }
        this.store.put(g);
        this.out.changed();
    }

    private publish(next: PrivateGroup, removedUid: string | null): void {
        this.store.put(next);
        for (const m of next.members) if (m.uid !== this.selfUid) this.sync(next, m.uid);
        if (removedUid) this.sync(next, removedUid);
        this.out.changed();
    }

    private sync(g: PrivateGroup, uid: string): void {
        this.lastSync.set(`${g.id}/${uid}`, this.now());
        this.out.send('group-sync', g.id, uid, { group: groupToJson(g) });
    }
}

export type OfferDecision = 'accept' | 'refuse' | 'ignore';

export const MeshPolicy = {
    iOffer(self: string, peer: string): boolean {
        return self < peer;
    },

    onOffer(local: PrivateGroup | null, from: string, theirVersion: number): OfferDecision {
        if (!local || !hasMember(local, from)) return 'ignore';
        if (theirVersion < local.version) return 'refuse';
        if (theirVersion > local.version) return 'ignore';
        return 'accept';
    },

    toConnect(g: PrivateGroup | null, self: string, connected: Set<string>, available: Set<string>): string[] {
        if (!g) return [];
        return g.members
            .map((m) => m.uid)
            .filter((uid) => uid !== self && !connected.has(uid) && available.has(uid) && MeshPolicy.iOffer(self, uid))
            .sort();
    },

    toClose(g: PrivateGroup | null, connected: Set<string>): string[] {
        return [...connected].filter((uid) => !g || !hasMember(g, uid)).sort();
    },
};

/** Kto nadaje: najmniejsza para (chwila naciśnięcia, uid), wszędzie ten sam wynik. */
export class FloorControl {
    private readonly others = new Map<string, number>();
    private mine: number | null = null;
    private lost = false;

    constructor(private readonly self: string) {}

    press(at: number): boolean {
        const h = this.holder();
        if (h !== null && h !== this.self) return false;
        this.mine = at;
        this.lost = false;
        return true;
    }

    release(): void {
        this.mine = null;
        this.lost = false;
    }

    onTalk(uid: string, on: boolean, at: number): void {
        if (uid === this.self) return;
        if (on) this.others.set(uid, at);
        else this.others.delete(uid);
        if (this.mine !== null && this.holder() !== this.self) {
            this.mine = null;
            this.lost = true;
        }
    }

    onPeerGone(uid: string): void {
        this.others.delete(uid);
    }

    holder(): string | null {
        let best: string | null = this.mine !== null ? this.self : null;
        let bestAt = this.mine !== null ? this.mine : Number.MAX_SAFE_INTEGER;
        for (const [uid, at] of this.others) {
            if (best === null || at < bestAt || (at === bestAt && uid < best)) {
                best = uid;
                bestAt = at;
            }
        }
        return best;
    }

    amTalking(): boolean {
        return this.mine !== null && this.holder() === this.self;
    }

    lostFloor(): boolean {
        return this.lost;
    }
}
