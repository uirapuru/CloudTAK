import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import i18n from '../../../i18n.ts';
import { zonedToIso } from './journal.ts';
import {
    AI_ATTACHMENT_MAX_BYTES,
    AI_ATTACHMENTS_MAX_BYTES,
    addAttachments,
    aiChatEnabled,
    attachmentsProblem,
    botChatPath,
    createOrder,
    formatSize,
    defaultOrderForm,
    findBotContact,
    mapObjects,
    modelAction,
    modelChanging,
    orderProblem,
    orderUrl,
    thinRoute,
    toOrderRequest,
    type AiModel,
    type AiOrder,
    type LngLat,
} from '../../../base/ai-chat.ts';

const std = vi.fn();
const downloadUrl = vi.fn(async () => {});
const push = vi.fn(async () => {});
let contacts: Array<{ uid: string; callsign: string }> = [];
let hiddenUid = '';
let features: unknown[] = [];
const filter = vi.fn(async () => new Set(features));

vi.mock('../../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (u: string) => new URL(u, 'http://localhost:8080'),
    downloadUrl: (...args: unknown[]) => downloadUrl(...(args as [])),
}));

vi.mock('../../../base/contact.ts', () => ({
    default: { list: async () => contacts.filter((c) => c.uid !== hiddenUid), listAll: async () => contacts },
}));

vi.mock('../../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { db: { filter } } }),
}));

// TablerDelete asks for confirmation; the stub deletes on the first click.
vi.mock('@tak-ps/vue-tabler', async (original) => ({
    ...await original<Record<string, unknown>>(),
    TablerDelete: {
        emits: ['delete'],
        template: '<button data-testid="ai-order-delete" @click="$emit(\'delete\')" />',
    },
}));

vi.mock('vue-router', async (original) => ({
    ...await original<Record<string, unknown>>(),
    useRouter: () => ({ push }),
}));

const MenuTemplate = defineComponent({
    name: 'MenuTemplate',
    props: { name: { type: String, default: '' }, loading: Boolean },
    setup(_props, { slots }) {
        return () => h('div', [slots.buttons?.(), slots.default?.()]);
    },
});

import MenuAiChat from './MenuAiChat.vue';

const ROUTE: LngLat[] = [[17.03, 51.1], [17.04, 51.11], [17.05, 51.12]];

function order(extra: Partial<AiOrder> = {}): AiOrder {
    return {
        id: 'a'.repeat(32), status: 'done', error: null,
        created: '2026-11-25T09:00:01Z', finished: '2026-11-25T09:03:00Z', owner: 'administrator',
        format: 'pdf', title: 'Natarcie na Kijewo', start: '2026-11-26T05:00:00Z',
        has_location: true, weather_ok: true, terrain_ok: true, ...extra,
    };
}

function feature(id: string, callsign: string, type: string, coordinates: unknown) {
    return { id, properties: { callsign, archived: true }, geometry: { type, coordinates } };
}

describe('ai-chat helpers', () => {
    it('defaults to H hour now, PDF and the place from the text', () => {
        const now = Date.parse('2026-11-25T12:00:00Z');
        expect(defaultOrderForm(now)).toEqual({ text: '', title: '', start: '2026-11-25T13:00', format: 'pdf', location: '' });
    });

    it('refuses empty text, too long text or title and a missing H hour', () => {
        const base = { ...defaultOrderForm(), text: 'Dane.' };
        expect(orderProblem(base)).toBeNull();
        expect(orderProblem({ ...base, text: '   ' })).toBe('aiChat.problems.noText');
        expect(orderProblem({ ...base, text: 'x'.repeat(20_001) })).toBe('aiChat.problems.textTooLong');
        expect(orderProblem({ ...base, title: 'x'.repeat(121) })).toBe('aiChat.problems.titleTooLong');
        expect(orderProblem({ ...base, start: '' })).toBe('aiChat.problems.noStart');
    });

    it('offers routes and points of the map, sorted by name, without broken geometry', () => {
        const objects = mapObjects([
            feature('r1', 'Trasa Bravo', 'LineString', [[17.03, 51.1, 120], [17.05, 51.12]]),
            feature('p1', 'Alfa', 'Point', [17.0, 51.0, 100]),
            feature('p2', '', 'Point', [999, 51]),
            feature('r2', 'Krótka', 'LineString', [[17, 51]]),
            feature('s1', 'Strefa', 'Polygon', [[[17, 51], [17.1, 51], [17.1, 51.1], [17, 51]]]),
        ]);
        expect(objects).toEqual([
            { id: 'p1', name: 'Alfa', kind: 'point', coordinates: [[17.0, 51.0]] },
            { id: 'r1', name: 'Trasa Bravo', kind: 'route', coordinates: [[17.03, 51.1], [17.05, 51.12]] },
        ]);
    });

    it('sends a point, a route or neither, never both, and the H hour in UTC', () => {
        const objects = mapObjects([
            feature('r1', 'Trasa', 'LineString', ROUTE),
            feature('p1', 'Punkt', 'Point', [17.0, 51.0]),
        ]);
        const form = { ...defaultOrderForm(), text: '  Dane rozkazu.  ', title: '  ', start: '2026-11-26T06:00' };
        expect(toOrderRequest(form, objects)).toEqual({ text: 'Dane rozkazu.', format: 'pdf', start: '2026-11-26T05:00:00.000Z' });
        expect(toOrderRequest({ ...form, location: 'p1', title: 'Obrona', format: 'docx' }, objects))
            .toEqual({ text: 'Dane rozkazu.', format: 'docx', title: 'Obrona', start: '2026-11-26T05:00:00.000Z', location: [17.0, 51.0] });
        const withRoute = toOrderRequest({ ...form, location: 'r1' }, objects);
        expect(withRoute.route).toEqual(ROUTE);
        expect(withRoute.location).toBeUndefined();
        expect(toOrderRequest({ ...form, location: 'gone' }, objects).route).toBeUndefined();
    });

    it('thins a long route and keeps both ends', () => {
        const line: LngLat[] = Array.from({ length: 12_001 }, (_, i) => [17 + i / 1e5, 51]);
        const thin = thinRoute(line, 5_000);
        expect(thin).toHaveLength(5_000);
        expect(thin[0]).toEqual(line[0]);
        expect(thin.at(-1)).toEqual(line.at(-1));
        expect(thinRoute(ROUTE)).toBe(ROUTE);
    });

    it('finds the bot by its UID first, then by the callsign', () => {
        expect(findBotContact([{ uid: 'x', callsign: 'HAL9000' }, { uid: 'ai_buddy', callsign: 'Bot' }])).toEqual({ uid: 'ai_buddy', callsign: 'Bot' });
        expect(findBotContact([{ uid: 'x', callsign: 'hal9000' }])).toEqual({ uid: 'x', callsign: 'hal9000' });
        expect(findBotContact([{ uid: 'ANDROID-1', callsign: 'Alfa' }])).toBeUndefined();
        expect(botChatPath({ uid: 'ai_buddy', callsign: 'Hal9000' })).toBe('/menu/chats/new?callsign=Hal9000&uid=ai_buddy');
    });

    it('switches on a machine that is off, off one that is up, and waits while it stops', () => {
        const m = (state: string): AiModel => ({ state, pinned: false, reason: null });
        expect(modelAction(m('off'))).toBe('start');
        expect(modelAction(m('unavailable'))).toBe('start');
        expect(modelAction(m('ready'))).toBe('stop');
        expect(modelAction(m('starting'))).toBe('stop');
        expect(modelAction(m('stopping'))).toBeNull();
        expect(modelAction(undefined)).toBeNull();
        expect(modelChanging(m('starting'))).toBe(true);
        expect(modelChanging(m('ready'))).toBe(false);
    });

    it('builds the download path of the order format without the token', () => {
        expect(orderUrl('ab'.repeat(16), 'pdf')).toBe(`/api/ai/orders/${'ab'.repeat(16)}.pdf`);
        expect(orderUrl('ab'.repeat(16), 'docx')).toBe(`/api/ai/orders/${'ab'.repeat(16)}.docx`);
    });

    it('mirrors the server limits for attachments: 10 files, 20 MB each, 50 MB together', () => {
        const sized = (size: number) => ({ size }) as File;
        expect(AI_ATTACHMENT_MAX_BYTES).toBe(20 * 1024 * 1024);
        expect(AI_ATTACHMENTS_MAX_BYTES).toBe(50 * 1024 * 1024);
        expect(attachmentsProblem([])).toBeNull();
        expect(attachmentsProblem(Array.from({ length: 10 }, () => sized(1)))).toBeNull();
        expect(attachmentsProblem(Array.from({ length: 11 }, () => sized(1)))).toBe('aiChat.problems.tooManyFiles');
        expect(attachmentsProblem([sized(AI_ATTACHMENT_MAX_BYTES)])).toBeNull();
        expect(attachmentsProblem([sized(AI_ATTACHMENT_MAX_BYTES + 1)])).toBe('aiChat.problems.fileTooLarge');
        expect(attachmentsProblem([sized(AI_ATTACHMENT_MAX_BYTES), sized(AI_ATTACHMENT_MAX_BYTES), sized(10 * 1024 * 1024)])).toBeNull();
        expect(attachmentsProblem([sized(AI_ATTACHMENT_MAX_BYTES), sized(AI_ATTACHMENT_MAX_BYTES), sized(10 * 1024 * 1024 + 1)]))
            .toBe('aiChat.problems.filesTooLarge');
    });

    it('formats file sizes and keys every picked file', () => {
        expect(formatSize(512)).toBe('512 B');
        expect(formatSize(2048)).toBe('2 kB');
        expect(formatSize(1.5 * 1024 * 1024, 'pl')).toBe('1,5 MB');
        expect(formatSize(1.5 * 1024 * 1024, 'en')).toBe('1.5 MB');
        const a = new File(['a'], 'a.txt');
        const list = addAttachments(addAttachments([], [a]), [a]);
        expect(list).toHaveLength(2);
        expect(list[0].key).not.toBe(list[1].key);
    });

    it('sends JSON without files and multipart with them', async () => {
        std.mockResolvedValue({ id: 'b'.repeat(32), status: 'queued' });
        const req = { text: 'Dane.', format: 'pdf' as const };
        await createOrder(req);
        expect(std).toHaveBeenLastCalledWith('/api/ai/orders', { method: 'POST', body: req });

        const photo = new File(['jpeg'], 'zdjęcie.jpg', { type: 'image/jpeg' });
        const zip = new File(['PK'], 'paczka.zip');
        await createOrder(req, [photo, zip]);
        const [, opts] = std.mock.calls.at(-1) as [string, { body: FormData; timeout: number }];
        expect(opts.body).toBeInstanceOf(FormData);
        expect(JSON.parse(String(opts.body.get('order')))).toEqual(req);
        expect((opts.body.getAll('files') as File[]).map(f => f.name)).toEqual(['zdjęcie.jpg', 'paczka.zip']);
        expect(opts.timeout).toBeGreaterThanOrEqual(5 * 60_000);
        std.mockReset();
    });

    it('is enabled only when the model state answers 200', async () => {
        std.mockResolvedValueOnce({ state: 'off', pinned: false, reason: null });
        expect(await aiChatEnabled()).toBe(true);
        for (const status of [403, 404, 503, 502]) {
            std.mockRejectedValueOnce(Object.assign(new Error('x'), { body: { status } }));
            expect(await aiChatEnabled()).toBe(false);
        }
        std.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        expect(await aiChatEnabled()).toBe(false);
    });
});

describe('MenuAiChat', () => {
    let model: () => unknown;
    let list: () => unknown;
    let start: () => unknown;

    beforeEach(() => {
        vi.useRealTimers();
        i18n.global.locale.value = 'pl';
        std.mockReset();
        downloadUrl.mockClear();
        push.mockClear();
        filter.mockClear();
        contacts = [{ uid: 'ANDROID-1', callsign: 'Alfa' }, { uid: 'ai_buddy', callsign: 'Hal9000' }];
        features = [
            feature('r1', 'Trasa natarcia', 'LineString', ROUTE),
            feature('p1', 'Kijewo', 'Point', [17.0, 51.0]),
        ];
        model = () => ({ state: 'ready', pinned: true, reason: null });
        list = () => ({ items: [] });
        start = () => ({ result: 'started', reason: null });
        std.mockImplementation(async (url: unknown, opts?: { method?: string }) => {
            const u = new URL(String(url), 'http://localhost:8080');
            const method = opts?.method || 'GET';
            if (u.pathname === '/api/ai/model' && method === 'GET') return model();
            if (u.pathname === '/api/ai/model/start' && method === 'POST') return start();
            if (u.pathname === '/api/ai/model/stop' && method === 'POST') return { result: 'stopping' };
            if (u.pathname === '/api/ai/orders' && method === 'GET') return list();
            if (u.pathname === '/api/ai/orders' && method === 'POST') return { id: 'b'.repeat(32), status: 'queued' };
            if (u.pathname.startsWith('/api/ai/orders/') && method === 'DELETE') return { deleted: true };
            throw new Error(`unexpected ${method} ${u.pathname}`);
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        i18n.global.locale.value = 'en';
    });

    function mountMenu() {
        return mount(MenuAiChat, { global: { stubs: { MenuTemplate } } });
    }

    function calls(method: string, path: string): number {
        return std.mock.calls.filter((c) => c[0] === path && ((c[1] as { method?: string } | undefined)?.method || 'GET') === method).length;
    }

    function posted(): Record<string, unknown> {
        const call = std.mock.calls.find((c) => c[0] === '/api/ai/orders' && (c[1] as { method?: string } | undefined)?.method === 'POST');
        return (call?.[1] as { body: Record<string, unknown> }).body;
    }

    it('shows a ready, pinned model with "Wyłącz" and the shared machine note', async () => {
        const wrapper = mountMenu();
        await flushPromises();
        expect(wrapper.find('[data-testid="ai-model-state"]').text()).toBe('gotowy');
        expect(wrapper.find('[data-testid="ai-model-pinned"]').text()).toBe('(zapięty)');
        expect(wrapper.find('[data-testid="ai-model-toggle"]').text()).toBe('Wyłącz');
        expect(wrapper.text()).toContain('Maszyna modelu jest wspólna dla wszystkich środowisk');

        await wrapper.find('[data-testid="ai-model-toggle"]').trigger('click');
        await flushPromises();
        expect(calls('POST', '/api/ai/model/stop')).toBe(1);
        expect(calls('GET', '/api/ai/model')).toBe(2);
    });

    it('switches the model on and shows a refusal of the pool', async () => {
        model = () => ({ state: 'off', pinned: false, reason: null });
        start = () => ({ result: 'refused', reason: 'Miesięczny pułap kosztów jest wyczerpany.' });
        const wrapper = mountMenu();
        await flushPromises();
        expect(wrapper.find('[data-testid="ai-model-state"]').text()).toBe('wyłączony');
        expect(wrapper.find('[data-testid="ai-model-toggle"]').text()).toBe('Włącz');
        await wrapper.find('[data-testid="ai-model-toggle"]').trigger('click');
        await flushPromises();
        expect(calls('POST', '/api/ai/model/start')).toBe(1);
        expect(wrapper.find('[data-testid="ai-model-refused"]').text())
            .toBe('Nie udało się włączyć modelu: Miesięczny pułap kosztów jest wyczerpany.');
    });

    it('polls the model every 5 s only while it is starting or stopping', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        model = () => ({ state: 'starting', pinned: true, reason: null });
        const wrapper = mountMenu();
        await flushPromises();
        expect(calls('GET', '/api/ai/model')).toBe(1);
        expect(wrapper.find('[data-testid="ai-model-state"]').text()).toBe('uruchamia się');

        await vi.advanceTimersByTimeAsync(5_000);
        expect(calls('GET', '/api/ai/model')).toBe(2);

        model = () => ({ state: 'ready', pinned: true, reason: null });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(calls('GET', '/api/ai/model')).toBe(3);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(calls('GET', '/api/ai/model')).toBe(3);
        // Nothing queued: the order list is not polled either.
        expect(calls('GET', '/api/ai/orders')).toBe(1);

        model = () => ({ state: 'stopping', pinned: false, reason: null });
        await wrapper.find('[title="Odśwież"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="ai-model-toggle"]').exists()).toBe(false);
        wrapper.unmount();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(calls('GET', '/api/ai/model')).toBe(4);
    });

    it('opens the existing chat with Hal9000', async () => {
        const wrapper = mountMenu();
        await flushPromises();
        const button = wrapper.find('[data-testid="ai-bot-chat"]');
        expect(button.text()).toContain('Rozmowa z Hal9000');
        expect(button.attributes('disabled')).toBeUndefined();
        await button.trigger('click');
        expect(push).toHaveBeenCalledWith('/menu/chats/new?callsign=Hal9000&uid=ai_buddy');
    });

    it('still finds the bot when its account is hidden', async () => {
        hiddenUid = 'ai_buddy';
        const wrapper = mountMenu();
        await flushPromises();
        expect(wrapper.find('[data-testid="ai-bot-chat"]').attributes('disabled')).toBeUndefined();
        hiddenUid = '';
    });

    it('disables the chat shortcut without the bot contact', async () => {
        contacts = [{ uid: 'ANDROID-1', callsign: 'Alfa' }];
        const wrapper = mountMenu();
        await flushPromises();
        expect(wrapper.find('[data-testid="ai-bot-chat"]').attributes('disabled')).toBeDefined();
        expect(wrapper.find('[data-testid="ai-bot-missing"]').exists()).toBe(true);
        await wrapper.find('[data-testid="ai-bot-chat"]').trigger('click');
        expect(push).not.toHaveBeenCalled();
    });

    it('offers user objects of the map as the place and orders with a route', async () => {
        const wrapper = mountMenu();
        await flushPromises();
        expect(filter).toHaveBeenCalledWith(expect.stringContaining('properties.archived'), { mission: true });
        expect(wrapper.findAll('[data-testid="ai-order-location"] option').map((o) => o.text()))
            .toEqual(['Brak – z tekstu', 'Punkt: Kijewo', 'Trasa: Trasa natarcia']);

        expect(wrapper.find('[data-testid="ai-order-create"]').attributes('disabled')).toBeDefined();
        await wrapper.find('[data-testid="ai-order-text"] textarea').setValue('Przeciwnik: pluton w Kijewie.');
        await wrapper.find('[data-testid="ai-order-location"] select').setValue('r1');
        await wrapper.find('[data-testid="ai-order-format"] select').setValue('docx');
        await wrapper.find('[data-testid="ai-order-title"] input').setValue('Natarcie na Kijewo');
        await wrapper.find('[data-testid="ai-order-start"] input').setValue('2026-11-26T06:00');
        await wrapper.find('[data-testid="ai-order-create"]').trigger('click');
        await flushPromises();

        expect(posted()).toEqual({
            text: 'Przeciwnik: pluton w Kijewie.',
            format: 'docx',
            title: 'Natarcie na Kijewo',
            start: zonedToIso('2026-11-26T06:00'),
            route: ROUTE,
        });
        expect(wrapper.text()).toContain('Rozkaz jest w kolejce');
        // The form is empty again, the format stays.
        expect((wrapper.find('[data-testid="ai-order-text"] textarea').element as HTMLTextAreaElement).value).toBe('');
        expect((wrapper.find('[data-testid="ai-order-format"] select').element as HTMLSelectElement).value).toBe('docx');
    });

    it('orders with the place from the text by default and H hour now', async () => {
        const wrapper = mountMenu();
        await flushPromises();
        await wrapper.find('[data-testid="ai-order-text"] textarea').setValue('Obrona rejonu Ślęży.');
        await wrapper.find('[data-testid="ai-order-create"]').trigger('click');
        await flushPromises();
        const body = posted();
        expect(body.location).toBeUndefined();
        expect(body.route).toBeUndefined();
        expect(body.title).toBeUndefined();
        expect(body.format).toBe('pdf');
        expect(Math.abs(Date.parse(String(body.start)) - Date.now())).toBeLessThan(120_000);
    });

    it('shows the thread: request, status, reason, missing weather and downloads only finished orders', async () => {
        list = () => ({
            items: [
                order({ format: 'docx', weather_ok: false }),
                order({ id: 'c'.repeat(32), status: 'failed', error: 'Model nie wstał w ciągu 4 minut.', finished: null, title: null, has_location: false }),
                order({ id: 'd'.repeat(32), status: 'running', finished: null, weather_ok: null, terrain_ok: null }),
            ],
        });
        const wrapper = mountMenu();
        await flushPromises();

        const rows = wrapper.findAll('[data-order]');
        expect(rows).toHaveLength(3);
        expect(rows[0].text()).toContain('Natarcie na Kijewo');
        expect(rows[0].text()).toContain('DOCX · godzina H 26.11.2026, 06:00:00 · z położeniem');
        expect(rows[0].find('[data-testid="ai-order-status"]').text()).toBe('Gotowy');
        expect(rows[0].text()).toContain('Prognoza pogody niedostępna.');
        expect(rows[0].text()).not.toContain('Analiza terenu niedostępna.');
        expect(rows[1].text()).toContain('Rozkaz bez tytułu');
        expect(rows[1].text()).toContain('położenie z tekstu');
        expect(rows[1].find('[data-testid="ai-order-error"]').text()).toBe('Model nie wstał w ciągu 4 minut.');
        expect(rows[2].find('[data-testid="ai-order-status"]').text()).toBe('Tworzy się…');
        expect(rows[1].find('[data-testid="ai-order-download"]').exists()).toBe(false);
        expect(rows[2].find('[data-testid="ai-order-download"]').exists()).toBe(false);

        await rows[0].find('[data-testid="ai-order-download"]').trigger('click');
        expect(downloadUrl).toHaveBeenCalledWith(`/api/ai/orders/${'a'.repeat(32)}.docx`, { token: true });
        wrapper.unmount();
    });

    it('polls the orders every 5 s only while one is queued or running and the menu is open', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        model = () => ({ state: 'ready', pinned: false, reason: null });
        list = () => ({ items: [order({ status: 'queued', finished: null })] });
        const wrapper = mountMenu();
        await flushPromises();
        expect(calls('GET', '/api/ai/orders')).toBe(1);

        await vi.advanceTimersByTimeAsync(5_000);
        expect(calls('GET', '/api/ai/orders')).toBe(2);

        list = () => ({ items: [order()] });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(calls('GET', '/api/ai/orders')).toBe(3);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(calls('GET', '/api/ai/orders')).toBe(3);

        list = () => ({ items: [order({ status: 'running', finished: null })] });
        await wrapper.find('[title="Odśwież"]').trigger('click');
        await flushPromises();
        expect(calls('GET', '/api/ai/orders')).toBe(4);
        wrapper.unmount();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(calls('GET', '/api/ai/orders')).toBe(4);
        // The model is ready: never polled.
        expect(calls('GET', '/api/ai/model')).toBe(2);
    });

    function choose(wrapper: ReturnType<typeof mountMenu>, testid: string, files: File[]) {
        const input = wrapper.find(`[data-testid="${testid}"]`);
        Object.defineProperty(input.element, 'files', { value: files, configurable: true });
        return input.trigger('change');
    }

    it('takes a photo with the camera and attaches any files, listed with name, size and remove', async () => {
        const wrapper = mountMenu();
        await flushPromises();
        const photo = wrapper.find('[data-testid="ai-order-photo"]');
        expect(photo.attributes('accept')).toBe('image/*');
        expect(photo.attributes('capture')).toBe('environment');
        expect(photo.attributes('multiple')).toBeUndefined();
        const files = wrapper.find('[data-testid="ai-order-files"]');
        expect(files.attributes('multiple')).toBeDefined();
        expect(files.attributes('accept')).toBeUndefined();
        expect(wrapper.text()).toContain('Zrób zdjęcie');
        expect(wrapper.text()).toContain('Dołącz pliki');

        await choose(wrapper, 'ai-order-photo', [new File([new Uint8Array(2048)], 'IMG_0001.jpg', { type: 'image/jpeg' })]);
        await choose(wrapper, 'ai-order-files', [new File(['Most 205'], 'meldunek.txt'), new File([new Uint8Array(3 * 1024 * 1024)], 'paczka.zip')]);
        expect(wrapper.findAll('[data-testid="ai-order-attachment-name"]').map(n => n.text()))
            .toEqual(['IMG_0001.jpg', 'meldunek.txt', 'paczka.zip']);
        expect(wrapper.findAll('[data-testid="ai-order-attachment-size"]').map(n => n.text())).toEqual(['2 kB', '8 B', '3 MB']);
        expect(wrapper.find('[data-testid="ai-order-attachments-total"]').text()).toBe('Plików: 3, razem 3 MB');

        await wrapper.findAll('[data-testid="ai-order-attachment-remove"]')[1].trigger('click');
        expect(wrapper.findAll('[data-testid="ai-order-attachment-name"]').map(n => n.text())).toEqual(['IMG_0001.jpg', 'paczka.zip']);

        await wrapper.find('[data-testid="ai-order-text"] textarea').setValue('Dane rozkazu.');
        await wrapper.find('[data-testid="ai-order-create"]').trigger('click');
        await flushPromises();
        const call = std.mock.calls.find(c => c[0] === '/api/ai/orders' && (c[1] as { method?: string } | undefined)?.method === 'POST');
        const body = (call?.[1] as { body: FormData }).body;
        expect(body).toBeInstanceOf(FormData);
        expect(JSON.parse(String(body.get('order'))).text).toBe('Dane rozkazu.');
        expect((body.getAll('files') as File[]).map(f => f.name)).toEqual(['IMG_0001.jpg', 'paczka.zip']);
        // The list is empty again after the order went out.
        expect(wrapper.findAll('[data-testid="ai-order-attachment"]')).toHaveLength(0);
    });

    it('blocks the order while the files break the limits, with the reason even without text', async () => {
        const wrapper = mountMenu();
        await flushPromises();
        const big = new File([], 'film.mp4');
        Object.defineProperty(big, 'size', { value: 20 * 1024 * 1024 + 1 });
        await choose(wrapper, 'ai-order-files', [big]);
        expect(wrapper.find('[data-testid="ai-order-files-problem"]').text()).toBe('Jeden plik może mieć najwyżej 20 MB.');
        await wrapper.find('[data-testid="ai-order-text"] textarea').setValue('Dane.');
        expect(wrapper.find('[data-testid="ai-order-create"]').attributes('disabled')).toBeDefined();

        await wrapper.find('[data-testid="ai-order-attachment-remove"]').trigger('click');
        const many = Array.from({ length: 11 }, (_, i) => new File(['x'], `${i}.txt`));
        await choose(wrapper, 'ai-order-files', many);
        expect(wrapper.find('[data-testid="ai-order-files-problem"]').text()).toBe('Najwyżej 10 plików do jednego rozkazu.');
        expect(wrapper.find('[data-testid="ai-order-create"]').attributes('disabled')).toBeDefined();

        // Ten files are fine again.
        await wrapper.find('[data-testid="ai-order-attachment-remove"]').trigger('click');
        expect(wrapper.find('[data-testid="ai-order-files-problem"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="ai-order-create"]').attributes('disabled')).toBeUndefined();
        expect(calls('POST', '/api/ai/orders')).toBe(0);
    });

    it('shows what a running order is doing and how many files it has', async () => {
        list = () => ({
            items: [
                order({ id: 'd'.repeat(32), status: 'running', finished: null, phase: 'images', attachments: 3 }),
                order({ id: 'e'.repeat(32), status: 'running', finished: null, phase: 'model' }),
                order({ phase: null, attachments: 0 }),
            ],
        });
        const wrapper = mountMenu();
        await flushPromises();
        const rows = wrapper.findAll('[data-order]');
        expect(rows[0].find('[data-testid="ai-order-status"]').text()).toBe('Tworzy się… (odczyt zdjęć)');
        expect(rows[0].text()).toContain('załączniki: 3');
        expect(rows[1].find('[data-testid="ai-order-status"]').text()).toBe('Tworzy się… (model pisze rozkaz)');
        expect(rows[2].text()).not.toContain('załączniki');
        wrapper.unmount();
    });

    it('shows the refusal of the service', async () => {
        std.mockImplementation(async (url: unknown, opts?: { method?: string }) => {
            if (url === '/api/ai/orders' && opts?.method === 'POST') throw new Error('Masz już 2 rozkazy w kolejce.');
            if (url === '/api/ai/orders') return list();
            return model();
        });
        const wrapper = mountMenu();
        await flushPromises();
        await wrapper.find('[data-testid="ai-order-text"] textarea').setValue('Dane.');
        await wrapper.find('[data-testid="ai-order-create"]').trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('Masz już 2 rozkazy w kolejce.');
    });

    it('deletes an order and reloads the thread', async () => {
        list = () => ({ items: [order()] });
        const wrapper = mountMenu();
        await flushPromises();
        await wrapper.find('[data-testid="ai-order-delete"]').trigger('click');
        await flushPromises();
        expect(calls('DELETE', `/api/ai/orders/${'a'.repeat(32)}`)).toBe(1);
        expect(calls('GET', '/api/ai/orders')).toBe(2);
    });

    it('speaks English when the interface is English', async () => {
        i18n.global.locale.value = 'en';
        const wrapper = mountMenu();
        await flushPromises();
        expect(wrapper.find('[data-testid="ai-model-toggle"]').text()).toBe('Turn off');
        expect(wrapper.find('[data-testid="ai-bot-chat"]').text()).toContain('Chat with Hal9000');
    });
});
