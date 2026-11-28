import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

// taklab: switching the basemap from a styled one (TakLab Topo) to a raster
// basemap must not leave the previous style layers on the overlay.

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

const STYLES = [
    { id: 'background', type: 'background', paint: { 'background-color': '#f6f6f4' } },
    { id: 'tiles', type: 'raster', source: 'x' },
];

let overlayId = 0;

test('POST: api/basemap - two raster basemaps', async () => {
    for (const name of ['Switch A', 'Switch B']) {
        const res = await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name,
                url: `https://tiles.example.com/${name.replace(' ', '')}/{z}/{x}/{y}`,
                protocol: 'zxy',
                type: 'raster',
                sharing_enabled: false,
            },
        }, true);

        assert.ok(res.body.id);
    }
});

test('POST: api/profile/overlay - basemap with a custom style', async () => {
    const res = await flight.fetch('/api/profile/overlay', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body: {
            name: 'Switch A',
            mode: 'basemap',
            mode_id: '1',
            type: 'raster',
            url: '/api/basemap/1/tiles',
            styles: STYLES,
        },
    }, true);

    overlayId = res.body.id;
    assert.equal(res.body.styles.length, 2);
});

test('PATCH: api/profile/overlay - opacity change keeps the style', async () => {
    const res = await flight.fetch(`/api/profile/overlay/${overlayId}`, {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: { opacity: 0.5 },
    }, true);

    assert.equal(res.body.styles.length, 2);
});

test('PATCH: api/profile/overlay - same source with styles omitted keeps the style', async () => {
    const res = await flight.fetch(`/api/profile/overlay/${overlayId}`, {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: { url: '/api/basemap/1/tiles', mode_id: '1', visible: true },
    }, true);

    assert.equal(res.body.styles.length, 2);
});

test('PATCH: api/profile/overlay - switching basemap without styles clears the old style', async () => {
    const res = await flight.fetch(`/api/profile/overlay/${overlayId}`, {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: {
            name: 'Switch B',
            type: 'raster',
            url: '/api/basemap/2/tiles',
            mode_id: '2',
        },
    }, true);

    assert.equal(res.body.mode_id, '2');
    assert.deepEqual(res.body.styles, []);
});

test('PATCH: api/profile/overlay - switching basemap with styles keeps the new style', async () => {
    const res = await flight.fetch(`/api/profile/overlay/${overlayId}`, {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: {
            name: 'Switch A',
            type: 'raster',
            url: '/api/basemap/1/tiles',
            mode_id: '1',
            styles: STYLES,
        },
    }, true);

    assert.equal(res.body.styles.length, 2);
    assert.equal(res.body.styles[1].id, `${overlayId}-tiles`);
});

flight.landing();
