import type { EntityMap, HomeAssistant } from "../types";
import type { ProfileKey } from "../calibration/api";
import { numState, uomOf } from "./entity-read";
import { parseGateSizeMeters } from "./geometry";
import { convert, isValidUom } from "./unit-convert";
import { GATE_ENERGY_CHART_SLOTS, gateEnergyModel } from "./gate-energy-chart";

// Map view state and geometry; no DOM here.
// Gate N ends at N gate sizes.
// Gate 0 is the bin at the sensor.

/** Half the horizontal detection angle, from Hi-Link's specs. */
export const GATE_MAP_FOV_DEG: Record<ProfileKey, number> = { ld2410: 60, ld2412: 75 };

/** Stock gate depth, used while unread. */
export const DEFAULT_GATE_SIZE_M = 0.75;

export type MapUnit = "m" | "ft";

const METERS_PER_FOOT = 0.3048;
const MAX_ENERGY = 100;

export const PRESENCE_ON_TEXT = "Presence on";
export const PRESENCE_CLEAR_TEXT = "Clear";
export const PRESENCE_UNKNOWN_TEXT = "Presence unknown";
export const NOTHING_OVER_LINE = "Nothing is over its threshold.";
export const SELECT_HINT = "Select a gate to see its energy and thresholds.";
export const MAP_HINT =
  "Each gate has two stripes: moving inside, still outside. The numbers inside the left edge are gate numbers. The fan shows distance only, not direction.";
export const LEGEND_MOVING = "Moving over threshold";
export const LEGEND_STILL = "Still over threshold";
export const LEGEND_OFF = "Gate off";
export const LEGEND_ZONE = "Zone edge";
export const VIEW_CHART_LABEL = "Chart";
export const VIEW_MAP_LABEL = "Map";
export const VIEW_GROUP_LABEL = "View";
export const SENSOR_LABEL = "sensor";
export const ENGINEERING_BUTTON = "Turn on Radar Engineering Mode";
/** Follows the button as one sentence. */
export const ENGINEERING_AFTER_BUTTON = "to see gate energy values.";
export const ENGINEERING_OFF_LINE = `${ENGINEERING_BUTTON} ${ENGINEERING_AFTER_BUTTON}`;
export const UNAVAILABLE_LINE = "Radar unavailable. Waiting for the device to reconnect.";

/** The EntityMap slots the Map view reads. */
export const GATE_MAP_SLOTS: readonly (keyof EntityMap)[] = [
  ...GATE_ENERGY_CHART_SLOTS,
  "gate_size",
  "radar_target",
  "moving_distance",
  "still_distance",
  "detection_distance",
  "zone_1_start",
  "end_zone_1",
  "end_zone_2",
  "end_zone_3",
  "zone_1_occupancy",
  "zone_2_occupancy",
  "zone_3_occupancy",
];

/** The card unit as m or ft, else the system's. */
export function mapUnit(
  configured: string | undefined,
  hass?: { config?: { unit_system?: { length?: string } } }
): MapUnit {
  if (isValidUom(configured)) {
    return configured === "ft" || configured === "in" || configured === "yd" ? "ft" : "m";
  }
  return hass?.config?.unit_system?.length === "mi" ? "ft" : "m";
}

export function metersToUnit(meters: number, unit: MapUnit): number {
  return unit === "ft" ? meters / METERS_PER_FOOT : meters;
}

/** A gate edge: "0.75" in meters, "2.5" in feet. */
export function formatEdge(meters: number, unit: MapUnit): string {
  const v = metersToUnit(meters, unit);
  return String(Number(v.toFixed(unit === "ft" ? 1 : 2)));
}

/** A target distance, such as "2.6 m". */
export function formatDistance(meters: number, unit: MapUnit): string {
  return `${metersToUnit(meters, unit).toFixed(1)} ${unit}`;
}

/** One gate's depth in meters. */
export function gateSizeMeters(hass: HomeAssistant, m: EntityMap): number {
  const size = parseGateSizeMeters(m.gate_size ? hass.states[m.gate_size]?.state : undefined);
  return size !== undefined && size > 0 ? size : DEFAULT_GATE_SIZE_M;
}

export type Channel = "moving" | "still";

export interface GateStripe {
  /** Energy 0..100; undefined while unread. */
  energy?: number;
  threshold?: number;
  /** Outside the range the radar uses. */
  off: boolean;
  /** Live, in range and above its threshold. */
  over: boolean;
  /** Fill opacity below the threshold. */
  level: number;
}

export interface GateBand {
  index: number;
  /** Meters from the sensor; both 0 for gate 0. */
  startM: number;
  endM: number;
  moving: GateStripe;
  still: GateStripe;
}

export interface MapZone {
  number: number;
  startM: number;
  endM: number;
  occupied: boolean;
}

export interface MapTarget {
  kind: Channel | "both" | "target";
  meters: number;
  label: string;
}

export type Presence = "on" | "clear" | "unknown";

export interface GateMapModel {
  profile: ProfileKey;
  fovDeg: number;
  unit: MapUnit;
  gateSizeM: number;
  maxRangeM: number;
  /** False when no gate entity is in states. */
  present: boolean;
  engineeringMode: boolean;
  /** The engineering mode switch reads "unavailable". */
  unavailable: boolean;
  /** Undefined without a presence entity. */
  presence?: Presence;
  bands: GateBand[];
  zones: MapZone[];
  /** Zone edges in meters, nearest first, each once. */
  zoneEdges: number[];
  targets: MapTarget[];
  /** Undefined while the energies are not live. */
  heldBy?: string;
}

/** Faint fill opacity, stronger as energy climbs. */
export function stripeLevel(energy: number | undefined): number {
  if (energy === undefined || energy <= 0) return 0;
  const share = Math.min(MAX_ENERGY, energy) / MAX_ENERGY;
  return Number((0.05 + 0.4 * share).toFixed(3));
}

function distanceMeters(hass: HomeAssistant, id: string | undefined): number | undefined {
  const v = numState(hass, id);
  if (v === undefined) return undefined;
  // Centimeters unless the entity says otherwise.
  return convert(v, uomOf(hass, id, "cm"), "m");
}

function stateOf(hass: HomeAssistant, id: string | undefined): string | undefined {
  return id ? hass.states[id]?.state : undefined;
}

function mapZones(hass: HomeAssistant, m: EntityMap): MapZone[] {
  const bounds = [m.zone_1_start, m.end_zone_1, m.end_zone_2, m.end_zone_3].map((id) =>
    distanceMeters(hass, id)
  );
  const occupancy = [m.zone_1_occupancy, m.zone_2_occupancy, m.zone_3_occupancy];
  const zones: MapZone[] = [];
  for (let i = 0; i < 3; i++) {
    const startM = bounds[i];
    const endM = bounds[i + 1];
    if (startM === undefined || endM === undefined) continue;
    if (startM < 0 || endM <= startM) continue;
    zones.push({
      number: i + 1,
      startM,
      endM,
      occupied: stateOf(hass, occupancy[i]) === "on",
    });
  }
  return zones;
}

function mapTargets(hass: HomeAssistant, m: EntityMap, unit: MapUnit): MapTarget[] {
  const radar = stateOf(hass, m.radar_target);
  const moving = stateOf(hass, m.moving_target);
  const still = stateOf(hass, m.still_target);
  // No presence entity: the target sensors vouch.
  const presenceOn = radar === undefined ? moving === "on" || still === "on" : radar === "on";
  if (!presenceOn) return [];

  const movingM = moving === "off" ? undefined : distanceMeters(hass, m.moving_distance);
  const stillM = still === "off" ? undefined : distanceMeters(hass, m.still_distance);
  const usable = (v: number | undefined): v is number => v !== undefined && v >= 0;

  if (usable(movingM) && usable(stillM)) {
    if (formatDistance(movingM, unit) === formatDistance(stillM, unit)) {
      return [
        {
          kind: "both",
          meters: movingM,
          label: `${formatDistance(movingM, unit)} moving and still`,
        },
      ];
    }
    return [
      { kind: "moving", meters: movingM, label: `${formatDistance(movingM, unit)} moving` },
      { kind: "still", meters: stillM, label: `${formatDistance(stillM, unit)} still` },
    ];
  }
  if (usable(movingM)) {
    return [{ kind: "moving", meters: movingM, label: `${formatDistance(movingM, unit)} moving` }];
  }
  if (usable(stillM)) {
    return [{ kind: "still", meters: stillM, label: `${formatDistance(stillM, unit)} still` }];
  }
  const detectionM = distanceMeters(hass, m.detection_distance);
  if (usable(detectionM)) {
    return [{ kind: "target", meters: detectionM, label: `${formatDistance(detectionM, unit)} target` }];
  }
  return [];
}

/** Such as "gate 3" or "gates 2, 3 and 4". */
function gateList(gates: number[]): string {
  if (gates.length === 1) return `gate ${gates[0]}`;
  const head = gates.slice(0, -1).join(", ");
  return `gates ${head} and ${gates[gates.length - 1]}`;
}

/** Which gates are above their thresholds. */
export function heldByLine(bands: GateBand[], presence: Presence | undefined): string {
  const moving = bands.filter((b) => b.moving.over).map((b) => b.index);
  const still = bands.filter((b) => b.still.over).map((b) => b.index);
  const parts: string[] = [];
  if (moving.length) parts.push(`moving at ${gateList(moving)}`);
  if (still.length) parts.push(`still at ${gateList(still)}`);
  if (parts.length === 0) return NOTHING_OVER_LINE;
  // "Held on" needs presence to be on.
  const lead = presence === "on" ? "Held on by" : "Over threshold";
  return `${lead}: ${parts.join(", ")}.`;
}

export function gateMapModel(
  hass: HomeAssistant,
  m: EntityMap,
  profile: ProfileKey | undefined,
  unit: MapUnit
): GateMapModel {
  const key: ProfileKey = profile ?? "ld2410";
  const energy = gateEnergyModel(hass, m, profile);
  const gateSizeM = gateSizeMeters(hass, m);
  const live = energy.engineeringMode;

  const stripe = (
    energyId: string | undefined,
    threshold: number | undefined,
    inUse: boolean
  ): GateStripe => {
    const value = live ? numState(hass, energyId) : undefined;
    // Strictly above, as on the chart.
    const over = inUse && value !== undefined && threshold !== undefined && value > threshold;
    return {
      energy: value,
      threshold,
      off: !inUse,
      over,
      level: inUse && !over ? stripeLevel(value) : 0,
    };
  };

  const bands: GateBand[] = energy.gates.map((g) => ({
    index: g.index,
    startM: g.index === 0 ? 0 : (g.index - 1) * gateSizeM,
    endM: g.index * gateSizeM,
    moving: stripe(m.move_energy[g.index], g.moveThr, g.moveInUse),
    still: stripe(m.still_energy[g.index], g.stillThr, g.stillInUse),
  }));

  const radar = stateOf(hass, m.radar_target);
  const presence: Presence | undefined =
    radar === undefined ? undefined : radar === "on" ? "on" : radar === "off" ? "clear" : "unknown";

  const zones = mapZones(hass, m);
  const zoneEdges = [...new Set(zones.flatMap((z) => [z.startM, z.endM]))].sort((a, b) => a - b);

  return {
    profile: key,
    fovDeg: GATE_MAP_FOV_DEG[key],
    unit,
    gateSizeM,
    maxRangeM: Math.max(1, bands.length - 1) * gateSizeM,
    present: energy.present,
    engineeringMode: live,
    unavailable: energy.unavailable,
    presence,
    bands,
    zones,
    zoneEdges,
    targets: mapTargets(hass, m, unit),
    heldBy: live ? heldByLine(bands, presence) : undefined,
  };
}

/** Such as "1.5 to 2.25 m"; gate 0 differs. */
export function gateRangeText(band: GateBand, unit: MapUnit): string {
  if (band.index === 0) return "at the sensor";
  return `${formatEdge(band.startM, unit)} to ${formatEdge(band.endM, unit)} ${unit}`;
}

function stripeText(name: Channel, s: GateStripe, live: boolean): string {
  if (s.off) return `${name} off`;
  if (!live) {
    return s.threshold === undefined
      ? `${name} threshold unknown`
      : `${name} threshold ${s.threshold}`;
  }
  if (s.energy === undefined) return `${name} unknown`;
  if (s.threshold === undefined) return `${name} ${s.energy}`;
  return `${name} ${s.energy} of ${s.threshold}${s.over ? " (over threshold)" : ""}`;
}

/** A gate's energies in words, without its name. */
export function gateValuesText(model: GateMapModel, index: number): string | undefined {
  const band = model.bands[index];
  if (!band) return undefined;
  if (band.moving.off && band.still.off) return "off. It is outside the range the radar uses.";
  const live = model.engineeringMode;
  return `${stripeText("moving", band.moving, live)}, ${stripeText("still", band.still, live)}.`;
}

/** A gate in words, for the readout. */
export function gateReadout(model: GateMapModel, index: number): string | undefined {
  const band = model.bands[index];
  if (!band) return undefined;
  return `Gate ${band.index} (${gateRangeText(band, model.unit)}): ${gateValuesText(model, index)}`;
}

/** A gate's accessible name; steady between radar updates. */
export function gateName(model: GateMapModel, index: number): string {
  const band = model.bands[index];
  if (!band) return `Gate ${index}`;
  const off = band.moving.off && band.still.off ? ", off" : "";
  return `Gate ${band.index}, ${gateRangeText(band, model.unit)}${off}`;
}

// Geometry: angles from straight up, positive right.

/** The drawing's width in SVG units. */
export const MAP_WIDTH = 380;
/** A narrow card's drawing, so text stays readable. */
export const MAP_WIDTH_COMPACT = 300;
/** Radius of gate 0's wedge around the sensor dot. */
export const SENSOR_BIN_R = 14;
const PAD_TOP = 18;
const PAD_BOTTOM = 24;
const PAD_SIDE = 38;
/** Room for "Zone 1 occupied" beside the fan. */
const PAD_ZONE_LABELS = 104;
/** Room for "occupied" on its own line. */
const PAD_ZONE_LABELS_COMPACT = 64;
/** Above this angle the scale sits under the edge. */
const UNDER_FOV_DEG = 67.5;
const SCALE_LABEL_GAP = 7;
const ZONE_LINE_H = 12;
const LABEL_GAP = 13;
const SCALE_LABEL_W = 40;
/** Estimated width of one label character. */
const CHAR_W = 6.7;

export interface FanLayout {
  width: number;
  height: number;
  /** The sensor dot. */
  cx: number;
  cy: number;
  /** Radius of the farthest gate's outer edge. */
  radius: number;
  fovDeg: number;
  /** Drawn for a narrow card. */
  compact?: boolean;
}

export interface FanFit {
  width?: number;
  padLeft?: number;
  padRight?: number;
  compact?: boolean;
}

/** Estimated width of a 12 unit label. */
export function labelWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += ch === "." || ch === " " ? 3.4 : ch === "m" ? 10.5 : 6.8;
  return round(w);
}

/** Left room the widest scale label needs. */
export function scalePad(model: GateMapModel): number {
  if (model.fovDeg > UNDER_FOV_DEG) return PAD_SIDE;
  let widest = 0;
  for (let n = 1; n < model.bands.length; n++) {
    const text = `${formatEdge(n * model.gateSizeM, model.unit)} ${model.unit}`;
    widest = Math.max(widest, labelWidth(text));
  }
  return Math.max(PAD_SIDE, Math.ceil(widest + SCALE_LABEL_GAP + 2));
}

/** The fan sized for a model and card width. */
export function mapLayout(model: GateMapModel, compact = false): FanLayout {
  const zones = model.zones.length > 0;
  return fanLayout(model.fovDeg, zones, {
    width: compact ? MAP_WIDTH_COMPACT : MAP_WIDTH,
    padLeft: scalePad(model),
    padRight: zones && compact ? PAD_ZONE_LABELS_COMPACT : undefined,
    compact,
  });
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const round = (v: number) => Number(v.toFixed(2));

export function fanLayout(fovDeg: number, zoneLabels: boolean, fit: FanFit = {}): FanLayout {
  const fov = Math.min(90, Math.max(10, fovDeg));
  const width = fit.width ?? MAP_WIDTH;
  const left = fit.padLeft ?? PAD_SIDE;
  const right = fit.padRight ?? (zoneLabels ? PAD_ZONE_LABELS : PAD_SIDE);
  const radius = round((width - left - right) / (2 * Math.sin(rad(fov))));
  return {
    width,
    height: Math.ceil(PAD_TOP + radius + PAD_BOTTOM),
    cx: round(left + radius * Math.sin(rad(fov))),
    cy: round(PAD_TOP + radius),
    radius,
    fovDeg: fov,
    ...(fit.compact ? { compact: true } : {}),
  };
}

/** The radius a distance is drawn at. */
export function radiusFor(layout: FanLayout, meters: number, maxRangeM: number): number {
  if (maxRangeM <= 0) return SENSOR_BIN_R;
  const share = Math.max(0, Math.min(1, meters / maxRangeM));
  return round(SENSOR_BIN_R + share * (layout.radius - SENSOR_BIN_R));
}

export function polar(layout: FanLayout, r: number, angleDeg: number): { x: number; y: number } {
  return {
    x: round(layout.cx + r * Math.sin(rad(angleDeg))),
    y: round(layout.cy - r * Math.cos(rad(angleDeg))),
  };
}

/** An arc across the whole fan, left to right. */
export function arcPath(layout: FanLayout, r: number): string {
  const a = polar(layout, r, -layout.fovDeg);
  const b = polar(layout, r, layout.fovDeg);
  const large = layout.fovDeg * 2 > 180 ? 1 : 0;
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y}`;
}

/** A band between two radii; a wedge from 0. */
export function bandPath(layout: FanLayout, inner: number, outer: number): string {
  const large = layout.fovDeg * 2 > 180 ? 1 : 0;
  const a = polar(layout, outer, -layout.fovDeg);
  const b = polar(layout, outer, layout.fovDeg);
  if (inner <= 0) {
    return `M ${layout.cx} ${layout.cy} L ${a.x} ${a.y} A ${outer} ${outer} 0 ${large} 1 ${b.x} ${b.y} Z`;
  }
  const c = polar(layout, inner, layout.fovDeg);
  const d = polar(layout, inner, -layout.fovDeg);
  return (
    `M ${a.x} ${a.y} A ${outer} ${outer} 0 ${large} 1 ${b.x} ${b.y} ` +
    `L ${c.x} ${c.y} A ${inner} ${inner} 0 ${large} 0 ${d.x} ${d.y} Z`
  );
}

export interface BandShape {
  index: number;
  inner: number;
  outer: number;
  /** Where the moving stripe meets the still one. */
  split: number;
}

/** Each gate's inner, outer and split radii. */
export function bandShapes(model: GateMapModel, layout: FanLayout): BandShape[] {
  return model.bands.map((b) => {
    const inner = b.index === 0 ? 0 : radiusFor(layout, b.startM, model.maxRangeM);
    const outer = b.index === 0 ? SENSOR_BIN_R : radiusFor(layout, b.endM, model.maxRangeM);
    return { index: b.index, inner, outer, split: round((inner + outer) / 2) };
  });
}

export interface PlacedLabel {
  x: number;
  y: number;
  text: string;
  anchor: "start" | "middle" | "end";
  /** A zone label whose zone is occupied. */
  strong?: boolean;
}

/** Scale labels on the left edge, spaced apart.
 *  A wide fan's labels sit under the edge. */
export function scaleLabels(model: GateMapModel, layout: FanLayout): PlacedLabel[] {
  const gates = model.bands.length - 1;
  if (gates < 1) return [];
  const depth = (layout.radius - SENSOR_BIN_R) / gates;
  const under = layout.fovDeg > UNDER_FOV_DEG;
  const perGate = under
    ? depth * Math.sin(rad(layout.fovDeg))
    : depth * Math.cos(rad(layout.fovDeg));
  const needed = under ? SCALE_LABEL_W : LABEL_GAP;
  const step = Math.max(1, Math.ceil(needed / Math.max(perGate, 0.01)));
  const labels: PlacedLabel[] = [];
  for (let n = step; n <= gates; n += step) {
    const meters = n * model.gateSizeM;
    const p = polar(layout, radiusFor(layout, meters, model.maxRangeM), -layout.fovDeg);
    const text = `${formatEdge(meters, model.unit)} ${model.unit}`;
    labels.push(
      under
        ? { x: p.x, y: round(p.y + 13), text, anchor: "middle" }
        : { x: round(p.x - SCALE_LABEL_GAP), y: round(p.y + 4), text, anchor: "end" }
    );
  }
  return labels;
}

/** Zone names beside the right edge, kept apart. */
export function zoneLabels(model: GateMapModel, layout: FanLayout): PlacedLabel[] {
  const tan = Math.tan(rad(layout.fovDeg));
  let lastY = Infinity;
  const labels: PlacedLabel[] = [];
  for (const zone of [...model.zones].sort((a, b) => a.startM - b.startM)) {
    if (zone.startM >= model.maxRangeM) continue;
    const midM = (zone.startM + Math.min(zone.endM, model.maxRangeM)) / 2;
    const p = polar(layout, radiusFor(layout, midM, model.maxRangeM), layout.fovDeg);
    // A narrow card wraps "occupied" under the name.
    const wrap = !!layout.compact && zone.occupied;
    const floor = wrap ? 10 + ZONE_LINE_H : 10;
    const y = Math.max(floor, Math.min(p.y + 4, lastY - LABEL_GAP));
    const name = `Zone ${zone.number}`;
    const lines = wrap ? [name, "occupied"] : [zone.occupied ? `${name} occupied` : name];
    const top = y - (lines.length - 1) * ZONE_LINE_H;
    lastY = top;
    const widest = Math.max(...lines.map((t) => t.length));
    // Keep clear of the fan's edge.
    const edgeX = layout.cx + Math.max(0, layout.cy - (top - 4)) * tan;
    const x = Math.min(Math.max(p.x, edgeX) + 8, layout.width - widest * CHAR_W);
    lines.forEach((text, i) =>
      labels.push({
        x: round(x),
        y: round(top + i * ZONE_LINE_H),
        text,
        anchor: "start",
        strong: zone.occupied,
      })
    );
  }
  return labels;
}

/** Perpendicular gap from the left edge. */
const NUMBER_INSET = 10;
const NUMBER_CHAR_W = 6.2;

type Box = [number, number, number, number];

function labelBox(l: PlacedLabel, charW: number): Box {
  const w = l.text.length * charW;
  const x0 = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2;
  return [x0 - 2, l.y - 11, x0 + w + 2, l.y + 3];
}

/** Digits have no descenders, so sit tighter. */
function numberBox(l: PlacedLabel): Box {
  const half = (l.text.length * NUMBER_CHAR_W) / 2;
  return [l.x - half - 1, l.y - 9, l.x + half + 1, l.y + 1];
}

/** Gate numbers just inside the left edge.
 *  One under a label in `avoid` is left out. */
export function gateNumberLabels(
  model: GateMapModel,
  layout: FanLayout,
  avoid: PlacedLabel[] = []
): PlacedLabel[] {
  const gates = model.bands.length - 1;
  if (gates < 1) return [];
  const depth = (layout.radius - SENSOR_BIN_R) / gates;
  // A wide fan's numbers run sideways.
  const needed = layout.fovDeg > UNDER_FOV_DEG ? 16 : 11;
  const step = Math.max(1, Math.ceil(needed / Math.max(depth, 0.01)));
  const taken = avoid.map((l) => labelBox(l, CHAR_W));
  const labels: PlacedLabel[] = [];
  for (let n = step; n <= gates; n += step) {
    const r = SENSOR_BIN_R + (n - 0.5) * depth;
    const inset = (Math.asin(Math.min(1, NUMBER_INSET / r)) * 180) / Math.PI;
    const p = polar(layout, r, -Math.max(0, layout.fovDeg - inset));
    const l: PlacedLabel = { x: p.x, y: round(p.y + 4), text: String(n), anchor: "middle" };
    const [x0, y0, x1, y1] = numberBox(l);
    if (taken.some(([a, b, c, d]) => x0 < c && x1 > a && y0 < d && y1 > b)) continue;
    labels.push(l);
  }
  return labels;
}

export interface TargetArc {
  r: number;
  label: PlacedLabel;
  kind: MapTarget["kind"];
}

/** Each target's arc and label.
 *  Two labels sit either side of center.
 *  They move right, off the labels in `clear`. */
export function targetArcs(
  model: GateMapModel,
  layout: FanLayout,
  clear: PlacedLabel[] = []
): TargetArc[] {
  const two = model.targets.length > 1;
  const arcs = model.targets.map((t): TargetArc => {
    const r = radiusFor(layout, t.meters, model.maxRangeM);
    const side = !two ? 0 : t.kind === "moving" ? -1 : 1;
    const half = (t.label.length * CHAR_W) / 2;
    // Keep a centered label inside the drawing.
    const x = side === 0 ? Math.min(Math.max(layout.cx, half + 2), layout.width - half - 2) : layout.cx + side * 8;
    const offset = side === 0 ? 0 : 8;
    // A side label follows the arc down.
    const drop = r - Math.sqrt(Math.max(0, r * r - offset * offset));
    return {
      r,
      kind: t.kind,
      label: {
        x: round(x),
        y: round(Math.max(11, layout.cy - r - 5 + drop)),
        text: t.label,
        anchor: side === 0 ? "middle" : side < 0 ? "end" : "start",
      },
    };
  });
  let shift = 0;
  let room = Infinity;
  const numbers = clear.map(numberBox);
  for (const arc of arcs) {
    const [x0, y0, x1, y1] = labelBox(arc.label, CHAR_W);
    room = Math.min(room, layout.width - x1);
    for (const [, b, right, d] of numbers) {
      if (y0 < d && y1 > b && right > x0) shift = Math.max(shift, right - x0 + 1);
    }
  }
  shift = Math.min(shift, Math.max(0, room));
  if (shift <= 0) return arcs;
  return arcs.map((a) => ({ ...a, label: { ...a.label, x: round(a.label.x + shift) } }));
}
