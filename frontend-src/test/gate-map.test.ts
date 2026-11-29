// The Map view's model, geometry and template markup.

import { describe, it, expect, vi } from "vitest";
import { nothing } from "lit";
import {
  DEFAULT_GATE_SIZE_M,
  ENGINEERING_OFF_LINE,
  GATE_MAP_FOV_DEG,
  GATE_MAP_SLOTS,
  MAP_HINT,
  MAP_WIDTH,
  NOTHING_OVER_LINE,
  SELECT_HINT,
  SENSOR_BIN_R,
  UNAVAILABLE_LINE,
  arcPath,
  bandPath,
  bandShapes,
  fanLayout,
  formatDistance,
  formatEdge,
  gateMapModel,
  gateRangeText,
  gateReadout,
  gateSizeMeters,
  heldByLine,
  mapUnit,
  polar,
  radiusFor,
  scaleLabels,
  stripeLevel,
  targetArcs,
  zoneLabels,
  type MapUnit,
} from "../src/charts/gate-map";
import { presencePill, renderGateMap } from "../src/charts/gate-map-view";
import { GATE_ENERGY_CHART_SLOTS } from "../src/charts/gate-energy-chart";
import { LD2410_PROFILE, LD2412_PROFILE, type RadarProfile } from "../src/profiles";
import type { EntityMap, HassEntity, HomeAssistant } from "../src/types";
import { flat } from "./template-markup";

const M10 = LD2410_PROFILE.entityMap("den");
const M12 = LD2412_PROFILE.entityMap("den");
const CM = { unit_of_measurement: "cm" };

type States = Record<string, string | [string, Record<string, unknown>]>;

function hass(states: States, extra: Partial<HomeAssistant> = {}): HomeAssistant {
  const out: Record<string, HassEntity> = {};
  for (const [id, value] of Object.entries(states)) {
    const [state, attributes] = Array.isArray(value) ? value : [value, {}];
    out[id] = { entity_id: id, state, attributes };
  }
  return { states: out, entities: {}, devices: {}, ...extra };
}

/** Every gate's energies and thresholds, engineering mode on. */
function live(m: EntityMap, over: States = {}): States {
  const states: States = { [m.engineering_mode!]: "on" };
  m.move_energy.forEach((id) => (states[id] = "5"));
  m.still_energy.forEach((id) => (states[id] = "5"));
  m.move_threshold.forEach((id) => (states[id] = "40"));
  m.still_threshold.forEach((id) => (states[id] = "40"));
  return { ...states, ...over };
}

function model(m: EntityMap, profile: RadarProfile, states: States, unit: MapUnit = "m") {
  return gateMapModel(hass(states), m, profile.key, unit);
}

describe("map unit and number formats", () => {
  it("reduces the card's unit to meters or feet", () => {
    expect(mapUnit("m")).toBe("m");
    expect(mapUnit("cm")).toBe("m");
    expect(mapUnit("mm")).toBe("m");
    expect(mapUnit("ft")).toBe("ft");
    expect(mapUnit("in")).toBe("ft");
    expect(mapUnit("yd")).toBe("ft");
  });

  it("follows the unit system without a valid unit", () => {
    expect(mapUnit(undefined)).toBe("m");
    expect(mapUnit(undefined, { config: { unit_system: { length: "km" } } })).toBe("m");
    expect(mapUnit(undefined, { config: { unit_system: { length: "mi" } } })).toBe("ft");
    expect(mapUnit("feet", { config: { unit_system: { length: "mi" } } })).toBe("ft");
    expect(mapUnit("feet")).toBe("m");
  });

  it("writes gate edges without trailing zeros", () => {
    expect(formatEdge(0.75, "m")).toBe("0.75");
    expect(formatEdge(1.5, "m")).toBe("1.5");
    expect(formatEdge(6, "m")).toBe("6");
    expect(formatEdge(0.75, "ft")).toBe("2.5");
    expect(formatEdge(6, "ft")).toBe("19.7");
  });

  it("writes a target distance with one decimal", () => {
    expect(formatDistance(2.62, "m")).toBe("2.6 m");
    expect(formatDistance(3, "m")).toBe("3.0 m");
    expect(formatDistance(2.62, "ft")).toBe("8.6 ft");
  });
});

describe("gate size", () => {
  it("reads the gate size control and falls back to the stock depth", () => {
    expect(gateSizeMeters(hass({ [M10.gate_size!]: "0.2m" }), M10)).toBe(0.2);
    expect(gateSizeMeters(hass({ [M12.gate_size!]: "0.5m" }), M12)).toBe(0.5);
    expect(gateSizeMeters(hass({}), M10)).toBe(DEFAULT_GATE_SIZE_M);
    expect(gateSizeMeters(hass({ [M10.gate_size!]: "unavailable" }), M10)).toBe(0.75);
    expect(gateSizeMeters(hass({ [M10.gate_size!]: "0m" }), M10)).toBe(0.75);
  });

  it("sizes the bands and the range by the reported gate size", () => {
    const fine = model(M10, LD2410_PROFILE, live(M10, { [M10.gate_size!]: "0.2m" }));
    expect(fine.gateSizeM).toBe(0.2);
    expect(fine.maxRangeM).toBeCloseTo(1.6);
    expect(fine.bands[3].startM).toBeCloseTo(0.4);
    expect(fine.bands[3].endM).toBeCloseTo(0.6);
    expect(gateRangeText(fine.bands[3], "m")).toBe("0.4 to 0.6 m");
  });
});

describe("gateMapModel bands", () => {
  it("has nine gates on an LD2410 and fourteen on an LD2412", () => {
    const a = model(M10, LD2410_PROFILE, live(M10));
    const b = model(M12, LD2412_PROFILE, live(M12));
    expect(a.bands).toHaveLength(9);
    expect(a.maxRangeM).toBe(6);
    expect(a.fovDeg).toBe(GATE_MAP_FOV_DEG.ld2410);
    expect(b.bands).toHaveLength(14);
    expect(b.maxRangeM).toBe(9.75);
    expect(b.fovDeg).toBe(GATE_MAP_FOV_DEG.ld2412);
    expect(b.profile).toBe("ld2412");
  });

  it("puts gate 0 at the sensor and gate N in the band ending at N gate sizes", () => {
    const { bands } = model(M10, LD2410_PROFILE, live(M10));
    expect(bands[0]).toMatchObject({ startM: 0, endM: 0 });
    expect(bands[1]).toMatchObject({ startM: 0, endM: 0.75 });
    expect(bands[8]).toMatchObject({ startM: 5.25, endM: 6 });
    expect(gateRangeText(bands[0], "m")).toBe("at the sensor");
    expect(gateRangeText(bands[3], "m")).toBe("1.5 to 2.25 m");
    expect(gateRangeText(bands[3], "ft")).toBe("4.9 to 7.4 ft");
  });

  it("marks a stripe over only when its energy is above its threshold", () => {
    const { bands } = model(
      M10,
      LD2410_PROFILE,
      live(M10, {
        [M10.move_energy[3]]: "62",
        [M10.still_energy[3]]: "40",
        [M10.still_energy[4]]: "41",
      })
    );
    expect(bands[3].moving).toMatchObject({ energy: 62, threshold: 40, over: true, level: 0 });
    // Equal is not above, as on the chart.
    expect(bands[3].still.over).toBe(false);
    expect(bands[3].still.level).toBeGreaterThan(0);
    expect(bands[4].still.over).toBe(true);
    expect(bands[4].moving.over).toBe(false);
  });

  it("fills a quiet stripe faintly, in step with its energy", () => {
    expect(stripeLevel(undefined)).toBe(0);
    expect(stripeLevel(0)).toBe(0);
    expect(stripeLevel(-3)).toBe(0);
    expect(stripeLevel(10)).toBeLessThan(stripeLevel(60));
    expect(stripeLevel(100)).toBeLessThanOrEqual(0.45);
    expect(stripeLevel(250)).toBe(stripeLevel(100));
    const { bands } = model(M10, LD2410_PROFILE, live(M10, { [M10.move_energy[2]]: "0" }));
    expect(bands[2].moving).toMatchObject({ energy: 0, over: false, level: 0 });
  });

  it("never marks a threshold at the top of its range as over", () => {
    const { bands } = model(
      M10,
      LD2410_PROFILE,
      live(M10, { [M10.move_energy[5]]: "100", [M10.move_threshold[5]]: "100" })
    );
    expect(bands[5].moving.over).toBe(false);
  });

  it("applies Max Move Gate and Max Still Gate each to its own stripe", () => {
    const { bands } = model(
      M10,
      LD2410_PROFILE,
      live(M10, {
        [M10.max_move_distance!]: "6",
        [M10.max_still_distance!]: "4",
        [M10.move_energy[5]]: "90",
        [M10.still_energy[5]]: "90",
        [M10.move_energy[7]]: "90",
      })
    );
    expect(bands[4].still.off).toBe(false);
    expect(bands[5].moving).toMatchObject({ off: false, over: true });
    expect(bands[5].still).toMatchObject({ off: true, over: false, level: 0 });
    expect(bands[7].moving).toMatchObject({ off: true, over: false, level: 0 });
  });

  it("turns off the LD2412 gates outside Min Gate to Max Gate", () => {
    const { bands } = model(
      M12,
      LD2412_PROFILE,
      live(M12, {
        [M12.max_move_distance!]: "10",
        [M12.max_still_distance!]: "2",
        [M12.move_energy[1]]: "99",
        [M12.still_energy[11]]: "99",
        [M12.move_energy[2]]: "99",
      })
    );
    expect(bands[1].moving).toMatchObject({ off: true, over: false });
    expect(bands[1].still.off).toBe(true);
    expect(bands[2].moving).toMatchObject({ off: false, over: true });
    expect(bands[10].still.off).toBe(false);
    expect(bands[11].still).toMatchObject({ off: true, over: false });
  });

  it("counts an unread range as in use", () => {
    const { bands } = model(M10, LD2410_PROFILE, live(M10, { [M10.max_move_distance!]: "unknown" }));
    expect(bands.every((b) => !b.moving.off && !b.still.off)).toBe(true);
  });

  it("leaves missing or unread energies and thresholds undefined", () => {
    const states = live(M10, { [M10.move_energy[2]]: "unavailable" });
    delete states[M10.still_energy[2]];
    delete states[M10.still_threshold[4]];
    const { bands, present } = model(M10, LD2410_PROFILE, states);
    expect(present).toBe(true);
    expect(bands[2].moving).toMatchObject({ energy: undefined, over: false, level: 0 });
    expect(bands[2].still.energy).toBeUndefined();
    expect(bands[4].still).toMatchObject({ threshold: undefined, over: false });
  });

  it("draws a device that has only some of its gates", () => {
    const partial: EntityMap = {
      ...M10,
      move_energy: M10.move_energy.slice(0, 5),
      still_energy: M10.still_energy.slice(0, 5),
      move_threshold: M10.move_threshold.slice(0, 5),
      still_threshold: M10.still_threshold.slice(0, 4),
    };
    const m = gateMapModel(hass(live(partial)), partial, "ld2410", "m");
    expect(m.bands).toHaveLength(5);
    expect(m.maxRangeM).toBe(3);
    expect(m.bands[4].still.threshold).toBeUndefined();
  });

  it("shows no energy while engineering mode is off or the radar is offline", () => {
    const off = model(M10, LD2410_PROFILE, live(M10, { [M10.engineering_mode!]: "off", [M10.move_energy[3]]: "90" }));
    expect(off.engineeringMode).toBe(false);
    expect(off.unavailable).toBe(false);
    expect(off.heldBy).toBeUndefined();
    expect(off.bands[3].moving).toMatchObject({ energy: undefined, over: false, level: 0, threshold: 40 });
    const gone = model(M10, LD2410_PROFILE, live(M10, { [M10.engineering_mode!]: "unavailable" }));
    expect(gone.unavailable).toBe(true);
    expect(gone.engineeringMode).toBe(false);
  });

  it("is not present with no gate entity in states", () => {
    const m = model(M10, LD2410_PROFILE, { [M10.engineering_mode!]: "on" });
    expect(m.present).toBe(false);
    expect(renderGateMap(hass({}), M10, m)).toBe(nothing);
  });

  it("keeps the LD2410 view for an undetermined profile", () => {
    const m = gateMapModel(hass(live(M10)), M10, undefined, "m");
    expect(m.profile).toBe("ld2410");
    expect(m.fovDeg).toBe(60);
  });
});

describe("presence and the held on line", () => {
  it("reads presence from the radar target sensor", () => {
    const read = (state?: string) =>
      model(M10, LD2410_PROFILE, live(M10, state === undefined ? {} : { [M10.radar_target!]: state })).presence;
    expect(read("on")).toBe("on");
    expect(read("off")).toBe("clear");
    expect(read("unavailable")).toBe("unknown");
    expect(read("unknown")).toBe("unknown");
    expect(read()).toBeUndefined();
  });

  it("reads the LD2412's presence sensor", () => {
    expect(model(M12, LD2412_PROFILE, live(M12, { [M12.radar_target!]: "on" })).presence).toBe("on");
  });

  it("says nothing is over its threshold", () => {
    const m = model(M10, LD2410_PROFILE, live(M10, { [M10.radar_target!]: "on" }));
    expect(m.heldBy).toBe(NOTHING_OVER_LINE);
    expect(NOTHING_OVER_LINE).toBe("Nothing is over its threshold.");
  });

  it("names what holds presence on", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      live(M10, {
        [M10.radar_target!]: "on",
        [M10.move_energy[3]]: "60",
        [M10.still_energy[3]]: "60",
      })
    );
    expect(m.heldBy).toBe("Held on by: moving at gate 3, still at gate 3.");
  });

  it("lists several gates in order", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      live(M10, {
        [M10.radar_target!]: "on",
        [M10.move_energy[2]]: "60",
        [M10.move_energy[3]]: "60",
        [M10.move_energy[4]]: "60",
        [M10.still_energy[3]]: "60",
        [M10.still_energy[4]]: "60",
      })
    );
    expect(m.heldBy).toBe("Held on by: moving at gates 2, 3 and 4, still at gates 3 and 4.");
  });

  it("does not say held on while presence is clear or unknown", () => {
    const bands = model(M10, LD2410_PROFILE, live(M10, { [M10.still_energy[2]]: "60" })).bands;
    expect(heldByLine(bands, "clear")).toBe("Over threshold: still at gate 2.");
    expect(heldByLine(bands, undefined)).toBe("Over threshold: still at gate 2.");
    expect(heldByLine(bands, "on")).toBe("Held on by: still at gate 2.");
  });

  it("leaves an off gate out of the line however high its energy", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      live(M10, { [M10.max_move_distance!]: "4", [M10.move_energy[6]]: "99", [M10.radar_target!]: "on" })
    );
    expect(m.heldBy).toBe(NOTHING_OVER_LINE);
  });
});

describe("zones", () => {
  const zones = (s: string, a: string, b: string, c: string, extra: States = {}): States =>
    live(M10, {
      [M10.zone_1_start!]: [s, CM],
      [M10.end_zone_1!]: [a, CM],
      [M10.end_zone_2!]: [b, CM],
      [M10.end_zone_3!]: [c, CM],
      ...extra,
    });

  it("reads three zones and their edges in meters", () => {
    const m = model(M10, LD2410_PROFILE, zones("0", "150", "375", "600", { [M10.zone_2_occupancy!]: "on" }));
    expect(m.zones).toEqual([
      { number: 1, startM: 0, endM: 1.5, occupied: false },
      { number: 2, startM: 1.5, endM: 3.75, occupied: true },
      { number: 3, startM: 3.75, endM: 6, occupied: false },
    ]);
    expect(m.zoneEdges).toEqual([0, 1.5, 3.75, 6]);
  });

  it("reads a zone number with no unit as centimeters, and one in meters as meters", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      live(M10, {
        [M10.zone_1_start!]: "0",
        [M10.end_zone_1!]: "150",
        [M10.end_zone_2!]: ["3", { unit_of_measurement: "m" }],
      })
    );
    expect(m.zones.map((z) => [z.startM, z.endM])).toEqual([
      [0, 1.5],
      [1.5, 3],
    ]);
  });

  it("skips a zone whose bounds are missing, unread, inverted or negative", () => {
    expect(model(M10, LD2410_PROFILE, zones("0", "unknown", "375", "600")).zones.map((z) => z.number)).toEqual([3]);
    expect(model(M10, LD2410_PROFILE, zones("0", "300", "200", "600")).zones.map((z) => z.number)).toEqual([1, 3]);
    expect(model(M10, LD2410_PROFILE, zones("-10", "100", "100", "600")).zones.map((z) => z.number)).toEqual([3]);
    expect(model(M10, LD2410_PROFILE, live(M10)).zones).toEqual([]);
  });

  it("has no zones on an LD2412", () => {
    const m = model(M12, LD2412_PROFILE, live(M12));
    expect(m.zones).toEqual([]);
    expect(m.zoneEdges).toEqual([]);
    expect(zoneLabels(m, fanLayout(m.fovDeg, false))).toEqual([]);
  });

  it("labels each zone beside the fan and says which is occupied", () => {
    const m = model(M10, LD2410_PROFILE, zones("0", "150", "375", "600", { [M10.zone_2_occupancy!]: "on" }));
    const layout = fanLayout(m.fovDeg, true);
    const labels = zoneLabels(m, layout);
    expect(labels.map((l) => l.text)).toEqual(["Zone 1", "Zone 2 occupied", "Zone 3"]);
    expect(labels.map((l) => !!l.strong)).toEqual([false, true, false]);
    for (const l of labels) {
      expect(l.anchor).toBe("start");
      expect(l.x).toBeGreaterThan(layout.cx);
      expect(l.x + l.text.length * 6.7).toBeLessThanOrEqual(layout.width + 0.01);
    }
  });

  it("keeps the labels of thin zones apart", () => {
    const m = model(M10, LD2410_PROFILE, zones("100", "110", "120", "130"));
    const ys = zoneLabels(m, fanLayout(m.fovDeg, true)).map((l) => l.y);
    expect(ys).toHaveLength(3);
    expect(ys[0] - ys[1]).toBeGreaterThanOrEqual(13);
    expect(ys[1] - ys[2]).toBeGreaterThanOrEqual(13);
  });

  it("leaves out the label of a zone that starts past the range", () => {
    const m = model(M10, LD2410_PROFILE, zones("0", "300", "700", "900"));
    expect(zoneLabels(m, fanLayout(m.fovDeg, true)).map((l) => l.text)).toEqual(["Zone 1", "Zone 2"]);
  });
});

describe("targets", () => {
  const target = (over: States): States =>
    live(M10, {
      [M10.radar_target!]: "on",
      [M10.moving_target!]: "off",
      [M10.still_target!]: "off",
      [M10.moving_distance!]: ["0", CM],
      [M10.still_distance!]: ["0", CM],
      [M10.detection_distance!]: ["0", CM],
      ...over,
    });

  it("draws a moving target at its distance", () => {
    const m = model(M10, LD2410_PROFILE, target({ [M10.moving_target!]: "on", [M10.moving_distance!]: ["262", CM] }));
    expect(m.targets).toEqual([{ kind: "moving", meters: 2.62, label: "2.6 m moving" }]);
  });

  it("draws a still target at its distance, in feet on a map in feet", () => {
    const states = target({ [M10.still_target!]: "on", [M10.still_distance!]: ["188", CM] });
    const [still] = model(M10, LD2410_PROFILE, states).targets;
    expect(still).toMatchObject({ kind: "still", label: "1.9 m still" });
    expect(still.meters).toBeCloseTo(1.88);
    expect(model(M10, LD2410_PROFILE, states, "ft").targets[0].label).toBe("6.2 ft still");
  });

  it("merges a moving and a still target at the same distance", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      target({
        [M10.moving_target!]: "on",
        [M10.still_target!]: "on",
        [M10.moving_distance!]: ["262", CM],
        [M10.still_distance!]: ["260", CM],
      })
    );
    expect(m.targets).toEqual([{ kind: "both", meters: 2.62, label: "2.6 m moving and still" }]);
  });

  it("draws two arcs for targets at different distances", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      target({
        [M10.moving_target!]: "on",
        [M10.still_target!]: "on",
        [M10.moving_distance!]: ["300", CM],
        [M10.still_distance!]: ["150", CM],
      })
    );
    expect(m.targets.map((t) => t.label)).toEqual(["3.0 m moving", "1.5 m still"]);
    const arcs = targetArcs(m, fanLayout(60, false));
    expect(arcs[0].label.anchor).toBe("end");
    expect(arcs[1].label.anchor).toBe("start");
    expect(arcs[0].label.x).toBeLessThan(arcs[1].label.x);
    expect(arcs[0].r).toBeGreaterThan(arcs[1].r);
  });

  it("falls back to the detection distance", () => {
    const states = target({ [M10.detection_distance!]: ["410", CM] });
    delete states[M10.moving_distance!];
    delete states[M10.still_distance!];
    expect(model(M10, LD2410_PROFILE, states).targets).toEqual([
      { kind: "target", meters: 4.1, label: "4.1 m target" },
    ]);
  });

  it("draws nothing while presence is not on", () => {
    for (const presence of ["off", "unavailable", "unknown"]) {
      const m = model(
        M10,
        LD2410_PROFILE,
        target({
          [M10.radar_target!]: presence,
          [M10.moving_target!]: "on",
          [M10.moving_distance!]: ["262", CM],
        })
      );
      expect(m.targets).toEqual([]);
    }
  });

  it("draws nothing for an unread distance", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      target({
        [M10.moving_target!]: "on",
        [M10.moving_distance!]: ["unknown", CM],
        [M10.detection_distance!]: ["unknown", CM],
      })
    );
    expect(m.targets).toEqual([]);
  });

  it("lets the target sensors vouch when there is no presence sensor", () => {
    const states = target({ [M10.moving_target!]: "on", [M10.moving_distance!]: ["100", CM] });
    delete states[M10.radar_target!];
    expect(model(M10, LD2410_PROFILE, states).targets.map((t) => t.label)).toEqual(["1.0 m moving"]);
  });

  it("draws no arc on an LD2412, whose profile has no distance sensor", () => {
    expect(M12.moving_distance).toBeUndefined();
    const m = model(
      M12,
      LD2412_PROFILE,
      live(M12, { [M12.radar_target!]: "on", [M12.moving_target!]: "on", [M12.still_target!]: "on" })
    );
    expect(m.targets).toEqual([]);
    expect(targetArcs(m, fanLayout(m.fovDeg, false))).toEqual([]);
  });

  it("keeps a target past the range on the fan's outer edge", () => {
    const m = model(M10, LD2410_PROFILE, target({ [M10.moving_target!]: "on", [M10.moving_distance!]: ["900", CM] }));
    const layout = fanLayout(60, false);
    const [arc] = targetArcs(m, layout);
    expect(arc.r).toBe(layout.radius);
    expect(arc.label.text).toBe("9.0 m moving");
    expect(arc.label.y).toBeGreaterThanOrEqual(11);
  });
});

describe("gate readout", () => {
  it("gives the energy against the threshold for both stripes", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      live(M10, { [M10.move_energy[3]]: "62", [M10.still_energy[3]]: "12" })
    );
    expect(gateReadout(m, 3)).toBe(
      "Gate 3 (1.5 to 2.25 m): moving 62 of 40 (over threshold), still 12 of 40."
    );
    expect(gateReadout(m, 0)).toBe("Gate 0 (at the sensor): moving 5 of 40, still 5 of 40.");
  });

  it("writes the range in feet on a map in feet", () => {
    const m = model(M10, LD2410_PROFILE, live(M10), "ft");
    expect(gateReadout(m, 2)).toBe("Gate 2 (2.5 to 4.9 ft): moving 5 of 40, still 5 of 40.");
  });

  it("says when the gate is off", () => {
    const m = model(M12, LD2412_PROFILE, live(M12, { [M12.max_move_distance!]: "9" }));
    expect(gateReadout(m, 12)).toBe(
      "Gate 12 (8.25 to 9 m): off. It is outside the range the radar uses."
    );
  });

  it("says which stripe is off when only one is", () => {
    const m = model(
      M10,
      LD2410_PROFILE,
      live(M10, { [M10.max_move_distance!]: "8", [M10.max_still_distance!]: "5" })
    );
    expect(gateReadout(m, 6)).toBe("Gate 6 (3.75 to 4.5 m): moving 5 of 40, still off.");
  });

  it("covers a missing energy or threshold", () => {
    const states = live(M10, { [M10.move_energy[2]]: "unknown" });
    delete states[M10.still_threshold[2]];
    expect(gateReadout(model(M10, LD2410_PROFILE, states), 2)).toBe(
      "Gate 2 (0.75 to 1.5 m): moving unknown, still 5."
    );
  });

  it("gives the thresholds while engineering mode is off", () => {
    const states = live(M10, { [M10.engineering_mode!]: "off" });
    delete states[M10.still_threshold[2]];
    expect(gateReadout(model(M10, LD2410_PROFILE, states), 2)).toBe(
      "Gate 2 (0.75 to 1.5 m): moving threshold 40, still threshold unknown."
    );
  });

  it("has nothing to say for a gate the device does not have", () => {
    expect(gateReadout(model(M10, LD2410_PROFILE, live(M10)), 9)).toBeUndefined();
    expect(gateReadout(model(M10, LD2410_PROFILE, live(M10)), -1)).toBeUndefined();
  });
});

describe("fan geometry", () => {
  it("fits the fan in the drawing for both chips, with and without zone labels", () => {
    for (const [fov, zones] of [
      [60, true],
      [60, false],
      [75, false],
    ] as const) {
      const l = fanLayout(fov, zones);
      expect(l.width).toBe(MAP_WIDTH);
      const left = polar(l, l.radius, -fov);
      const right = polar(l, l.radius, fov);
      expect(left.x).toBeGreaterThanOrEqual(30);
      expect(right.x).toBeLessThanOrEqual(MAP_WIDTH - (zones ? 100 : 30));
      expect(l.cy - l.radius).toBeGreaterThanOrEqual(12);
      expect(l.height).toBeGreaterThan(l.cy + 18);
      expect(left.y).toBeCloseTo(right.y);
    }
  });

  it("opens upward from the sensor", () => {
    const l = fanLayout(60, false);
    expect(polar(l, 100, 0).x).toBe(l.cx);
    expect(polar(l, 100, 0).y).toBeCloseTo(l.cy - 100);
    expect(polar(l, 100, 60).x).toBeGreaterThan(l.cx);
    expect(polar(l, 100, -60).x).toBeLessThan(l.cx);
    expect(polar(l, 100, 60).y).toBeCloseTo(l.cy - 50);
  });

  it("clamps an out of range angle", () => {
    expect(fanLayout(170, false).fovDeg).toBe(90);
    expect(fanLayout(0, false).fovDeg).toBe(10);
  });

  it("maps distance to radius linearly past the sensor bin, clamped to the fan", () => {
    const l = fanLayout(60, false);
    expect(radiusFor(l, 0, 6)).toBe(SENSOR_BIN_R);
    expect(radiusFor(l, 6, 6)).toBe(l.radius);
    expect(radiusFor(l, 3, 6)).toBeCloseTo((SENSOR_BIN_R + l.radius) / 2, 1);
    expect(radiusFor(l, 99, 6)).toBe(l.radius);
    expect(radiusFor(l, -1, 6)).toBe(SENSOR_BIN_R);
    expect(radiusFor(l, 1, 0)).toBe(SENSOR_BIN_R);
  });

  it("gives every gate a band, gate 0 the wedge at the sensor", () => {
    for (const [m, profile] of [
      [M10, LD2410_PROFILE],
      [M12, LD2412_PROFILE],
    ] as const) {
      const mod = model(m, profile, live(m));
      const l = fanLayout(mod.fovDeg, false);
      const shapes = bandShapes(mod, l);
      expect(shapes).toHaveLength(mod.bands.length);
      expect(shapes[0]).toMatchObject({ inner: 0, outer: SENSOR_BIN_R });
      expect(shapes[1].inner).toBe(SENSOR_BIN_R);
      expect(shapes[shapes.length - 1].outer).toBe(l.radius);
      for (let i = 1; i < shapes.length; i++) {
        expect(shapes[i].inner).toBeCloseTo(shapes[i - 1].outer);
        expect(shapes[i].split).toBeGreaterThan(shapes[i].inner);
        expect(shapes[i].split).toBeLessThan(shapes[i].outer);
      }
      const depths = shapes.slice(1).map((s) => s.outer - s.inner);
      expect(Math.max(...depths) - Math.min(...depths)).toBeLessThan(0.05);
    }
  });

  it("writes an arc and a band as closed SVG paths", () => {
    const l = fanLayout(60, false);
    const a = polar(l, 80, -60);
    const b = polar(l, 80, 60);
    expect(arcPath(l, 80)).toBe(`M ${a.x} ${a.y} A 80 80 0 0 1 ${b.x} ${b.y}`);
    const band = bandPath(l, 40, 80);
    expect(band.startsWith(`M ${a.x} ${a.y} A 80 80 0 0 1 ${b.x} ${b.y} L `)).toBe(true);
    expect(band).toContain("A 40 40 0 0 0 ");
    expect(band.endsWith("Z")).toBe(true);
    expect(bandPath(l, 0, 14).startsWith(`M ${l.cx} ${l.cy} L `)).toBe(true);
    expect(arcPath(fanLayout(90, false), 50)).toContain(" 0 0 1 ");
  });

  it("labels the scale on the left edge in the map's unit, spaced apart", () => {
    const mod = model(M10, LD2410_PROFILE, live(M10));
    const l = fanLayout(60, true);
    const labels = scaleLabels(mod, l);
    expect(labels.map((x) => x.text)).toEqual(["1.5 m", "3 m", "4.5 m", "6 m"]);
    for (const x of labels) {
      expect(x.anchor).toBe("end");
      expect(x.x).toBeLessThan(l.cx);
      expect(x.x - x.text.length * 6.7).toBeGreaterThanOrEqual(0);
    }
    for (let i = 1; i < labels.length; i++) {
      expect(labels[i - 1].y - labels[i].y).toBeGreaterThanOrEqual(13);
    }
    const feet = scaleLabels(model(M10, LD2410_PROFILE, live(M10), "ft"), l);
    expect(feet.map((x) => x.text)).toEqual(["4.9 ft", "9.8 ft", "14.8 ft", "19.7 ft"]);
  });

  it("puts a wide fan's scale under its left edge", () => {
    const mod = model(M12, LD2412_PROFILE, live(M12));
    const l = fanLayout(75, false);
    const labels = scaleLabels(mod, l);
    expect(labels.map((x) => x.text)).toEqual(["3 m", "6 m", "9 m"]);
    for (const x of labels) {
      expect(x.anchor).toBe("middle");
      expect(x.y).toBeLessThanOrEqual(l.height - 2);
    }
    for (let i = 1; i < labels.length; i++) {
      expect(labels[i - 1].x - labels[i].x).toBeGreaterThanOrEqual(40);
    }
  });

  it("follows a finer gate size on the scale", () => {
    const mod = model(M10, LD2410_PROFILE, live(M10, { [M10.gate_size!]: "0.2m" }));
    expect(scaleLabels(mod, fanLayout(60, false)).map((x) => x.text)).toEqual([
      "0.4 m",
      "0.8 m",
      "1.2 m",
      "1.6 m",
    ]);
  });
});

describe("renderGateMap", () => {
  const scene = (over: States = {}): States =>
    live(M10, {
      [M10.radar_target!]: "on",
      [M10.moving_target!]: "on",
      [M10.still_target!]: "off",
      [M10.moving_distance!]: ["262", CM],
      [M10.move_energy[4]]: "71",
      [M10.max_still_distance!]: "6",
      [M10.zone_1_start!]: ["0", CM],
      [M10.end_zone_1!]: ["150", CM],
      [M10.end_zone_2!]: ["375", CM],
      [M10.end_zone_3!]: ["600", CM],
      [M10.zone_2_occupancy!]: "on",
      ...over,
    });

  function markup(m: EntityMap, profile: RadarProfile, states: States, selected?: number): string {
    const h = hass(states);
    return flat(
      renderGateMap(h, m, gateMapModel(h, m, profile.key, "m"), { label: profile.label, selected })
    );
  }

  it("draws one focusable gate per register, named by its readout", () => {
    const html = markup(M10, LD2410_PROFILE, scene());
    expect(html.match(/class="gate"/g)).toHaveLength(9);
    expect(html.match(/tabindex="0" role="button"/g)).toHaveLength(9);
    expect(html).toContain('aria-label="LD2410 gate map"');
    expect(html).toContain("aria-label=Gate 4 (2.25 to 3 m): moving 71 of 40 (over threshold), still 5 of 40.");
    expect(markup(M12, LD2412_PROFILE, live(M12)).match(/class="gate"/g)).toHaveLength(14);
    expect(markup(M12, LD2412_PROFILE, live(M12))).toContain('aria-label="LD2412 gate map"');
  });

  it("fills a stripe solid when over, faint below and hatched when off", () => {
    const html = markup(M10, LD2410_PROFILE, scene());
    expect(html.match(/class="stripe over"/g)).toHaveLength(1);
    expect(html).toContain("fill-opacity=0.95");
    expect(html).toContain("fill-opacity=0.07");
    // Still stripes of gates 7 and 8, past Max Still Gate 6.
    expect(html.match(/class="stripe off"/g)).toHaveLength(2);
    expect(html).toContain("url(#apollo-gate-map-off)");
  });

  it("uses theme colors with fallbacks for moving and still", () => {
    const html = markup(M10, LD2410_PROFILE, scene());
    expect(html).toContain("var(--purple-color, #926bc7)");
    expect(html).toContain("var(--green-color, #4caf50)");
  });

  it("draws the zone edges dashed, the zone names and the legend entry", () => {
    const html = markup(M10, LD2410_PROFILE, scene());
    // The edge at 0 is the sensor itself.
    expect(html.match(/class="zone-edge"/g)).toHaveLength(3);
    expect(html).toContain("stroke-dasharray");
    expect(html).toContain(">Zone 2 occupied<");
    expect(html).toContain(">Zone 1<");
    expect(html).toContain("Zone edge");
  });

  it("shows nothing for zones on an LD2412", () => {
    const html = markup(M12, LD2412_PROFILE, live(M12));
    expect(html).not.toContain("zone-edge");
    expect(html).not.toContain("Zone");
  });

  it("draws the target as an arc with its label, never a dot", () => {
    const html = markup(M10, LD2410_PROFILE, scene());
    expect(html.match(/class="target"/g)).toHaveLength(1);
    expect(html).toContain(">2.6 m moving<");
    // The only circle is the sensor.
    expect(html.match(/<circle/g)).toHaveLength(1);
    expect(markup(M12, LD2412_PROFILE, live(M12, { [M12.radar_target!]: "on" }))).not.toContain(
      'class="target"'
    );
  });

  it("outlines the selected gate and reads it out", () => {
    const html = markup(M10, LD2410_PROFILE, scene(), 4);
    expect(html.match(/class="selected"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed=true/g)).toHaveLength(1);
    expect(html).toContain('class="map-readout picked"');
    expect(html).not.toContain(SELECT_HINT);
    const none = markup(M10, LD2410_PROFILE, scene());
    expect(none).not.toContain('class="selected"');
    expect(none).toContain(SELECT_HINT);
    expect(none).not.toContain("aria-pressed=true");
  });

  it("ignores a selection the device has no gate for", () => {
    expect(markup(M10, LD2410_PROFILE, scene(), 12)).toContain(SELECT_HINT);
  });

  it("says what holds presence on, and that the fan shows no direction", () => {
    const html = markup(M10, LD2410_PROFILE, scene());
    expect(html).toContain("Held on by: moving at gate 4.");
    expect(html).toContain(MAP_HINT);
    expect(MAP_HINT).toContain("distance only, not direction");
    for (const text of ["Moving over threshold", "Still over threshold", "Gate off"]) {
      expect(html).toContain(text);
    }
  });

  it("asks for engineering mode with a button while it is off", async () => {
    const h = hass(scene({ [M10.engineering_mode!]: "off" }));
    const callService = vi.fn().mockResolvedValue(undefined);
    h.callService = callService;
    const tpl = renderGateMap(h, M10, gateMapModel(h, M10, "ld2410", "m"));
    const html = flat(tpl);
    expect(html).toContain("Turn on Radar Engineering Mode");
    expect(html).toContain("to see gate energy values.");
    expect(html).toContain('<button type="button" class="overlay"');
    expect(html).not.toContain("stripe over");
    expect(html).not.toContain("Held on by");
    // Zones and off gates still show.
    expect(html).toContain("zone-edge");
    expect(html).toContain("stripe off");
  });

  it("writes the same request without a button when the switch cannot be pressed", () => {
    const html = markup(M10, LD2410_PROFILE, scene({ [M10.engineering_mode!]: "off" }));
    expect(html).not.toContain("<button");
    expect(html).toContain(ENGINEERING_OFF_LINE);
    expect(ENGINEERING_OFF_LINE).toBe("Turn on Radar Engineering Mode to see gate energy values.");
  });

  it("says the radar is unavailable, with no button", () => {
    const h = hass(scene({ [M10.engineering_mode!]: "unavailable" }));
    h.callService = vi.fn();
    const html = flat(renderGateMap(h, M10, gateMapModel(h, M10, "ld2410", "m")));
    expect(html).toContain(UNAVAILABLE_LINE);
    expect(html).not.toContain("<button");
    expect(UNAVAILABLE_LINE).toBe("Radar unavailable. Waiting for the device to reconnect.");
  });

  it("renders zero energies and unknown states without NaN", () => {
    const states = live(M10, { [M10.gate_size!]: "unknown", [M10.radar_target!]: "unknown" });
    for (const id of [...M10.move_energy, ...M10.still_energy]) states[id] = "0";
    states[M10.move_energy[1]] = "unavailable";
    const html = markup(M10, LD2410_PROFILE, states);
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
    expect(html).toContain("Nothing is over its threshold.");
  });
});

describe("presence pill", () => {
  const pill = (state?: string) =>
    flat(
      presencePill(
        model(M10, LD2410_PROFILE, live(M10, state === undefined ? {} : { [M10.radar_target!]: state }))
      )
    );

  it("says presence on or clear in words", () => {
    expect(pill("on")).toContain("Presence on");
    expect(pill("on")).toContain('class="presence on"');
    expect(pill("off")).toContain(">Clear<");
    expect(pill("unavailable")).toContain("Presence unknown");
  });

  it("is left out without a presence sensor", () => {
    expect(pill()).toBe("");
  });
});

describe("watched slots", () => {
  it("watches the chart's slots and the ones only the map reads", () => {
    for (const slot of GATE_ENERGY_CHART_SLOTS) expect(GATE_MAP_SLOTS).toContain(slot);
    for (const slot of [
      "gate_size",
      "radar_target",
      "moving_distance",
      "still_distance",
      "detection_distance",
      "zone_1_start",
      "end_zone_3",
      "zone_2_occupancy",
    ] as const) {
      expect(GATE_MAP_SLOTS).toContain(slot);
    }
    expect(new Set(GATE_MAP_SLOTS).size).toBe(GATE_MAP_SLOTS.length);
    expect(GATE_MAP_SLOTS).not.toContain("radar_timeout");
  });
});
