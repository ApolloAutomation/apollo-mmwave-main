/** An LD2450 zone map on Wall, High and Ceiling. */

import { describe, expect, it, vi } from "vitest";
import { ZoneMapCard } from "../src/zone-map/card";
import { ZONES_GET } from "../src/zone-map/api";
import { CELL_MM, CellGrid } from "../src/zone-map/cells";
import { pointInPolygon, rotateToMap } from "../src/zone-map/geometry";
import { formatDistance } from "../src/zone-map/format";
import { COVERAGE_ZONE_STEPS, floorPoint, footprintOutline, mountGeometry } from "../src/mounts";
import {
  ADMIN_ONLY_TITLE,
  CEILING_SIDE_EXPLAIN,
  COVERAGE_ZONE_LABEL,
  FIRMWARE_ZONES_NOTE,
  MOUNT_STATUS_DEFAULT_LD2450,
  MOUNT_STATUS_SAVED_CEILING_LD2450,
  MOUNT_STATUS_SAVED_HIGH,
  ROOM_ZONE_ADD_LABEL,
  TEST_BAND_END,
  TEST_CENTER,
  TEST_CHECK_CENTER,
  TEST_CHECK_EDGE,
  TEST_CHECK_FAR,
  TEST_CHECK_NEAR,
  TEST_LABEL,
  TEST_LABEL_HIGH,
  TEST_NEAR,
  TEST_SIDE,
  TEST_TITLE_CEILING_LD2450,
  TILT_LOCKED_TOAST,
  WALK_HINT_START_MIRRORED,
  CEILING_BAND_NOTE,
  ceilingBandLine,
  ceilingBandRangeLabel,
  highCoverageLine,
  testBandEdge,
  testBetween,
  testFar,
  testLostInside,
  testOut,
} from "../src/zone-map/copy";

const DEV = "devhall";
const B = "hallway_radar";
const MM = { unit_of_measurement: "mm", device_class: "distance" };
const PAIRS = [1, 2, 3].map((n) => ({ x: `sensor.${B}_target_${n}_x`, y: `sensor.${B}_target_${n}_y` }));
const LD2460_PAIRS = [1, 2].map((n) => ({
  x: `sensor.${B}_ld2460_target_${n}_x`,
  y: `sensor.${B}_ld2460_target_${n}_y`,
}));

type Options = { payload?: Record<string, any>; admin?: boolean; feet?: boolean; ld2460?: boolean };

function hassOf({ payload = {}, admin = true, feet = false, ld2460 = false }: Options = {}): any {
  const pairs = ld2460 ? LD2460_PAIRS : PAIRS;
  const ids = pairs.flatMap((p) => [p.x, p.y]);
  const states: Record<string, any> = {};
  ids.forEach((id) => {
    states[id] = { entity_id: id, state: "0", attributes: MM };
  });
  const hass: any = {
    states,
    entities: Object.fromEntries(ids.map((id) => [id, { device_id: DEV, platform: "esphome" }])),
    devices: { [DEV]: { id: DEV, name: "Hallway Radar", manufacturer: "Espressif", model: "esp32" } },
    config: { unit_system: { length: feet ? "mi" : "km" } },
    user: { is_admin: admin },
    payload: {
      zones: {},
      entities: null,
      rotation_deg: 0,
      label: null,
      suggested_entities: pairs,
      ...payload,
    },
    callService: vi.fn(async () => {}),
    connection: { subscribeMessage: vi.fn(async () => () => {}) },
  };
  hass.callWS = vi.fn(async (msg: any) => (msg.type === ZONES_GET ? hass.payload : []));
  return hass;
}

async function mount(hass: any, config: Record<string, any> = {}) {
  const card: any = new ZoneMapCard();
  card.setConfig({ device_id: DEV, start_locked: false, ...config });
  card.hass = hass;
  await vi.waitFor(() => expect(card._zoneConfigPayload || card._loadError).toBeTruthy());
  return card;
}

const $ = (card: any, id: string) => card.shadowRoot.getElementById(id);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function writes(hass: any): any[] {
  return hass.callService.mock.calls
    .filter((call: any[]) => call[1] === "update_zone")
    .map((call: any[]) => call[2]);
}

function toasts(card: any): string[] {
  const seen: string[] = [];
  card.addEventListener("hass-notification", (event: any) => seen.push(event.detail?.message));
  return seen;
}

function push(card: any, hass: any, changes: Record<string, any>) {
  hass.payload = { ...hass.payload, ...changes };
  card._applyZoneConfig(hass.payload);
}

/** The targets stand at raw `points` (mm); the other slots are empty. */
function at(card: any, hass: any, points: Array<[number, number]>) {
  const states = { ...hass.states };
  PAIRS.forEach((pair, i) => {
    const p = points[i] ?? [0, 0];
    states[pair.x] = { entity_id: pair.x, state: String(p[0]), attributes: MM };
    states[pair.y] = { entity_id: pair.y, state: String(p[1]), attributes: MM };
  });
  hass.states = states;
  card.hass = { ...hass, states };
}

function type(card: any, id: string, value: string) {
  const input = $(card, id);
  input.value = value;
  input.dispatchEvent(new Event("change"));
}

const HIGH = { mount: "high" };
const CEILING = { mount: "ceiling" };
const raw = (floorY: number, dz: number) => Math.sqrt(floorY * floorY + dz * dz);

describe("Mounted on, for an LD2450", () => {
  it("offers Wall, High and Ceiling, and an LD2460 only Wall and Ceiling", async () => {
    const card = await mount(hassOf());
    expect($(card, "mountOption").hidden).toBe(false);
    expect(["btnMountWall", "btnMountHigh", "btnMountCeiling"].map((id) => $(card, id).hidden)).toEqual([
      false,
      false,
      false,
    ]);
    expect($(card, "mountSwitch").classList.contains("three")).toBe(true);
    const ld2460 = await mount(hassOf({ ld2460: true }));
    expect($(ld2460, "btnMountHigh").hidden).toBe(true);
    expect($(ld2460, "mountSwitch").classList.contains("three")).toBe(false);
  });

  it("keeps a wall exactly as before: the cone, no new fields or tools", async () => {
    const card = await mount(hassOf());
    expect($(card, "mountStatus").textContent).toBe(MOUNT_STATUS_DEFAULT_LD2450);
    expect($(card, "btnMountWall").getAttribute("aria-checked")).toBe("true");
    expect($(card, "mountDetails").hidden).toBe(true);
    expect($(card, "ceilingHeightOption").hidden).toBe(true);
    expect($(card, "btnTestChip").hidden).toBe(true);
    expect($(card, "btnRoomZoneAdd").hidden).toBe(true);
    expect($(card, "historyMountNote").hidden).toBe(true);
    expect(card._footprint()).toBeUndefined();
    expect([card.coneYMax, card.coneFovDeg]).toEqual([6000, 120]);
    expect($(card, "coneRotationLabel").textContent).toBe("Cone rotation: ");
    expect(card._toMap(300, 1562)).toEqual({ x: 300, y: 1562 });
  });

  it("saves High at once, with only the mount, and shows its fields", async () => {
    const hass = hassOf();
    const card = await mount(hass);
    const said = toasts(card);
    $(card, "btnMountHigh").click();
    expect(writes(hass)).toEqual([{ device_id: DEV, mount: "high" }]);
    await settle();
    expect(said).toContain("Map set to a high mount");
    expect($(card, "mountStatus").textContent).toBe(MOUNT_STATUS_SAVED_HIGH);
    expect($(card, "mountDetails").hidden).toBe(false);
    expect(["mountHeightField", "tiltField", "personHeightField"].map((id) => $(card, id).hidden)).toEqual([
      false,
      false,
      false,
    ]);
    expect($(card, "ceilingBandNote").hidden).toBe(true);
    expect($(card, "ceilingSideExplain").hidden).toBe(true);
    expect($(card, "footprintLine").textContent).toBe(highCoverageLine("0.6 m", "5.9 m"));
    expect($(card, "highNearNote").hidden).toBe(false);
    expect($(card, "firmwareZonesNote").textContent).toBe(FIRMWARE_ZONES_NOTE);
    expect($(card, "historyMountNote").hidden).toBe(false);
    expect($(card, "coneRotationLabel").textContent).toBe("Cone rotation: ");
    expect($(card, "mountHeightInput").value).toBe("2.20");
    expect($(card, "personHeightInput").value).toBe("1.00");
    expect($(card, "tiltSlider").value).toBe("30");
  });

  it("words the coverage line in feet on a feet map", async () => {
    const card = await mount(hassOf({ feet: true, payload: HIGH }));
    expect($(card, "footprintLine").textContent).toBe(
      highCoverageLine(formatDistance(559.6, "ft"), formatDistance(5878.8, "ft"))
    );
    expect($(card, "mountHeightInput").value).toBe("7.2");
  });

  it("shows Ceiling's explanation and its band, and no wall line or Flip room side", async () => {
    const card = await mount(hassOf({ payload: CEILING }));
    expect($(card, "mountStatus").textContent).toBe(MOUNT_STATUS_SAVED_CEILING_LD2450);
    expect($(card, "ceilingHeightOption").hidden).toBe(false);
    expect($(card, "ceilingCoverageLine").hidden).toBe(true);
    expect($(card, "mountHeightField").hidden).toBe(true);
    expect($(card, "tiltField").hidden).toBe(true);
    expect($(card, "ceilingSideExplain").textContent).toBe(CEILING_SIDE_EXPLAIN);
    expect($(card, "ceilingSideExplain").hidden).toBe(false);
    expect(CEILING_SIDE_EXPLAIN).toContain("cannot tell which side of it a person is on");
    expect($(card, "ceilingBandNote").hidden).toBe(false);
    expect($(card, "ceilingBandNote").textContent).toBe(CEILING_BAND_NOTE);
    expect($(card, "footprintLine").textContent).toBe(ceilingBandLine("5.9 m", "1.2 m"));
    expect($(card, "coneRotationLabel").textContent).toBe("Map rotation: ");
    expect(card._rangeLabelText()).toBe(ceilingBandRangeLabel("5.9 m", "1.2 m"));
    expect(card._isTopDown()).toBe(false);
    // The card names no wall, room side or flip.
    for (const id of ["flipSideOption", "flipSideToggle", "flipSideHint", "ceilingStripNote"]) {
      expect($(card, id)).toBeNull();
    }
    const details = $(card, "mountDetails").textContent;
    expect(details).not.toMatch(/wall line|room side|near a wall/i);
    // Map rotation and the display flip stay.
    expect($(card, "coneAngleSlider")).not.toBeNull();
    expect($(card, "mirrorToggle")).not.toBeNull();
  });

  it("lets only an administrator change anything, and says what is in use", async () => {
    const card = await mount(hassOf({ admin: false, payload: HIGH }));
    expect($(card, "mountStatus").textContent).toBe(MOUNT_STATUS_SAVED_HIGH);
    for (const id of ["btnMountWall", "btnMountHigh", "btnMountCeiling"]) {
      expect($(card, id).disabled).toBe(true);
      expect($(card, id).title).toBe(ADMIN_ONLY_TITLE);
    }
    for (const id of ["mountHeightInput", "personHeightInput", "tiltSlider"]) {
      expect($(card, id).disabled).toBe(true);
    }
  });
});

describe("High and Ceiling settings", () => {
  it("saves a mount height in mm, and a default to be forgotten", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    type(card, "mountHeightInput", "2.5");
    expect(writes(hass)).toEqual([{ device_id: DEV, mount_height_mm: 2500 }]);
    expect(card._storedMountHeightMm).toBe(2500);
    expect(card._mountInfo().geom.height_mm).toBe(2500);
    await settle();
    type(card, "mountHeightInput", "2.2");
    expect(writes(hass)[1]).toEqual({ device_id: DEV, mount_height_mm: 2200 });
    expect(card._storedMountHeightMm).toBeNull();
  });

  it("clamps a height out of range and says so, and saves nothing for a word", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    type(card, "mountHeightInput", "abc");
    expect(writes(hass)).toEqual([]);
    expect($(card, "mountHeightNote").hidden).toBe(false);
    type(card, "mountHeightInput", "9");
    expect(writes(hass)).toEqual([{ device_id: DEV, mount_height_mm: 4000 }]);
    expect($(card, "mountHeightNote").hidden).toBe(false);
  });

  it.each([
    // Feet: each limit as shown.
    [true, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "3.9", 1200, true],
    [true, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "13.1", 3990, true],
    [true, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "3.8", 1200, false],
    [true, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "13.2", 4000, false],
    [true, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "6.6", 2000, true],
    [true, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "0.0", 0, true],
    [true, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "6.7", 2000, false],
    [true, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "-0.1", 0, false],
    [true, CEILING, "personHeightInput", "personHeightNote", "target_height_mm", "6.6", 2000, true],
    [true, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "6.6", 2010, true],
    [true, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "13.1", 3990, true],
    [true, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "6.5", 2000, false],
    [true, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "13.2", 4000, false],
    // Meters: the limits type back exactly.
    [false, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "1.20", 1200, true],
    [false, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "4.00", 4000, true],
    [false, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "1.19", 1200, false],
    [false, HIGH, "mountHeightInput", "mountHeightNote", "mount_height_mm", "4.01", 4000, false],
    [false, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "2.00", 2000, true],
    [false, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "0.00", 0, true],
    [false, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "2.01", 2000, false],
    [false, HIGH, "personHeightInput", "personHeightNote", "target_height_mm", "-0.01", 0, false],
    [false, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "2.00", 2000, true],
    [false, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "4.00", 4000, true],
    [false, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "1.99", 2000, false],
    [false, CEILING, "ceilingHeightInput", "ceilingRangeNote", "ceiling_height_mm", "4.01", 4000, false],
  ])(
    "feet %s on %o: %s (%s) %s typed %s saves %i mm, in range %s",
    async (feet, payload, input, note, key, text, mm, inRange) => {
      const hass = hassOf({ feet, payload });
      const card = await mount(hass);
      type(card, input, text);
      expect(writes(hass)).toEqual([{ device_id: DEV, [key]: mm }]);
      expect($(card, note).hidden).toBe(inRange);
      // The limit named by the field is the one typed.
      if (inRange) expect($(card, input).value).toBe(text);
    },
  );

  it("saves the person height in feet as mm", async () => {
    const hass = hassOf({ feet: true, payload: CEILING });
    const card = await mount(hass);
    type(card, "personHeightInput", "2.5");
    expect(writes(hass)).toEqual([{ device_id: DEV, target_height_mm: 760 }]);
  });

  it("saves the tilt when let go, and never while locked", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    const slider = $(card, "tiltSlider");
    slider.value = "45";
    slider.dispatchEvent(new Event("input"));
    expect(card._footprint().y_near).toBeCloseTo(211.6, 0);
    expect(writes(hass)).toEqual([]);
    slider.dispatchEvent(new Event("change"));
    expect(writes(hass)).toEqual([{ device_id: DEV, tilt_deg: 45 }]);
    await settle();
    card._toggleLock();
    expect(slider.disabled).toBe(true);
    expect($(card, "tiltLockHint").hidden).toBe(false);
    const said = toasts(card);
    slider.value = "10";
    slider.dispatchEvent(new Event("change"));
    expect(writes(hass)).toHaveLength(1);
    expect(said).toContain(TILT_LOCKED_TOAST);
  });

  it("reads a saved Flip room side without using or writing it", async () => {
    const plain = await mount(hassOf({ payload: CEILING }));
    const hass = hassOf({ payload: { ...CEILING, flip_room_side: true } });
    const card = await mount(hass);
    expect(card._loadError).toBeFalsy();
    expect(card._mountInfo().geom).toEqual(plain._mountInfo().geom);
    expect(card._mountInfo().geom.mirrored).toBe(true);
    expect(card._fittedGrid()).toEqual(plain._fittedGrid());
    expect(card._footprintMapPoints()).toEqual(plain._footprintMapPoints());
    // A push that turns it off changes nothing either.
    const before = card._fittedGrid();
    push(card, hass, { flip_room_side: false });
    expect(card._fittedGrid()).toEqual(before);
    // Saving another setting never sends it.
    type(card, "ceilingHeightInput", "3.00");
    await settle();
    expect(writes(hass)).toEqual([{ device_id: DEV, ceiling_height_mm: 3000 }]);
    expect(card._chooseFlip).toBeUndefined();
  });

  it("puts a setting back when its save is refused", async () => {
    const hass = hassOf({ payload: HIGH });
    hass.callService = vi.fn(async () => {
      throw new Error("Unauthorized");
    });
    const card = await mount(hass);
    type(card, "mountHeightInput", "3");
    await vi.waitFor(() => expect(card._fieldSaves.mount_height_mm.state).toBe("failed"));
    expect(card._storedMountHeightMm).toBeNull();
  });

  it("lets only the latest mount save settle the choice", async () => {
    const hass = hassOf();
    const pending: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];
    hass.callService = vi.fn(() => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })));
    const card = await mount(hass);
    const high = card._chooseMount("high");
    const ceiling = card._chooseMount("ceiling");
    pending[1].resolve();
    await ceiling;
    pending[0].reject(new Error("Refused"));
    await high;
    expect(card._storedMount).toBe("ceiling");
  });

  it("falls back to the confirmed height when every pending save fails", async () => {
    const hass = hassOf({ payload: CEILING });
    const pending: Array<(e: Error) => void> = [];
    hass.callService = vi.fn(() => new Promise<void>((_resolve, reject) => pending.push(reject)));
    const card = await mount(hass);
    const first = card._chooseCeilingHeight("2.8");
    const second = card._chooseCeilingHeight("2.9");
    expect(card._storedHeightMm).toBe(2900);
    pending[0](new Error("Refused"));
    await first;
    pending[1](new Error("Refused"));
    await second;
    expect(card._storedHeightMm).toBeNull();
    expect(card._heightSave.state).toBe("failed");
  });

  it("never lets an old radar's failed save touch a new save", async () => {
    const hass = hassOf({ payload: HIGH });
    const pending: Array<(e: Error) => void> = [];
    hass.callService = vi.fn(() => new Promise<void>((_resolve, reject) => pending.push(reject)));
    const card = await mount(hass);
    const old = card._chooseMountNumber("mount_height_mm", "3");
    card._resetDeviceState();
    push(card, hass, HIGH);
    card._chooseMountNumber("mount_height_mm", "2.5");
    expect(card._storedMountHeightMm).toBe(2500);
    pending[0](new Error("Refused"));
    await old;
    expect(card._storedMountHeightMm).toBe(2500);
    expect(card._fieldSaves.mount_height_mm.state).toBe("saving");
  });

  it("reads a stored default, a wrong type or a value out of range as the default", async () => {
    const card = await mount(
      hassOf({
        payload: { mount: "high", mount_height_mm: 2200, tilt_deg: 61, target_height_mm: "900" },
      })
    );
    expect([card._storedMountHeightMm, card._storedTiltDeg, card._storedTargetHeightMm]).toEqual([
      null,
      null,
      null,
    ]);
    expect(card._mountInfo().geom).toMatchObject({ height_mm: 2200, tilt_deg: 30, target_height_mm: 1000 });
  });

  it("never offers High to an LD2460 with High saved", async () => {
    const card = await mount(hassOf({ ld2460: true, payload: HIGH }));
    expect(card._mountInfo().mount).toBe("wall");
    expect($(card, "mountDetails").hidden).toBe(true);
    expect(card._toMap(0, 1562)).toEqual({ x: 0, y: 1562 });
  });
});

describe("where targets are drawn", () => {
  it("draws a High target where it stands on the floor, rotation and all", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    const m = card._toMap(0, 1562);
    expect(m.x).toBeCloseTo(0, 6);
    expect(m.y).toBeCloseTo(1000, -1);
    push(card, hass, { rotation_deg: 90 });
    const turned = card._toMap(0, 1562);
    const expected = rotateToMap(0, Math.sqrt(1562 ** 2 - 1200 ** 2), 90);
    expect(turned.x).toBeCloseTo(expected.x, 6);
    expect(turned.y).toBeCloseTo(expected.y, 6);
  });

  it("puts a ceiling target on both sides of the radar, whatever flip is saved", async () => {
    for (const payload of [CEILING, { ...CEILING, flip_room_side: true }]) {
      const hass = hassOf({ payload });
      const card = await mount(hass);
      expect(card._toMap(800, 2000).y).toBeCloseTo(1053.6, 0);
      const places = card._places(800, 2000);
      expect(places).toHaveLength(2);
      expect(places[0]).toEqual(card._toMap(800, 2000));
      expect(places[1].x).toBeCloseTo(800, 6);
      expect(places[1].y).toBeCloseTo(-1053.6, 0);
      expect(card._toMap(0, 1600)).toEqual({ x: 0, y: 0 });
      // Turned 90, the twin is across the radar's own line.
      push(card, hass, { rotation_deg: 90 });
      const [here, twin] = card._places(800, 2000);
      expect(here.x).toBeCloseTo(1053.6, 0);
      expect(twin.x).toBeCloseTo(-1053.6, 0);
      expect(twin.y).toBeCloseTo(here.y, 6);
    }
  });

  it("keeps Wall, High and an LD2460 ceiling at one place a target", async () => {
    for (const options of [{}, { payload: HIGH }, { payload: CEILING, ld2460: true }]) {
      const card = await mount(hassOf(options));
      expect(card._places(800, 2000)).toEqual([card._toMap(800, 2000)]);
      expect(card._dots(800, 2000)).toEqual([{ ...card._toMap(800, 2000), twin: false }]);
    }
  });

  /** Each drawCurrentPosition call as [x, y, label, twin, hollow]. */
  function drawnDots(card: any) {
    const spy = vi.spyOn(card, "drawCurrentPosition").mockImplementation(() => {});
    card._drawTrackedTargets();
    const calls = spy.mock.calls.map((call: any[]) => ({
      x: call[0],
      y: call[1],
      color: call[2],
      label: call[3],
      twin: call[4].twin,
      hollow: call[4].hollow,
    }));
    spy.mockRestore();
    return calls;
  }

  it("draws a ceiling target as a dot and a dashed twin with the same number", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    at(card, hass, [[800, 2000]]);
    const dots = drawnDots(card);
    expect(dots).toHaveLength(2);
    expect(dots.map((d: any) => d.twin)).toEqual([false, true]);
    expect(dots[0].label).toBe("1");
    expect(dots[1].label).toBe("1");
    expect(dots[1].color).toBe(dots[0].color);
    expect(dots[0].x).toBeCloseTo(800, 6);
    expect(dots[1].x).toBeCloseTo(800, 6);
    expect(dots[0].y).toBeCloseTo(1053.6, 0);
    expect(dots[1].y).toBeCloseTo(-1053.6, 0);
    // The twin: the same size, a dashed rim.
    const arcs: number[] = [];
    const dashes: number[][] = [];
    card.ctx = new Proxy({} as any, {
      get: (target, prop) =>
        prop in target
          ? target[prop]
          : (...a: any[]) => {
              if (prop === "arc") arcs.push(a[2]);
              if (prop === "setLineDash") dashes.push(a[0]);
            },
      set: (target, prop, value) => ((target[prop] = value), true),
    });
    card.drawCurrentPosition(dots[0].x, dots[0].y, "red", "1", {});
    const solid = [...arcs];
    expect(dashes).toEqual([]);
    arcs.length = 0;
    card.drawCurrentPosition(dots[1].x, dots[1].y, "red", "1", { twin: true });
    expect(arcs).toEqual([card._dotRadius()]);
    expect(Math.max(...solid)).toBeGreaterThan(card._dotRadius());
    expect(solid).toContain(card._dotRadius());
    expect(dashes.some((dash) => dash.length > 0)).toBe(true);
  });

  it("merges the two dots into one under the radar", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    // Raw y under the drop: right under the radar's line.
    at(card, hass, [[300, 1600]]);
    let dots = drawnDots(card);
    expect(dots).toHaveLength(1);
    expect(dots[0]).toMatchObject({ x: 300, y: 0, twin: false, label: "1" });
    // A step out they would overlap: still one dot.
    const merge = card._dotRadius() / card.pxPerY;
    expect(merge).toBeGreaterThan(20);
    at(card, hass, [[310, raw(merge * 0.9, 1700)]]);
    dots = drawnDots(card);
    expect(dots).toHaveLength(1);
    expect(dots[0].y).toBe(0);
    // Farther out they part, the same distance either side.
    at(card, hass, [[320, raw(merge * 1.5, 1700)]]);
    dots = drawnDots(card);
    expect(dots).toHaveLength(2);
    expect(dots[0].y).toBeCloseTo(merge * 1.5, 3);
    expect(dots[1].y).toBeCloseTo(-merge * 1.5, 3);
    // Apart, their rims never cross.
    expect((dots[0].y - dots[1].y) * card.pxPerY).toBeGreaterThan(2 * card._dotRadius());
  });

  it("greys both dots when an ignore zone holds either of them", async () => {
    const zones = {
      "1": { name: "Fan", shape: "rect", data: { x_min: 500, x_max: 1100, y_min: -1300, y_max: -800 }, zone_type: "ignore" },
    };
    const hass = hassOf({ payload: { ...CEILING, zones } });
    const card = await mount(hass);
    at(card, hass, [[800, 2000]]);
    expect(card._targetIgnored(800, 2000)).toBe(true);
    expect(drawnDots(card).map((d: any) => d.hollow)).toEqual([true, true]);
    expect(card._walkTargets()).toEqual([]);
    // Past the zone on both sides.
    at(card, hass, [[810, raw(400, 1700)]]);
    expect(drawnDots(card).map((d: any) => d.hollow)).toEqual([false, false]);
    expect(card._walkTargets()).toHaveLength(1);
  });

  it("keeps the left to right flip, the lock and the unit switch on the ceiling map", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    at(card, hass, [[800, 2000]]);
    const mid = card.valueToPixels(0, "x");
    const right = card.valueToPixels(800, "x");
    expect(right).toBeGreaterThan(mid);
    // Flipped: the same two dots, mirrored left to right.
    push(card, hass, { mirror_x: true });
    expect($(card, "mirrorToggle").checked).toBe(true);
    expect(card.valueToPixels(0, "x")).toBeCloseTo(mid, 6);
    expect(card.valueToPixels(800, "x")).toBeCloseTo(2 * mid - right, 6);
    const dots = drawnDots(card);
    expect(dots.map((d: any) => [Math.round(d.x), Math.round(d.y), d.twin])).toEqual([
      [800, 1054, false],
      [800, -1054, true],
    ]);
    // The map stays centered in feet.
    const metric = card._fittedGrid();
    $(card, "btnUnitFt").click();
    await settle();
    const feet = card._fittedGrid();
    expect(feet.step).not.toBe(metric.step);
    expect(feet.xMin).toBeCloseTo(-feet.xMax, 6);
    expect(feet.yMin).toBeCloseTo(-feet.yMax, 6);
    // Locked: no new zone, and the ceiling's lock wording.
    $(card, "btnLock").click();
    expect(card.isLocked).toBe(true);
    expect($(card, "btnRoomZoneAdd").hidden).toBe(true);
    expect($(card, "coneAngleSlider").disabled).toBe(true);
    $(card, "btnLock").click();
    expect($(card, "btnRoomZoneAdd").hidden).toBe(false);
  });

  it("draws a ceiling trail on both sides, the twin's dashed", async () => {
    const card = await mount(hassOf({ payload: CEILING }));
    const runs: { dash: number[]; ys: number[] }[] = [];
    const ctx = new Proxy({} as any, {
      get: (target, prop) =>
        prop in target
          ? target[prop]
          : (...a: any[]) => {
              if (prop === "save") runs.push({ dash: [], ys: [] });
              if (prop === "setLineDash") runs[runs.length - 1].dash = a[0];
              if (prop === "moveTo" || prop === "lineTo") runs[runs.length - 1].ys.push(a[1]);
            },
      set: (target, prop, value) => ((target[prop] = value), true),
    });
    const trail = [{ t: 1000, x: 0, y: raw(600, 1700) }, { t: 1100, x: 200, y: raw(900, 1700) }];
    card._drawTrailPair(ctx, trail, 1200, "red");
    expect(runs).toHaveLength(2);
    expect(runs[0].dash).toEqual([]);
    expect(runs[1].dash.length).toBeGreaterThan(0);
    expect(runs[0].ys[0]).toBeCloseTo(card.valueToPixels(600, "y"), 6);
    expect(runs[1].ys[0]).toBeCloseTo(card.valueToPixels(-600, "y"), 6);
    expect(runs[1].ys[1]).toBeCloseTo(card.valueToPixels(-900, "y"), 6);
    // A High mount's trail is drawn once.
    const high = await mount(hassOf({ payload: HIGH }));
    runs.length = 0;
    high._drawTrailPair(ctx, trail, 1200, "red");
    expect(runs).toHaveLength(1);
  });

  it("runs a twin trail's dashes on across short steps", async () => {
    const card = await mount(hassOf({ payload: CEILING }));
    const offsets: number[] = [];
    const ctx = new Proxy({} as any, {
      get: (target, prop) => (prop in target ? target[prop] : () => {}),
      set: (target, prop, value) => {
        if (prop === "lineDashOffset") offsets.push(value);
        target[prop] = value;
        return true;
      },
    });
    // 50 mm steps: each shorter than one dash.
    const trail = [0, 1, 2, 3].map((i) => ({ t: 1000 + i * 100, x: i * 50, y: raw(600, 1700) }));
    card._drawTrail(ctx, trail, 1400, "red", true);
    const step = 50 * card.pxPerX;
    expect(offsets).toHaveLength(3);
    offsets.forEach((offset, i) => expect(offset).toBeCloseTo(i * step, 6));
    expect(ctx.lineCap).toBe("butt");
    // The solid trail keeps its round caps and no offset.
    offsets.length = 0;
    card._drawTrail(ctx, trail, 1400, "red");
    expect(offsets).toHaveLength(0);
    expect(ctx.lineCap).toBe("round");
    // A break starts the dashes again.
    const broken = [...trail, { t: 1500, x: 2000, y: raw(600, 1700), brk: true }, { t: 1600, x: 2050, y: raw(600, 1700) }];
    card._drawTrail(ctx, broken, 1600, "red", true);
    expect(offsets[offsets.length - 1]).toBe(0);
  });

  it("lights a zone in a ceiling replay by either side, and draws both dots", async () => {
    const zones = {
      "1": { name: "Far side", shape: "rect", data: { x_min: -500, x_max: 500, y_min: -1200, y_max: -800 } },
      "2": { name: "Near side", shape: "rect", data: { x_min: -500, x_max: 500, y_min: 800, y_max: 1200 } },
      "3": { name: "Elsewhere", shape: "rect", data: { x_min: 1500, x_max: 2500, y_min: -1200, y_max: 1200 } },
    };
    const card = await mount(hassOf({ payload: { ...CEILING, zones } }));
    const slot = {
      t: new Float64Array([1000]),
      x: new Int32Array([0]),
      y: new Int32Array([Math.round(raw(1000, 1700))]),
      gone: new Uint8Array([0]),
    };
    card._history.series = { slots: new Map([[0, slot]]), since: 0, now: 2000, count: 1 };
    card._history.t = 1500;
    const frame = card._replayFrame();
    expect([...frame.lit].sort()).toEqual([1, 2]);
    const spy = vi.spyOn(card, "drawCurrentPosition").mockImplementation(() => {});
    card._drawReplayDots(frame);
    expect(spy.mock.calls.map((call: any[]) => [Math.round(call[1] / 10), call[3], call[4].twin])).toEqual([
      [100, "1", false],
      [-100, "1", true],
    ]);
  });

  it("hides a target in an ignore zone by where it stands on the floor", async () => {
    const zones = {
      "1": { name: "Hall", shape: "rect", data: { x_min: -500, x_max: 500, y_min: 800, y_max: 1200 }, zone_type: "ignore" },
    };
    const hass = hassOf({ payload: { ...HIGH, zones } });
    const card = await mount(hass);
    at(card, hass, [[0, 1562]]);
    expect(card._walkTargets()).toEqual([]);
    push(card, hass, { mount: null });
    expect(card._walkTargets()).toHaveLength(1);
  });

  it("spaces Walk's corners on the floor, not by raw y", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    card._walk = { corners: [{ x: 0, y: 1700 }] };
    at(card, hass, [[0, raw(600, 1700)]]);
    card._walkCorner();
    expect(card._walk.corners).toHaveLength(2);
  });

  it("finishes Walk's corners on the floor", async () => {
    const card = await mount(hassOf({ payload: HIGH }));
    card._walk = { corners: [{ x: -1000, y: 1562 }, { x: 1000, y: raw(3000, 1200) }] };
    const corners = card._walkMapCorners();
    expect(corners).toEqual([
      { x: -1000, y: 1000 },
      { x: 1000, y: 3000 },
    ]);
  });

  it("draws a live trail where the target stood on the floor", async () => {
    const card = await mount(hassOf({ payload: HIGH }));
    const lines: number[][] = [];
    const ctx = new Proxy({} as any, {
      get: (target, prop) =>
        prop in target
          ? target[prop]
          : (...a: number[]) => {
              if (prop === "moveTo" || prop === "lineTo") lines.push(a);
            },
      set: (target, prop, value) => ((target[prop] = value), true),
    });
    card._drawTrail(ctx, [{ t: 1000, x: 0, y: 1562 }, { t: 1100, x: 0, y: raw(2000, 1200) }], 1200, "red");
    expect(lines[0][1]).toBeCloseTo(card.valueToPixels(Math.sqrt(1562 ** 2 - 1200 ** 2), "y"), 6);
    expect(lines[1][1]).toBeCloseTo(card.valueToPixels(2000, "y"), 6);
  });

  it("paints coverage and heat cells where people stood on the floor", async () => {
    const card = await mount(hassOf({ payload: HIGH }));
    const points: number[][] = [];
    const ctx = new Proxy({} as any, {
      get: (target, prop) =>
        prop in target
          ? target[prop]
          : (...a: number[]) => {
              if (prop === "moveTo" || prop === "lineTo") points.push(a);
            },
      set: (target, prop, value) => ((target[prop] = value), true),
    });
    const grid = new CellGrid();
    grid.add(10, 2010);
    card._drawCells(ctx, grid, "0, 0, 0");
    const iy = Math.floor(2010 / CELL_MM);
    const floor = (y: number) => Math.sqrt(y * y - 1200 * 1200);
    expect(points).toHaveLength(4);
    expect(points[0][1]).toBeCloseTo(card.valueToPixels(floor(iy * CELL_MM), "y"), 6);
    expect(points[2][1]).toBeCloseTo(card.valueToPixels(floor((iy + 1) * CELL_MM), "y"), 6);
  });

  /** A canvas context recording each fill's alpha and points. */
  function paintRecorder() {
    const fills: { alpha: number; quads: number[][][] }[] = [];
    let quads: number[][][] = [];
    const ctx = new Proxy({ fillStyle: "" } as any, {
      get: (target, prop) => {
        if (prop in target) return target[prop];
        return (...a: number[]) => {
          if (prop === "beginPath") quads = [];
          if (prop === "moveTo") quads.push([a]);
          if (prop === "lineTo") quads[quads.length - 1].push(a);
          if (prop === "fill") fills.push({ alpha: Number(/, ([\d.]+)\)$/.exec(target.fillStyle)?.[1]), quads });
        };
      },
      set: (target, prop, value) => ((target[prop] = value), true),
    });
    return { ctx, fills };
  }

  /** A quad's area in px, by the shoelace formula. */
  function quadArea(quad: number[][]) {
    return Math.abs(
      quad.reduce((sum, [x, y], i) => {
        const [nx, ny] = quad[(i + 1) % quad.length];
        return sum + x * ny - nx * y;
      }, 0) / 2,
    );
  }

  it.each([
    ["High", HIGH, 1200, 6, [1]],
    ["Ceiling", CEILING, 1700, 8, [1, -1]],
    ["Ceiling with a saved flip", { ...CEILING, flip_room_side: true }, 1700, 8, [1, -1]],
  ])("paints time spent under the radar from its own line out, on %s", async (_name, payload, dz, row, sides) => {
    const card = await mount(hassOf({ payload }));
    expect(card._mountInfo().geom.dz_mm).toBe(dz);
    const { ctx, fills } = paintRecorder();
    const grid = new CellGrid();
    // Nearer than the drop: on the line under the radar.
    grid.add(10, 1010, 500);
    grid.add(10, 410, 100);
    // Out on the floor, far less time.
    grid.add(410, 3010, 20);
    card._drawCells(ctx, grid, "0, 0, 0");
    const quads = fills.flatMap((fill) => fill.quads.map((quad) => ({ alpha: fill.alpha, quad })));
    // A ceiling paints each cell on both sides.
    expect(quads).toHaveLength(2 * sides.length);
    const under = quads.filter(({ quad }) => Math.abs(quad[0][0] - card.valueToPixels(0, "x")) < 1e-6);
    expect(under).toHaveLength(sides.length);
    sides.forEach((side, index) => {
      const cell = under[index];
      expect(quadArea(cell.quad)).toBeGreaterThan(1);
      // The radar's line to the row's far edge.
      const far = side * Math.sqrt(((row + 1) * CELL_MM) ** 2 - dz * dz);
      expect(cell.quad[0][1]).toBeCloseTo(card.valueToPixels(0, "y"), 6);
      expect(cell.quad[1][1]).toBeCloseTo(card.valueToPixels(0, "y"), 6);
      expect(cell.quad[2][1]).toBeCloseTo(card.valueToPixels(far, "y"), 6);
      expect(cell.quad[2][0]).toBeCloseTo(card.valueToPixels(CELL_MM, "x"), 6);
      // Both cells under the drop count.
      expect(cell.alpha).toBe(0.5);
    });
    const floor = quads.filter((entry) => !under.includes(entry));
    expect(floor).toHaveLength(sides.length);
    floor.forEach((cell) => {
      expect(cell.alpha).toBeGreaterThan(0.06);
      expect(cell.alpha).toBeLessThan(0.5);
      expect(quadArea(cell.quad)).toBeGreaterThan(1);
    });
    if (sides.length === 2) {
      // The same cell, mirrored across the radar's line.
      const mid = card.valueToPixels(0, "y");
      floor[0].quad.forEach(([x, y], i) => {
        expect(floor[1].quad[i][0]).toBeCloseTo(x, 6);
        expect(floor[1].quad[i][1] - mid).toBeCloseTo(mid - y, 6);
      });
    }
    // The stored cells are untouched.
    expect(grid.size).toBe(3);
  });

  it.each([5, 1000])("gives the strongest alpha to a painted cell with %i under the drop", async (under) => {
    const card = await mount(hassOf({ payload: CEILING }));
    const { ctx, fills } = paintRecorder();
    const grid = new CellGrid();
    grid.add(410, 3010, 20);
    grid.add(810, 3010, 2);
    grid.add(10, 1010, under);
    card._drawCells(ctx, grid, "0, 0, 0");
    const quads = fills.flatMap((fill) => fill.quads.map((quad) => ({ alpha: fill.alpha, quad })));
    // Three cells, each on both sides of the radar.
    expect(quads).toHaveLength(6);
    quads.forEach(({ quad }) => expect(quadArea(quad)).toBeGreaterThan(1));
    expect(Math.max(...quads.map(({ alpha }) => alpha))).toBe(0.5);
  });

  it("leaves a wall mount's cells square where they were binned", async () => {
    const card = await mount(hassOf());
    const { ctx, fills } = paintRecorder();
    const grid = new CellGrid();
    grid.add(10, 1010);
    card._drawCells(ctx, grid, "0, 0, 0");
    expect(fills).toHaveLength(1);
    const [quad] = fills[0].quads;
    expect(quad[0][1]).toBeCloseTo(card.valueToPixels(1000, "y"), 6);
    expect(quad[2][1]).toBeCloseTo(card.valueToPixels(1200, "y"), 6);
  });

  it("draws the ceiling puck at the center of the map, its tick turning with the map", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    const puck = card._puckFrame();
    expect(puck.x).toBeCloseTo(card._mapW / 2, 6);
    expect(puck.y).toBeCloseTo(card._mapH / 2, 6);
    expect(puck.dirY).toBeCloseTo(1, 6);
    // A saved flip no longer turns it.
    push(card, hass, { flip_room_side: true });
    expect(card._puckFrame()).toEqual(puck);
    for (const rotation of [45, 90, -120]) {
      push(card, hass, { rotation_deg: rotation });
      const turned = card._puckFrame();
      expect(turned.x).toBeCloseTo(card._mapW / 2, 6);
      expect(turned.y).toBeCloseTo(card._mapH / 2, 6);
    }
    push(card, hass, { rotation_deg: 90 });
    expect(card._puckFrame().dirX).toBeCloseTo(1, 6);
  });

  it("replays History with the mount in use now, and says so", async () => {
    const card = await mount(hassOf({ payload: HIGH }));
    const slot = {
      t: new Float64Array([1000]),
      x: new Int32Array([0]),
      y: new Int32Array([1562]),
      gone: new Uint8Array([0]),
    };
    card._history.series = { slots: new Map([[0, slot]]), since: 0, now: 2000, count: 1 };
    card._history.t = 1500;
    const frame = card._replayFrame();
    // Its dot is drawn on the floor.
    const { raw: point } = frame.items[0];
    expect(point).toMatchObject({ x: 0, y: 1562 });
    expect(card._dots(point.x, point.y)[0].y).toBeCloseTo(1000, -1);
    expect($(card, "historyMountNote").hidden).toBe(false);
  });

  it("draws the footprint, not the cone, and on a ceiling a band with no wall line", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    const calls: string[] = [];
    const path: number[][] = [];
    card.ctx = new Proxy({} as any, {
      get: (target, prop) =>
        prop in target
          ? target[prop]
          : (...a: any[]) => {
              calls.push(String(prop));
              if (prop === "moveTo" || prop === "lineTo") path.push(a);
            },
      set: (target, prop, value) => ((target[prop] = value), true),
    });
    card.drawDeviceCone(null);
    expect(calls.filter((c) => c === "lineTo")).toHaveLength(49);
    expect(calls).not.toContain("setLineDash");
    calls.length = 0;
    path.length = 0;
    push(card, hass, { mount: "ceiling" });
    // The push drew a whole frame.
    calls.length = 0;
    path.length = 0;
    card.drawDeviceCone(null);
    // One outline through both sides, no dashed line, the puck.
    expect(calls.filter((c) => c === "moveTo")).toHaveLength(2);
    expect(calls.filter((c) => c === "lineTo")).toHaveLength(98);
    expect(calls).not.toContain("setLineDash");
    expect(calls).toContain("arc");
    // The band mirrors itself around the radar.
    const cx = card.valueToPixels(0, "x");
    const cy = card.valueToPixels(0, "y");
    const outline = path.slice(0, 98);
    const ys = outline.map(([, y]) => y - cy);
    const xs = outline.map(([x]) => x - cx);
    expect(Math.min(...ys)).toBeCloseTo(-Math.max(...ys), 6);
    expect(Math.min(...xs)).toBeCloseTo(-Math.max(...xs), 6);
    expect(Math.max(...ys)).toBeGreaterThan(10);
  });

  it("centers the fitted map on the radar, whatever flip is saved", async () => {
    for (const payload of [CEILING, { ...CEILING, flip_room_side: true }]) {
      const card = await mount(hassOf({ payload }));
      const grid = card._fittedGrid();
      expect(grid.yMax).toBeGreaterThan(1000);
      expect(grid.yMin).toBe(-grid.yMax);
      expect(grid.xMin).toBe(-grid.xMax);
    }
  });
});

describe("the room tools on High and Ceiling", () => {
  it("adds a coverage zone of 32 points, the footprint turned with the map", async () => {
    const hass = hassOf({ payload: { ...HIGH, rotation_deg: 30 } });
    const card = await mount(hass);
    const button = $(card, "btnRoomZoneAdd");
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe(COVERAGE_ZONE_LABEL);
    button.click();
    await settle();
    const zone = card.zones.find((z: any) => z.shape === "polygon");
    const g = mountGeometry("ld2450", null, HIGH);
    const turned = footprintOutline(g, COVERAGE_ZONE_STEPS).map((p) => rotateToMap(p.x, p.y, 30));
    expect(turned).toHaveLength(32);
    // The two far corners meet at 6 m, so one goes.
    const want = turned.filter(
      (p, i) => i === 0 || Math.round(p.x) !== Math.round(turned[i - 1].x) || Math.round(p.y) !== Math.round(turned[i - 1].y)
    );
    expect(zone.data.points).toHaveLength(want.length);
    expect(want.length).toBeGreaterThanOrEqual(31);
    zone.data.points.forEach((p: any, i: number) => {
      expect(Math.abs(p.x - want[i].x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(p.y - want[i].y)).toBeLessThanOrEqual(0.5);
    });
  });

  it.each([
    [0, false],
    [30, false],
    [30, true],
  ])("adds a ceiling coverage zone over the whole band, turned %s, saved flip %s", async (turn, flip) => {
    const payload = { ...CEILING, flip_room_side: flip, rotation_deg: turn };
    const card = await mount(hassOf({ payload }));
    const button = $(card, "btnRoomZoneAdd");
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe(COVERAGE_ZONE_LABEL);
    button.click();
    await settle();
    const zone = card.zones.find((z: any) => z.shape === "polygon");
    expect(zone.data.points).toHaveLength(32);
    const g = mountGeometry("ld2450", null, payload);
    const far = footprintOutline(g)[0].y;
    expect(far).toBeLessThan(-1000);
    // Under the radar, and out on both sides.
    for (const [x, y] of [
      [0, 1600],
      [1000, 1700],
      [-2000, raw(1100, 1700)],
    ]) {
      const floor = floorPoint(g, x, y);
      for (const side of [1, -1]) {
        const at = rotateToMap(floor.x, side * floor.y, turn);
        expect(pointInPolygon(at.x, at.y, zone.data)).toBe(true);
      }
    }
    // Past the band's long edge, on neither.
    for (const side of [1, -1]) {
      const out = rotateToMap(0, side * 1400, turn);
      expect(pointInPolygon(out.x, out.y, zone.data)).toBe(false);
    }
  });

  it("keeps the LD2460's whole-room button for its circle", async () => {
    const card = await mount(hassOf({ ld2460: true, payload: CEILING }));
    expect($(card, "btnRoomZoneAdd").textContent).toBe(ROOM_ZONE_ADD_LABEL);
    expect($(card, "btnTestChip").textContent).toBe(TEST_LABEL);
  });
});

describe("Test near and far edge, and Test center and edge", () => {
  it("finds the near edge, the far edge, a side and the space between on High", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    const chip = $(card, "btnTestChip");
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe(TEST_LABEL_HIGH);
    chip.click();
    at(card, hass, [[0, raw(659.6, 1200)]]);
    expect($(card, "testMessage").textContent).toBe(TEST_NEAR);
    at(card, hass, [[0, raw(3000, 1200)]]);
    expect($(card, "testMessage").textContent).toBe(testOut("3.0 m", "2.4 m"));
    at(card, hass, [[0, raw(5800, 1200)]]);
    expect($(card, "testMessage").textContent).toBe(testFar("5.9 m"));
    at(card, hass, [[2600, raw(1000, 1200)]]);
    expect($(card, "testMessage").textContent).toBe(TEST_SIDE);
    expect($(card, "testCheckCenter").textContent).toBe(`✓ ${TEST_CHECK_NEAR}`);
    expect($(card, "testCheckEdge").textContent).toBe(`✓ ${TEST_CHECK_FAR}`);
  });

  it("ticks High's far edge only at the far edge, not at a side", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    $(card, "btnTestChip").click();
    at(card, hass, [[2600, raw(1000, 1200)]]);
    expect($(card, "testMessage").textContent).toBe(TEST_SIDE);
    expect($(card, "testCheckEdge").textContent).toBe(TEST_CHECK_FAR);
    at(card, hass, [[0, raw(5800, 1200)]]);
    expect($(card, "testCheckEdge").textContent).toBe(`✓ ${TEST_CHECK_FAR}`);
  });

  it("finds the center and the edges of the band on a ceiling, in the LD2460's words", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    const chip = $(card, "btnTestChip");
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe(TEST_LABEL);
    expect(chip.textContent).toBe("Test center and edge");
    expect(chip.title).toBe(TEST_TITLE_CEILING_LD2450);
    chip.click();
    expect($(card, "testCheckCenter").textContent).toBe(TEST_CHECK_CENTER);
    expect($(card, "testCheckEdge").textContent).toBe(TEST_CHECK_EDGE);
    at(card, hass, [[0, 1700]]);
    expect($(card, "testMessage").textContent).toBe(TEST_CENTER);
    expect($(card, "testCheckCenter").textContent).toBe(`✓ ${TEST_CHECK_CENTER}`);
    expect($(card, "testCheckEdge").textContent).toBe(TEST_CHECK_EDGE);
    at(card, hass, [[1000, raw(700, 1700)]]);
    expect($(card, "testMessage").textContent).toBe(testBetween("1.2 m", "0.5 m"));
    at(card, hass, [[10, 2000]]);
    expect($(card, "testMessage").textContent).toBe(testBandEdge("1.2 m"));
    expect($(card, "testCheckEdge").textContent).toBe(`✓ ${TEST_CHECK_EDGE}`);
    at(card, hass, [[2900, raw(200, 1700)]]);
    expect($(card, "testMessage").textContent).toBe(TEST_BAND_END);
    expect($(card, "testPanel").textContent).not.toMatch(/wall/i);
  });

  it("says a lost tester was where the band's last message put them", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    $(card, "btnTestChip").click();
    // 2.5 m along, 0.1 m off the line.
    at(card, hass, [[2500, raw(100, 1700)]]);
    expect($(card, "testMessage").textContent).toBe(testBetween("2.5 m", "0.4 m"));
    at(card, hass, []);
    expect($(card, "testMessage").textContent).toBe(testLostInside("2.5 m"));
  });

  it("ticks the band's edge at an end of it too", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    $(card, "btnTestChip").click();
    at(card, hass, [[2900, raw(200, 1700)]]);
    expect($(card, "testMessage").textContent).toBe(TEST_BAND_END);
    expect($(card, "testCheckEdge").textContent).toBe(`✓ ${TEST_CHECK_EDGE}`);
    expect($(card, "testCheckCenter").textContent).toBe(TEST_CHECK_CENTER);
  });

  it("tells a ceiling walker to keep to one side of the radar", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    at(card, hass, [[500, 2000]]);
    card._walk = { corners: [] };
    card._renderWalkPanel();
    expect($(card, "walkHint").textContent).toBe(WALK_HINT_START_MIRRORED);
  });

  it("turns off when the mount changes", async () => {
    const hass = hassOf({ payload: HIGH });
    const card = await mount(hass);
    $(card, "btnTestChip").click();
    expect(card._test).not.toBeNull();
    $(card, "btnMountWall").click();
    expect(card._test).toBeNull();
    expect($(card, "btnTestChip").hidden).toBe(true);
  });
});

describe("Map settings on a phone", () => {
  it("lays out one column, full-width fields and 44 px buttons", async () => {
    const card = await mount(hassOf({ payload: HIGH }));
    const css = card.shadowRoot.querySelector("style").textContent;
    expect(css).toContain(".mount-switch button { flex: 1; min-height: 44px;");
    expect(css).toContain(".mount-field-row label { flex-basis: 100%; }");
    expect(css).toContain(".mount-input { display: inline-flex; align-items: center; gap: 6px; flex: 1 1 100%; min-width: 0; }");
    expect(css).toContain("#tiltSlider { width: 100%; min-height: 44px; }");
    expect(css).toContain("@container map-side (min-width: 480px) and (max-width: 599px) { .mount-switch.three { width: 100%;");
    expect(css).not.toMatch(/\.mount-(?:details|field|explain)[^{]*\{[^}]*\bwidth: \d+px/);
    expect($(card, "mountHeightInput").closest(".mount-input")).not.toBeNull();
  });

  it("gives Ceiling height the same full-width field", async () => {
    const card = await mount(hassOf({ payload: CEILING }));
    expect($(card, "ceilingHeightInput").closest(".mount-input")).not.toBeNull();
    expect($(card, "ceilingHeightInput").closest(".mount-field-row")).not.toBeNull();
  });
});

describe("the grid line under Map settings", () => {
  it("ends the coverage sentence once on High", async () => {
    const card = await mount(hassOf({ payload: HIGH }));
    const text = $(card, "gridInfo").textContent;
    expect(text).toMatch(/Radar range: Covers /);
    expect(text).not.toMatch(/[a-z]\.\./);
  });

  it("gives a ceiling band its caption, not its sentence again", async () => {
    const card = await mount(hassOf({ payload: CEILING }));
    const text = $(card, "gridInfo").textContent;
    expect(text).toContain(` ${ceilingBandRangeLabel("5.9 m", "1.2 m")}. `);
    expect(text).not.toMatch(/Radar range|Covers/);
    expect(text).not.toMatch(/[a-z]\.\./);
    // The sentence is said once, higher up.
    expect($(card, "footprintLine").textContent).toBe(ceilingBandLine("5.9 m", "1.2 m"));
  });
});

describe("Add coverage zone and History", () => {
  it("closes a replay, then adds the zone filled with the footprint", async () => {
    const hass = hassOf({ payload: { ...CEILING, movement_history: true } });
    const card = await mount(hass);
    card._history.open = true;
    card._history.series = { slots: [] };
    card._renderHistoryPanel();
    const button = $(card, "btnRoomZoneAdd");
    expect(button.hidden).toBe(false);
    button.click();
    await settle();
    expect(card._history.open).toBe(false);
    expect(card._replayShowing()).toBe(false);
    expect($(card, "historyPanel").hidden).toBe(true);
    expect(writes(hass).map((w) => [w.zone_id, w.shape])).toEqual([
      [1, "none"],
      [1, "polygon"],
    ]);
  });

  it("closes History before the zone is added, not after", async () => {
    const hass = hassOf({ payload: { ...CEILING, movement_history: true } });
    const card = await mount(hass);
    card._history.open = true;
    card._history.series = { slots: [] };
    const order: string[] = [];
    const close = card._closeHistory.bind(card);
    const add = card._handleAddZone.bind(card);
    card._closeHistory = () => (order.push(card._history.open ? "close" : "noop"), close());
    card._handleAddZone = () => (order.push("add"), add());
    card._addRoomZone();
    expect(order[0]).toBe("close");
    expect(order).toContain("add");
  });
});

describe("the fitted map on High and Ceiling", () => {
  it("keeps the radar off the map's edge", async () => {
    for (const payload of [HIGH, CEILING]) {
      const card = await mount(hassOf({ payload }));
      expect(card._fittedGrid().yMin).toBeLessThan(0);
    }
  });

  /** The band's box, and its share of the map. */
  function bandIn(card: any, grid: any) {
    const points = card._footprintMapPoints();
    const xs = points.map((p: any) => p.x);
    const ys = points.map((p: any) => p.y);
    const box = { xMin: Math.min(...xs), xMax: Math.max(...xs), yMin: Math.min(...ys), yMax: Math.max(...ys) };
    return {
      box,
      inside: box.xMin >= grid.xMin && box.xMax <= grid.xMax && box.yMin >= grid.yMin && box.yMax <= grid.yMax,
      wide: (box.xMax - box.xMin) / (grid.xMax - grid.xMin),
      tall: (box.yMax - box.yMin) / (grid.yMax - grid.yMin),
    };
  }

  it("hugs a ceiling band with the radar at the center, leaving Wall and High near square", async () => {
    const shape = (g: any) => (g.yMax - g.yMin) / (g.xMax - g.xMin);
    for (const feet of [false, true]) {
      const card = await mount(hassOf({ payload: CEILING, feet }));
      const grid = card._fittedGrid();
      // The radar is the map's middle, on both axes.
      expect(grid.xMin).toBeCloseTo(-grid.xMax, 6);
      expect(grid.yMin).toBeCloseTo(-grid.yMax, 6);
      expect(shape(grid)).toBeLessThan(0.6);
      const band = bandIn(card, grid);
      expect(band.inside).toBe(true);
      // No thin sliver: the band fills the map.
      expect(band.wide).toBeGreaterThanOrEqual(0.8);
      expect(band.tall).toBeGreaterThanOrEqual(0.45);
    }
    for (const payload of [{}, HIGH]) {
      const card = await mount(hassOf({ payload }));
      expect(shape(card._fittedGrid())).toBeGreaterThanOrEqual(0.75);
    }
  });

  it("keeps a ceiling map's buttons clear of the band on a phone, above and below", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    const wide = card._fittedGrid();
    card._resizeCanvasTo(340);
    const tall = { xMin: card.xMin, xMax: card.xMax, yMin: card.yMin, yMax: card.yMax };
    const pxPerMm = 340 / (tall.xMax - tall.xMin);
    expect((tall.yMax - tall.yMin) * pxPerMm).toBeGreaterThanOrEqual(240);
    expect(tall.yMax - tall.yMin).toBeGreaterThan(wide.yMax - wide.yMin);
    expect(tall.yMin).toBeCloseTo(-tall.yMax, 6);
    // Both long edges stay clear of the buttons.
    const band = bandIn(card, tall);
    expect((tall.yMax - band.box.yMax) * pxPerMm).toBeGreaterThanOrEqual(76 - 1);
    expect((band.box.yMin - tall.yMin) * pxPerMm).toBeGreaterThanOrEqual(76 - 1);
    // The band still spans the map.
    expect(band.wide).toBeGreaterThanOrEqual(0.8);
    expect(band.tall).toBeGreaterThanOrEqual(0.33);
    push(card, hass, { ceiling_height_mm: 4000 });
    expect(card.yMax).toBeGreaterThan(tall.yMax);
    expect(card.yMin).toBeCloseTo(-card.yMax, 6);
  });

  it("leaves the buttons room past a zone, and keeps the radar centered around it", async () => {
    const zone = { shape: "rect", data: { x_min: -5000, x_max: 3000, y_min: -503, y_max: 2000 } };
    const card = await mount(hassOf({ payload: { ...CEILING, zones: { "1": zone } } }));
    const grid = card._fittedGrid();
    const pxPerMm = 800 / (grid.xMax - grid.xMin);
    expect((grid.yMax - grid.yMin) / (grid.xMax - grid.xMin)).toBeLessThan(0.75);
    expect((grid.yMax - 2000) * pxPerMm).toBeGreaterThanOrEqual(76);
    // The zone reaches one way; the map grows both.
    expect(grid.xMin).toBeLessThanOrEqual(-5000);
    expect(grid.xMax).toBeCloseTo(-grid.xMin, 6);
    expect(grid.yMin).toBeCloseTo(-grid.yMax, 6);
  });

  /** The width a card's map shows at, in CSS px. */
  const shownAt = (grid: any, width: number) =>
    Math.min(width, (window.innerHeight - 200) / ((grid.yMax - grid.yMin) / (grid.xMax - grid.xMin)));

  // 270 is stored as -90: rotation_deg is held to -180..180.
  for (const [label, rotation] of [["0", 0], ["45", 45], ["90", 90], ["180", 180], ["270", -90], ["-120", -120]] as const) {
    it(`fits a ceiling band turned ${label} degrees around the radar`, async () => {
      for (const feet of [false, true]) {
        for (const width of [800, 606, 500, 340]) {
          const card = await mount(hassOf({ feet, payload: { ...CEILING, rotation_deg: rotation } }));
          card._cssMapWidth = width;
          const grid = card._fittedGrid();
          const spanX = grid.xMax - grid.xMin;
          const spanY = grid.yMax - grid.yMin;
          const shown = shownAt(grid, width);
          const pxPerMm = shown / spanX;
          // The radar is the middle of the map.
          expect(grid.xMin).toBeCloseTo(-grid.xMax, 6);
          expect(grid.yMin).toBeCloseTo(-grid.yMax, 6);
          // The side edges are on grid lines.
          expect(Math.abs(grid.xMax / grid.step - Math.round(grid.xMax / grid.step))).toBeLessThan(1e-6);
          const band = bandIn(card, grid);
          expect(band.inside).toBe(true);
          // The buttons stay clear of the band, above and below.
          const clear = (grid.yMax - band.box.yMax) * pxPerMm;
          expect(clear).toBeGreaterThanOrEqual(76 - 1);
          expect((band.box.yMin - grid.yMin) * pxPerMm).toBeGreaterThanOrEqual(76 - 1);
          // No spare grid past the buttons.
          if (spanY * pxPerMm > 241) expect(clear).toBeLessThanOrEqual(76 + 1);
          // Never a sliver: tall and wide enough for every button.
          expect(spanY * pxPerMm).toBeGreaterThanOrEqual(240 - 1);
          expect(shown).toBeGreaterThanOrEqual(300 - 1);
          expect(spanY / spanX).toBeLessThanOrEqual(2 + 1e-9);
          if (rotation === 0 || rotation === 180) {
            expect(shown).toBe(width);
            expect(band.wide).toBeGreaterThanOrEqual(0.8);
            expect(band.tall).toBeGreaterThanOrEqual(0.35);
          } else if (Math.abs(rotation) === 90) {
            // The map narrows to hug an upright band.
            if (width > 400) expect(shown).toBeLessThan(width);
            expect(spanY).toBeGreaterThan(spanX);
            expect(band.wide).toBeGreaterThanOrEqual(0.39);
            expect(band.tall).toBeGreaterThanOrEqual(0.7);
          } else if (rotation === 45) {
            expect(band.wide).toBeGreaterThanOrEqual(0.75);
            expect(band.tall).toBeGreaterThanOrEqual(0.6);
          }
        }
      }
    });
  }

  it("makes a phone's map as tall as the band and its buttons, no taller", async () => {
    const card = await mount(hassOf({ payload: CEILING }));
    card._cssMapWidth = 333;
    const grid = card._fittedGrid();
    const pxPerMm = 333 / (grid.xMax - grid.xMin);
    const band = bandIn(card, grid);
    const bandPx = (band.box.yMax - band.box.yMin) * pxPerMm;
    expect((grid.yMax - grid.yMin) * pxPerMm).toBeCloseTo(bandPx + 2 * 76, 0);
  });

  it("fits the same map turned half a turn, and mirrored turned the other way", async () => {
    const fit = async (rotation: number) => {
      const card = await mount(hassOf({ payload: { ...CEILING, rotation_deg: rotation } }));
      const { xMin, xMax, yMin, yMax } = card._fittedGrid();
      return { xMin, xMax, yMin, yMax };
    };
    expect(await fit(180)).toEqual(await fit(0));
    expect(await fit(-90)).toEqual(await fit(90));
    expect(await fit(-45)).toEqual(await fit(45));
    expect(await fit(135)).toEqual(await fit(45));
  });

  it("keeps a turned band and a big zone within twice the map's width", async () => {
    const zone = { shape: "rect", data: { x_min: -7000, x_max: 7000, y_min: -10000, y_max: 8500 } };
    for (const width of [320, 340, 800]) {
      const card = await mount(hassOf({ payload: { ...CEILING, rotation_deg: 90, zones: { "1": zone } } }));
      card._cssMapWidth = width;
      const grid = card._fittedGrid();
      const spanX = grid.xMax - grid.xMin;
      expect((grid.yMax - grid.yMin) / spanX).toBeLessThanOrEqual(2 + 1e-9);
      expect((grid.yMax - 10000) * (shownAt(grid, width) / spanX)).toBeGreaterThanOrEqual(76 - 1);
    }
  });

  it("bounds a turned band's fit at a tiny width", async () => {
    const card = await mount(hassOf({ payload: { ...CEILING, rotation_deg: 90 } }));
    card._cssMapWidth = 44;
    const grid = card._fittedGrid();
    const spanX = grid.xMax - grid.xMin;
    const spanY = grid.yMax - grid.yMin;
    expect(spanY / spanX).toBeLessThanOrEqual(2 + 1e-9);
    expect(spanX).toBeLessThan(20000);
    expect(spanY).toBeLessThan(20000);
  });

  it("keeps a turned band sane on Expand at 360x640 under a tall header", async () => {
    const hass = hassOf({ payload: { ...CEILING, rotation_deg: 90 } });
    const card = await mount(hass);
    document.body.appendChild(card);
    card._openFullWindow();
    const title = card.shadowRoot.querySelector(".title-row");
    vi.spyOn(title, "getBoundingClientRect").mockImplementation(() => ({ height: 70 }) as DOMRect);
    card._cardMapWidth = 293;
    card._layoutFullWindow({ box: { width: 360, height: 640 } });
    expect(card._fullLayout).toMatchObject({ layout: "stacked", mapWidth: 293 });
    const spanX = card.xMax - card.xMin;
    const spanY = card.yMax - card.yMin;
    expect(spanY / spanX).toBeLessThanOrEqual(1.5 + 1e-9);
    expect(spanY).toBeLessThan(20000);
    card._closeFullWindow({ reason: "user" });
    card.remove();
  });

  /** Expand a ceiling band turned `rotation` degrees in a window. */
  async function expandBand(rotation: number, width: number, height: number, cardMap: number, feet = false) {
    const hass = hassOf({ feet, payload: { ...CEILING, rotation_deg: rotation } });
    const card = await mount(hass);
    document.body.appendChild(card);
    card._cssMapWidth = cardMap;
    card._refitAndDraw();
    card._fullContentBox = () => ({ width, height });
    card._openFullWindow();
    const title = card.shadowRoot.querySelector(".title-row");
    vi.spyOn(title, "getBoundingClientRect").mockImplementation(() => ({ height: 70 }) as DOMRect);
    card._cardMapWidth = cardMap;
    card._layoutFullWindow({ box: { width, height } });
    for (let frame = 0; frame < 8; frame += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (!card._fullFrame) break;
    }
    return { card, hass };
  }

  /** CSS px from the band to the map's nearer edge. */
  function clearOfBand(card: any, width = card._fullLayout.mapWidth) {
    const ys = card._footprintMapPoints().map((p: any) => p.y);
    const clear = Math.min(card.yMax - Math.max(...ys), Math.min(...ys) - card.yMin);
    return clear * (width / (card.xMax - card.xMin));
  }

  it.each([
    [60, 500, 900, 466],
    [75, 520, 920, 486],
    [-120, 480, 854, 446],
    [105, 540, 960, 506],
  ])("fits an expanded band turned %i to the map width shown at %ix%i", async (rotation, width, height, cardMap) => {
    const { card } = await expandBand(rotation, width, height, cardMap);
    expect(card._fullFrame).toBeFalsy();
    expect(card._fitWidthSeen).toBe(card._fullLayout.mapWidth);
    expect(clearOfBand(card)).toBeGreaterThanOrEqual(76 - 1);
    const spanX = card.xMax - card.xMin;
    expect((card.yMax - card.yMin) / spanX).toBeLessThanOrEqual(1.5 + 1e-9);
    // Laid out again, nothing moves.
    const settled = { ...card._fullLayout, yMax: card.yMax, xMax: card.xMax, xMin: card.xMin };
    card._layoutFullWindow();
    card._layoutFullWindow({ box: { width, height } });
    expect({ ...card._fullLayout, yMax: card.yMax, xMax: card.xMax, xMin: card.xMin }).toEqual(settled);
    card._closeFullWindow({ reason: "user" });
    card.remove();
  });

  it("settles an expanded band the same way from either fit", async () => {
    // The fit and the split take turns here: beside wins.
    const { card, hass } = await expandBand(75, 560, 960, 526);
    expect(card._fullLayout).toMatchObject({ layout: "side", mapWidth: 244 });
    expect(card.xMin).toBeCloseTo(-card.xMax, 6);
    expect(card.yMin).toBeCloseTo(-card.yMax, 6);
    // Turned away and back, starting from the other shape.
    push(card, hass, { rotation_deg: 0 });
    card._layoutFullWindow();
    expect(card._fitWidthSeen).toBe(card._fullLayout.mapWidth);
    push(card, hass, { rotation_deg: 75 });
    card._layoutFullWindow();
    expect(card._fullLayout).toMatchObject({ layout: "side", mapWidth: 244 });
    expect(card._fitWidthSeen).toBe(244);
    expect(clearOfBand(card)).toBeGreaterThanOrEqual(76 - 1);
    card._closeFullWindow({ reason: "user" });
    card.remove();
  });

  it.each([
    [false, -105, 1000, 840, 766],
    [false, 120, 1000, 360, 766],
    [true, -105, 960, 800, 766],
  ])("keeps a band turned while expanded inside the window (feet %s, %i at %ix%i)", async (feet, rotation, width, height, cardMap) => {
    const tallOf = (card: any) => (card._fullLayout.mapWidth * (card.yMax - card.yMin)) / (card.xMax - card.xMin);
    const fresh = await expandBand(rotation, width, height, cardMap, feet);
    const want = { ...fresh.card._fullLayout };
    expect(tallOf(fresh.card)).toBeLessThanOrEqual(height);
    fresh.card._closeFullWindow({ reason: "user" });
    fresh.card.remove();
    const { card, hass } = await expandBand(0, width, height, cardMap, feet);
    push(card, hass, { rotation_deg: rotation });
    card._layoutFullWindow();
    expect(card._fullLayout).toEqual(want);
    expect(card._fitWidthSeen).toBe(card._fullLayout.mapWidth);
    expect(tallOf(card)).toBeLessThanOrEqual(height);
    card._closeFullWindow({ reason: "user" });
    card.remove();
  });

  it.each([0, 90])("keeps an expanded band turned %i fitted to its width at 500x900", async (rotation) => {
    const { card } = await expandBand(rotation, 500, 900, 466);
    expect(card._fitWidthSeen).toBe(card._fullLayout.mapWidth);
    expect(clearOfBand(card)).toBeGreaterThanOrEqual(76 - 1);
    card._closeFullWindow({ reason: "user" });
    card.remove();
  });

  it("leaves the buttons room at the width the height cap shows a turned band", async () => {
    const tall = window.innerHeight;
    try {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
      const hass = hassOf({ payload: { ...CEILING, rotation_deg: 90 } });
      const card = await mount(hass);
      document.body.appendChild(card);
      Object.defineProperty($(card, "mapStage"), "clientWidth", { configurable: true, get: () => 606 });
      card._refitAndDraw();
      const spanX = card.xMax - card.xMin;
      const spanY = card.yMax - card.yMin;
      // The canvas shows narrower than the 606 px stage.
      const shown = Math.min(606, 700 / (spanY / spanX));
      expect(shown).toBeLessThan(606);
      expect(clearOfBand(card, shown)).toBeGreaterThanOrEqual(76 - 1);
      expect(card.yMin).toBeCloseTo(-card.yMax, 6);
      // A shorter screen refits for its own cap.
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 640 });
      expect(card._refitForWidth()).toBe(true);
      const shortX = card.xMax - card.xMin;
      const shortShown = Math.min(606, 440 / ((card.yMax - card.yMin) / shortX));
      expect(clearOfBand(card, shortShown)).toBeGreaterThanOrEqual(76 - 1);
      card.remove();
    } finally {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: tall });
    }
  });

  it("fits again when the map is turned, by the slider or the store", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    const wide = { xMin: card.xMin, xMax: card.xMax, yMin: card.yMin, yMax: card.yMax };
    expect(wide.yMax - wide.yMin).toBeLessThan(wide.xMax - wide.xMin);
    const slider = $(card, "coneAngleSlider");
    slider.value = "90";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));
    expect(card.yMax - card.yMin).toBeGreaterThan(card.xMax - card.xMin);
    push(card, hass, { rotation_deg: 180 });
    expect(card.yMax - card.yMin).toBeLessThan(card.xMax - card.xMin);
    expect({ xMin: card.xMin, xMax: card.xMax, yMin: card.yMin, yMax: card.yMax }).toEqual(wide);
  });

  it("refits a ceiling band for the card's width when Expand closes", async () => {
    const hass = hassOf({ payload: CEILING });
    const card = await mount(hass);
    document.body.appendChild(card);
    let shown = 386;
    Object.defineProperty($(card, "mapStage"), "clientWidth", { configurable: true, get: () => shown });
    vi.spyOn(card.canvas, "getBoundingClientRect").mockImplementation(() => ({ width: shown }) as DOMRect);
    card._resizeCanvasTo(386);
    card._openFullWindow();
    expect(card._fullWindow).toBe(true);
    shown = 1880;
    card._layoutFullWindow({ box: { width: 1900, height: 900 } });
    expect(card._fitWidthSeen).toBe(card._fullLayout.mapWidth);
    push(card, hass, { ceiling_height_mm: 2701 });
    shown = 386;
    card._closeFullWindow({ reason: "user" });
    expect(card._fitWidthSeen).toBe(386);
    expect(clearOfBand(card, 386)).toBeGreaterThanOrEqual(76 - 1);
    card.remove();
  });
});
