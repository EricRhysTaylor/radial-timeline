/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/*
 * The world map in the Scene time popover: coarse land outlines on an Equal
 * Earth projection, the night side for a moment, and a pin per place.
 * Pure geometry: it returns SVG path text and points, and draws nothing.
 */

import { LAND_RINGS } from '../data/worldLand';
import { ZONE_COORDINATES } from '../data/zoneCoordinates';
import { zoneName, type StoryZone } from './timeZones';

const DEG = Math.PI / 180;

// Equal Earth (Šavrič, Patterson, Jenny 2018).
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
const X_MAX = Math.PI / (M * A1);
const Y_MAX = (() => {
    const theta = Math.asin(M);
    const t2 = theta * theta, t6 = t2 * t2 * t2;
    return theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
})();

/** The map's drawing size: 1000 wide, and as tall as the projection makes it. */
export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = Math.round(MAP_WIDTH * Y_MAX / X_MAX);

/** A longitude and latitude in degrees, on the map: x from the left, y from the top. */
export function projectPoint(lon: number, lat: number): [number, number] {
    const lambda = Math.max(-180, Math.min(180, lon)) * DEG;
    const theta = Math.asin(M * Math.sin(Math.max(-90, Math.min(90, lat)) * DEG));
    const t2 = theta * theta, t6 = t2 * t2 * t2;
    const x = lambda * Math.cos(theta) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
    const y = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
    return [(x / X_MAX + 1) * MAP_WIDTH / 2, (1 - y / Y_MAX) * MAP_HEIGHT / 2];
}

const round = (value: number): string => value.toFixed(1);

function pathOf(points: Array<[number, number]>): string {
    return points.map(([lon, lat], i) => {
        const [x, y] = projectPoint(lon, lat);
        return `${i === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`;
    }).join('') + 'Z';
}

let landPath: string | null = null;
/** Every land outline as one SVG path. Built once. */
export function worldLandPath(): string {
    if (landPath !== null) return landPath;
    landPath = LAND_RINGS.map(ring => {
        const points: Array<[number, number]> = [];
        let lon = 0, lat = 0;
        for (let i = 0; i < ring.length; i += 2) {
            lon += ring[i]; lat += ring[i + 1];
            points.push([lon / 10, lat / 10]);
        }
        return pathOf(points);
    }).join('');
    return landPath;
}

/** The outline of the whole globe on the map: its edge, for the sea. */
export function globeOutlinePath(): string {
    const points: Array<[number, number]> = [];
    for (let lat = -90; lat <= 90; lat += 5) points.push([180, lat]);
    for (let lat = 90; lat >= -90; lat -= 5) points.push([-180, lat]);
    return pathOf(points);
}

/**
 * Where the sun is straight overhead at a moment: its latitude (the
 * declination) and longitude, in degrees. Accurate to a few tenths of a degree,
 * plenty for a map with a pixel per third of a degree.
 */
export function subsolarPoint(epochMs: number): { lat: number; lon: number } {
    const n = epochMs / 86400000 - 10957.5; // days since 2000-01-01 12:00 UTC
    const meanLongitude = 280.46 + 0.9856474 * n;
    const meanAnomaly = (357.528 + 0.9856003 * n) * DEG;
    const eclipticLongitude = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * DEG;
    const obliquity = (23.439 - 0.0000004 * n) * DEG;
    const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
    const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
    const siderealDegrees = (18.697374558 + 24.06570982441908 * n) * 15;
    const lon = ((rightAscension / DEG - siderealDegrees) % 360 + 540) % 360 - 180;
    return { lat: declination / DEG, lon };
}

/** True when the sun is below the horizon at a place at a moment. */
export function isNightAt(lat: number, lon: number, epochMs: number): boolean {
    const sun = subsolarPoint(epochMs);
    const altitude = Math.sin(lat * DEG) * Math.sin(sun.lat * DEG)
        + Math.cos(lat * DEG) * Math.cos(sun.lat * DEG) * Math.cos((lon - sun.lon) * DEG);
    return altitude < 0;
}

/**
 * The night side at a moment, as one SVG path: the line where the sun sets
 * across every longitude, closed over the pole that is in darkness.
 */
export function nightPath(epochMs: number): string {
    return nightPathFor(subsolarPoint(epochMs));
}

/** The night side for a sun straight overhead at a point: Earth's at a moment, or another world's. */
export function nightPathFor(sun: { lat: number; lon: number }): string {
    // With the sun over the equator (an equinox, or a world with no seasons), night is the
    // half of the globe between two meridians, 90° each side of midnight.
    if (Math.abs(sun.lat) < 0.1) return equinoxNightPath(sun.lon);
    const declination = sun.lat * DEG;
    const line = terminatorLine(sun.lon * DEG, declination);
    // The sun north of the equator lights the north pole: the night closes over the south.
    // It closes along the map's own edge, which is curved: down the 180° meridian to the
    // pole, along the pole, and back up the −180° meridian, never a straight chord.
    const pole = declination > 0 ? -90 : 90;
    const edge = (lon: number, from: number, to: number): Array<[number, number]> => {
        const points: Array<[number, number]> = [];
        const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 2));
        for (let i = 1; i <= steps; i++) points.push([lon, from + (to - from) * i / steps]);
        return points;
    };
    const first = line[0], last = line[line.length - 1];
    return pathOf([...line, ...edge(180, last[1], pole), [-180, pole], ...edge(-180, pole, first[1])]);
}

/**
 * The line between day and night, west to east: the circle 90° from the sun, one degree
 * of arc at a time. Stepping along the circle, not along longitude, keeps the points close
 * where the line runs nearly north to south, as it does near an equinox; points two degrees
 * of longitude apart there are joined by straight lines that cut into the day.
 */
function terminatorLine(sunLon: number, declination: number): Array<[number, number]> {
    const east = [-Math.sin(sunLon), Math.cos(sunLon), 0];
    const north = [-Math.sin(declination) * Math.cos(sunLon), -Math.sin(declination) * Math.sin(sunLon), Math.cos(declination)];
    const points: Array<[number, number]> = [];
    for (let step = 0; step < 360; step++) {
        const c = Math.cos(step * DEG), s = Math.sin(step * DEG);
        const [x, y, z] = [0, 1, 2].map(i => c * east[i] + s * north[i]);
        points.push([Math.atan2(y, x) / DEG, Math.asin(Math.max(-1, Math.min(1, z))) / DEG]);
    }
    points.sort((a, b) => a[0] - b[0]);
    // The map's edges: where the line crosses the 180° meridian, on both sides.
    const edgeLat = Math.atan(-Math.cos(Math.PI - sunLon) / Math.tan(declination)) / DEG;
    return [[-180, edgeLat], ...points.filter(([lon]) => lon > -180 && lon < 180), [180, edgeLat]];
}

/** The night half for a sun over the equator: from 90° east of the sun to 90° west, pole to pole, split at the map's edge. */
function equinoxNightPath(sunLon: number): string {
    const start = ((sunLon + 90 + 180) % 360 + 360) % 360 - 180;
    const lune = (from: number, to: number): string => {
        const points: Array<[number, number]> = [];
        for (let lat = -90; lat <= 90; lat += 2) points.push([from, lat]);
        for (let lon = from; lon < to; lon += 2) points.push([lon, 90]);
        for (let lat = 90; lat >= -90; lat -= 2) points.push([to, lat]);
        for (let lon = to; lon > from; lon -= 2) points.push([lon, -90]);
        return pathOf(points);
    };
    return start + 180 <= 180 ? lune(start, start + 180) : lune(start, 180) + lune(-180, start - 180);
}

/** Where a zone's main city is, in degrees. Null for a zone with no city (UTC). */
export function zoneCoordinates(zone: StoryZone): { lat: number; lon: number } | null {
    const name = zoneName(zone);
    const point = name ? ZONE_COORDINATES[name] : undefined;
    return point ? { lat: point[0], lon: point[1] } : null;
}
