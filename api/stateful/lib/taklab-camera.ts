import CoT from '@tak-ps/node-cot';
import { UNSAFE_UID } from './taklab-map.js';
import {
    CAMERA_COMMAND_ELEMENT,
    CAMERA_COMMAND_STALE_MS,
    CAMERA_COMMAND_TYPE,
    CAMERA_UID_SUFFIX,
    MAX_MOVE_MS,
} from '../../common/taklab-camera-cot.js';

/**
 * Polecenie kamery stacji wysyłane z odtwarzacza CloudTAK jako t-x-taklab-camera.
 *
 * CoT budowany ręcznie (jak taklab_map): CoTParser.from_geojson usuwa elementy
 * spoza schematu node-cot. Podpis nadawcy (__taklab_sender) dopisuje dopiero OTS,
 * więc z danych nic takiego nie trafia do XML.
 */

export type CameraCommandData = {
    camera: string;
    command: {
        id: string;
        action: 'move' | 'zoom' | 'stop' | 'resolution' | 'audio' | 'stream';
        pan?: number;
        tilt?: number;
        zoom?: number;
        duration?: number;
        name?: string;
        on?: boolean;
    };
};

const MAX_UID = 128;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const RESOLUTION_NAMES = ['low', 'high'];

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
    throw new Error(`taklab_camera: ${message}`);
}

function direction(value: unknown, field: string, allowed: number[]): number {
    // Brak pola = 0 (nie ruszać osi)
    const v = value === undefined ? 0 : value;
    if (typeof v !== 'number' || !allowed.includes(v)) fail(`${field} is invalid`);
    return v;
}

function duration(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_MOVE_MS) {
        fail(`duration must be an integer from 1 to ${MAX_MOVE_MS}`);
    }
    return value;
}

/**
 * Validate a taklab_camera websocket message and build the CoT event for it
 *
 * @param senderUid UID of the authenticated connection - never taken from the payload
 * @param data      `data` of the websocket message: { camera, command }
 *
 * @throws Error when the message is rejected - nothing should be sent then
 */
export function buildCameraCommandCoT(
    senderUid: string,
    data: unknown,
    opts: { now?: Date } = {},
): CoT {
    if (!senderUid || UNSAFE_UID.test(senderUid)) {
        fail('sender UID of the connection contains invalid characters');
    }

    const camera = isObject(data) ? data.camera : undefined;
    if (typeof camera !== 'string' || !camera.length) fail('camera is required');
    if (camera.length > MAX_UID) fail(`camera is longer than ${MAX_UID} characters`);
    if (UNSAFE_UID.test(camera)) fail('camera contains invalid characters');
    if (!camera.endsWith(CAMERA_UID_SUFFIX) || camera.length === CAMERA_UID_SUFFIX.length) {
        fail(`camera must end with ${CAMERA_UID_SUFFIX}`);
    }
    const dest = camera.slice(0, -CAMERA_UID_SUFFIX.length);

    const command = isObject(data) ? data.command : undefined;
    if (!isObject(command)) fail('command must be an object');

    const id = command.id;
    if (typeof id !== 'string' || !ID.test(id)) fail('command id is invalid');

    // Tylko atrybuty danego action trafiają do XML
    const attributes: Record<string, string> = { id, camera, action: String(command.action) };

    switch (command.action) {
        case 'move': {
            const pan = direction(command.pan, 'pan', [-1, 0, 1]);
            const tilt = direction(command.tilt, 'tilt', [-1, 0, 1]);
            if (pan === 0 && tilt === 0) fail('move needs pan or tilt');
            attributes.pan = String(pan);
            attributes.tilt = String(tilt);
            attributes.duration = String(duration(command.duration));
            break;
        }
        case 'zoom':
            attributes.zoom = String(direction(command.zoom, 'zoom', [-1, 1]));
            attributes.duration = String(duration(command.duration));
            break;
        case 'stop':
            break;
        case 'resolution':
            if (typeof command.name !== 'string' || !RESOLUTION_NAMES.includes(command.name)) {
                fail('resolution name is invalid');
            }
            attributes.name = command.name;
            break;
        case 'audio':
            if (typeof command.on !== 'boolean') fail('audio on must be a boolean');
            attributes.on = command.on ? '1' : '0';
            break;
        case 'stream':
            // Uruchomienie (on) albo zatrzymanie nadawania; stop dalej zatrzymuje tylko ruch
            if (typeof command.on !== 'boolean') fail('stream on must be a boolean');
            attributes.on = command.on ? '1' : '0';
            break;
        default:
            fail('unknown action');
    }

    const now = opts.now || new Date();

    return new CoT({
        event: {
            _attributes: {
                version: '2.0',
                uid: `${senderUid}.taklab-camera.${id}`,
                type: CAMERA_COMMAND_TYPE,
                how: 'h-g-i-g-o',
                time: now.toISOString(),
                start: now.toISOString(),
                stale: new Date(now.getTime() + CAMERA_COMMAND_STALE_MS).toISOString(),
            },
            point: {
                _attributes: { lat: '0', lon: '0', hae: '0', ce: '9999999', le: '9999999' },
            },
            detail: {
                link: {
                    _attributes: { uid: senderUid, relation: 'p-p', type: 'a-f-G' },
                },
                marti: {
                    dest: { _attributes: { uid: dest } },
                },
                [CAMERA_COMMAND_ELEMENT]: {
                    _attributes: attributes,
                },
            },
        },
    } as unknown as ConstructorParameters<typeof CoT>[0]);
}
