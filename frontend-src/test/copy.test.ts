/**
 * User-visible copy. Every tip, help card, empty dashboard and picker entry
 * the frontend writes itself is US English with no em dash (U+2014), and
 * names the R PRO-1 the way Apollo spells it. Device names, entity ids and
 * model strings ("R-PRO-1-W") are data, not copy, so the fixtures below use
 * names that cannot trip the checks.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import "../src/cards/distance-card";
import "../src/cards/gate-energy-card";
import "../src/cards/calibrate-card";
import "../src/cards/setup-card";
import "../src/strategy";
import * as setupChecks from "../src/cards/setup-checks";
import * as gateSetupChecks from "../src/cards/gate-setup-checks";
import * as sliderLock from "../src/cards/slider-lock";
import * as gateMap from "../src/charts/gate-map";
import {
  LD2410_PROFILE,
  LD2412_PROFILE,
  PROFILES,
  rangeLimitTip,
  type RadarProfile,
} from "../src/profiles";
import {
  buildDeviceCards,
  detectRadarDevices,
  LD2450_TIMEOUT_NOTE,
  SUPPORT_FILE_NOTE,
  WEAK_WIFI_NOTE,
  zoneConfigNote,
  type RadarDevice,
  type StrategyConfig,
} from "../src/strategy-core";
import { factoryResetRow, restartRadarRow } from "../src/panels/entity-rows";
import { ZoneMapCard } from "../src/zone-map/card";
import * as zoneMapCopy from "../src/zone-map/copy";
import { decodeMovement } from "../src/zone-map/history";
import type { MovementPayload } from "../src/zone-map/api";
import type { EntityMap, HomeAssistant } from "../src/types";

const EM_DASH = "\u2014";

/** Every string reachable from `value`, depth first. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/** The copy rules each string must keep, as readable failures. */
function copyProblems(texts: string[]): string[] {
  const problems: string[] = [];
  for (const t of texts) {
    if (t.includes(EM_DASH)) problems.push(`em dash: ${t}`);
    if (/R-PRO-1\b/.test(t)) problems.push(`R-PRO-1 spelling: ${t}`);
    if (/\bafterwards\b/i.test(t)) problems.push(`afterwards: ${t}`);
  }
  return problems;
}

const emptyHass: HomeAssistant = { states: {}, entities: {}, devices: {} };

describe("profile tips", () => {
  it.each(PROFILES.map((p) => [p.label, p] as const))(
    "keeps the %s labels and tips free of em dashes",
    (_label, profile) => {
      const texts = [
        profile.label,
        ...profile.maxBarLabels,
        ...(profile.maxBarTips ?? []),
        ...profile.rangeLabels,
        profile.gateSizeLabel,
        profile.rangeTip("about 0.75 m"),
        profile.rangeTip("about 2.5 ft"),
        profile.gateTip,
        rangeLimitTip(profile.label),
      ];
      expect(texts.every((t) => t.length > 0)).toBe(true);
      expect(copyProblems(texts)).toEqual([]);
    }
  );
});

describe("help card builders", () => {
  const ld2410: RadarDevice = {
    deviceId: "msr",
    base: "apollo_msr_2_abc123",
    name: "Den",
    profile: LD2410_PROFILE,
    ld2450: false,
    ld2460: false,
    online: true,
  };
  const ld2412: RadarDevice = {
    deviceId: "rpro",
    base: "apollo_r_pro_1_w_abc123",
    name: "Office",
    profile: LD2412_PROFILE,
    ld2450: true,
    ld2460: false,
    online: true,
  };
  const zoneOnly: RadarDevice = {
    deviceId: "mtr",
    base: "apollo_mtr_1_abc123",
    name: "Hall",
    ld2450: true,
    ld2460: false,
    online: true,
  };
  const nothingDetected: RadarDevice = {
    deviceId: "mystery",
    base: "garage_sensor",
    name: "Garage",
    ld2450: false,
    ld2460: false,
    online: false,
  };
  const DEVICES: [string, RadarDevice][] = [
    ["an LD2410", ld2410],
    ["an offline LD2410", { ...ld2410, online: false }],
    ["an LD2412 with an LD2450", ld2412],
    ["an offline LD2412 with an LD2450", { ...ld2412, online: false }],
    ["a zone-only LD2450", zoneOnly],
    ["an offline zone-only LD2450", { ...zoneOnly, online: false }],
    ["a selected device with nothing detectable", nothingDetected],
  ];

  /** No entities, except the LD2412's presence on a two-radar device, so its
   *  tab gets the two-radar help (with no LD2412 entity it gets the LD2450's). */
  function hassFor(dev: RadarDevice): HomeAssistant {
    if (!dev.profile || !dev.ld2450) return emptyHass;
    const id = dev.profile.entityMap(dev.base).radar_target!;
    const state = dev.online ? "off" : "unavailable";
    return {
      states: { [id]: { entity_id: id, state, attributes: {} } },
      entities: { [id]: { device_id: dev.deviceId } },
      devices: { [dev.deviceId]: { name: dev.name } },
    };
  }

  it.each(DEVICES)("writes %s tab without em dashes", (_kind, dev) => {
    const cards = buildDeviceCards(hassFor(dev), dev);
    const markdown = cards.filter((c) => c.type === "markdown");
    expect(markdown.length).toBeGreaterThan(0);
    expect(copyProblems(strings(cards))).toEqual([]);
  });

  it("writes the two-radar help when the LD2412 is there", () => {
    expect(buildDeviceCards(hassFor(ld2412), ld2412)[0].content).toMatch(
      /^\*\*Office\*\*, Apollo mmWave with two radars\./
    );
  });

  it("joins the device name to the zone-only and nothing-detected help with punctuation", () => {
    expect(buildDeviceCards(emptyHass, zoneOnly)[0].content).toMatch(
      /^\*\*Hall\*\*, Apollo mmWave \(LD2450 tracking radar\)\./
    );
    expect(buildDeviceCards(emptyHass, nothingDetected)[0].content).toMatch(
      /^\*\*Garage\*\*: no radar data available right now\./
    );
  });
});

describe("dashboard empty states and picker entries", () => {
  type Strategy = {
    generate(config: StrategyConfig, hass: HomeAssistant): Promise<Record<string, any>>;
  };

  function dashboardStrategy(): Strategy {
    const ctor = customElements.get("ll-strategy-dashboard-apollo-radar-tuning");
    expect(ctor).toBeDefined();
    return ctor as unknown as Strategy;
  }

  it("writes both empty dashboards without em dashes", async () => {
    const config = { type: "custom:apollo-radar-tuning" } as StrategyConfig;
    const none = await dashboardStrategy().generate(config, emptyHass);
    const stale = await dashboardStrategy().generate({ ...config, devices: ["gone"] }, emptyHass);
    expect(copyProblems([...strings(none), ...strings(stale)])).toEqual([]);
    expect(strings(none).join(" ")).toContain("R PRO-1 (LD2412 + LD2450)");
  });

  it("names and describes every picker entry without em dashes", () => {
    const strategies = ((window as any).customStrategies ?? []).filter(
      (s: { type?: string }) => s.type === "apollo-radar-tuning"
    );
    const cards = ((window as any).customCards ?? []).filter((c: { type?: string }) =>
      [
        "apollo-radar-distance-card",
        "apollo-radar-gate-energy-card",
        "apollo-radar-calibrate-card",
        "apollo-radar-setup-card",
      ].includes(c.type ?? "")
    );
    expect(strategies).toHaveLength(1);
    expect(cards).toHaveLength(4);
    const texts = [...strategies, ...cards].flatMap((e: { name: string; description: string }) => [
      e.name,
      e.description,
    ]);
    expect(copyProblems(texts)).toEqual([]);
    for (const e of [...strategies, ...cards]) expect(e.description).toContain("R PRO");
  });
});

describe("the integration's name", () => {
  it("names the integration one way", () => {
    // The hardware and help card phrases keep the short name.
    const oldName =
      /Apollo mmWave(?! Dashboard\b| sensors?\b| devices?\b| \(LD24[56]0 tracking radar\)| with two radars)/;
    const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) =>
      f.endsWith(".ts")
    );
    expect(files).toContain(join("zone-map", "card.ts"));
    const problems: string[] = [];
    for (const file of files) {
      readFileSync(join(src, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          const text = line.trim();
          if (/^(\/\/|\*|\/\*)/.test(text)) return;
          if (oldName.test(line)) problems.push(`${file}:${i + 1}: ${text}`);
        });
    }
    expect(problems).toEqual([]);
  });
});

describe("setup card copy", () => {
  const hass = (zoneType: string, multi: string): HomeAssistant => {
    const zone = "select.hall_zone_type";
    const sw = "switch.hall_multi_target_tracking";
    return {
      states: {
        [zone]: { entity_id: zone, state: zoneType, attributes: {} },
        [sw]: { entity_id: sw, state: multi, attributes: {} },
      },
      entities: { [zone]: { device_id: "mtr" }, [sw]: { device_id: "mtr" } },
      devices: { mtr: { name: "Hall" } },
    };
  };

  it("writes every line and button without em dashes", () => {
    const texts: string[] = Object.values(setupChecks as Record<string, unknown>).filter(
      (v): v is string => typeof v === "string"
    );
    expect(texts.length).toBeGreaterThan(5);
    for (const [zoneType, multi] of [
      ["Detection", "off"],
      ["Filter", "off"],
      ["Something new", "on"],
    ]) {
      const status = setupChecks.setupStatus(hass(zoneType, multi), "mtr");
      expect(status.kind).toBe("checked");
      if (status.kind !== "checked") continue;
      const fixes = status.problems.flatMap((p) => (p.fix ? [p.fix] : []));
      texts.push(...strings(status.problems), setupChecks.recommendedLine(fixes));
    }
    expect(copyProblems(texts)).toEqual([]);
  });
});

describe("gate setup card copy", () => {
  /** States for every id of a profile's map, with `overrides` on top. */
  type Overrides = (m: EntityMap) => Record<string, string>;
  const hass = (profile: RadarProfile, overrides: Overrides): HomeAssistant => {
    const m = profile.entityMap("hall");
    const states: HomeAssistant["states"] = {};
    for (const v of Object.values(m)) {
      for (const id of Array.isArray(v) ? v : [v]) {
        if (typeof id === "string") states[id] = { entity_id: id, state: "5", attributes: {} };
      }
    }
    if (m.gate_size) states[m.gate_size].state = "0.75m";
    for (const [id, state] of Object.entries(overrides(m))) {
      states[id] = { entity_id: id, state, attributes: { unit_of_measurement: "cm" } };
    }
    return { states, entities: {}, devices: {} };
  };

  it("writes every line and button without em dashes", () => {
    const texts: string[] = Object.values(gateSetupChecks as Record<string, unknown>).filter(
      (v): v is string => typeof v === "string"
    );
    expect(texts.length).toBeGreaterThan(3);
    const cases: [RadarProfile, Overrides][] = [
      [
        LD2410_PROFILE,
        (m) => ({
          [m.engineering_mode!]: "on",
          [m.radar_timeout!]: "unknown",
          [m.move_threshold[0]]: "unknown",
          [m.max_move_distance!]: "2",
          [m.max_still_distance!]: "unknown",
          [m.zone_1_start!]: "300",
          [m.end_zone_1!]: "100",
          [m.end_zone_2!]: "250",
          [m.end_zone_3!]: "200",
        }),
      ],
      [
        LD2410_PROFILE,
        (m) => ({
          [m.zone_1_start!]: "0",
          [m.end_zone_1!]: "50",
          [m.end_zone_2!]: "200",
          [m.end_zone_3!]: "300",
          [m.max_move_distance!]: "2",
          [m.max_still_distance!]: "2",
        }),
      ],
      [LD2412_PROFILE, (m) => ({ [m.max_move_distance!]: "4", [m.max_still_distance!]: "6" })],
      [LD2412_PROFILE, (m) => ({ [m.max_move_distance!]: "4", [m.max_still_distance!]: "4" })],
    ];
    for (const [profile, overrides] of cases) {
      const map = profile.entityMap("hall");
      const status = gateSetupChecks.gateSetupStatus(hass(profile, overrides), "hall", map, profile, "idle");
      expect(status.kind).toBe("checked");
      if (status.kind === "checked") {
        expect(status.problems.length).toBeGreaterThan(0);
        texts.push(...strings(status.problems));
      }
    }
    expect(copyProblems(texts)).toEqual([]);
  });
});

describe("gate map copy", () => {
  it("writes every label, line and readout without em dashes or exclamation marks", () => {
    const texts: string[] = Object.values(gateMap as Record<string, unknown>).filter(
      (v): v is string => typeof v === "string"
    );
    expect(texts.length).toBeGreaterThan(10);
    for (const profile of PROFILES) {
      const m = profile.entityMap("hall");
      const states: HomeAssistant["states"] = {};
      for (const v of Object.values(m)) {
        for (const id of Array.isArray(v) ? v : [v]) {
          if (typeof id === "string") states[id] = { entity_id: id, state: "on", attributes: {} };
        }
      }
      m.move_energy.forEach((id, n) => (states[id].state = String(n * 9)));
      m.still_energy.forEach((id, n) => (states[id].state = String(n * 7)));
      [...m.move_threshold, ...m.still_threshold].forEach((id) => (states[id].state = "30"));
      states[m.max_move_distance!].state = "6";
      states[m.max_still_distance!].state = "4";
      for (const engineering of ["on", "off"]) {
        states[m.engineering_mode!].state = engineering;
        const model = gateMap.gateMapModel({ states, entities: {}, devices: {} }, m, profile.key, "ft");
        texts.push(model.heldBy ?? "", ...model.targets.map((t) => t.label));
        model.bands.forEach((b) => texts.push(gateMap.gateReadout(model, b.index) ?? ""));
      }
    }
    expect(copyProblems(texts)).toEqual([]);
    expect(texts.filter((t) => t.includes("!"))).toEqual([]);
  });
});

describe("controls and zone map copy", () => {
  it("asks before a factory reset without em dashes", () => {
    const texts = ["LD2410", "LD2412", "LD2450"].flatMap((chip) =>
      strings(factoryResetRow("button.hall_factory_reset", chip))
    );
    expect(texts).toContain(
      "Reset the LD2450 radar to its factory settings? It restarts and forgets its own settings."
    );
    expect(copyProblems(texts)).toEqual([]);
  });

  it("asks before a radar restart without em dashes", () => {
    const texts = ["LD2410", "LD2412", "LD2450"].flatMap((chip) =>
      strings(restartRadarRow("button.hall_restart", chip))
    );
    expect(texts).toContain(
      "Restart the LD2412 radar? It stops detecting for a few seconds while it starts up."
    );
    expect(copyProblems(texts)).toEqual([]);
  });

  it("writes the notes and every product's Device card without em dashes", () => {
    const texts = [
      LD2450_TIMEOUT_NOTE,
      SUPPORT_FILE_NOTE,
      WEAK_WIFI_NOTE,
      zoneConfigNote("m", true),
      zoneConfigNote("ft", false),
    ];
    // One tab per product, each with its restart button, so every restart
    // name and question is checked.
    for (const [deviceId, model, ids] of [
      ["msr", "MSR-2", ["switch.den_radar_engineering_mode", "button.den_esp_reboot"]],
      [
        "rpro",
        "R-PRO-1-W",
        ["switch.den_ld2412_engineering_mode", "sensor.den_ld2450_target_1_x", "button.den_esp_reboot"],
      ],
      ["mtr", "MTR-1", ["sensor.den_target_1_x", "button.den_esp_reboot"]],
    ] as const) {
      const hass: HomeAssistant = {
        states: Object.fromEntries(
          ids.map((id) => [id, { entity_id: id, state: "unknown", attributes: {} }])
        ),
        entities: Object.fromEntries(ids.map((id) => [id, { device_id: deviceId }])),
        devices: { [deviceId]: { name: "Den", manufacturer: "ApolloAutomation", model } },
      };
      const [dev] = detectRadarDevices(hass);
      const cards = buildDeviceCards(hass, dev);
      expect(JSON.stringify(cards)).toContain("Restart the whole device?");
      texts.push(...strings(cards));
    }
    expect(copyProblems(texts)).toEqual([]);
  });

  it("titles the m / ft switch without em dashes, for administrators and others", () => {
    const card: any = new ZoneMapCard();
    card.setConfig({ device_id: "hall" });
    const titles = (isAdmin: boolean): string[] => {
      card._hass = { user: { is_admin: isAdmin }, states: {} };
      card._renderUnitSwitch();
      return ["btnUnitM", "btnUnitFt"].map((id) => card.shadowRoot.getElementById(id).title);
    };
    const texts = [...titles(true), ...titles(false)];
    expect(texts).toEqual([
      "Show this radar's map in meters for everyone",
      "Show this radar's map in feet for everyone",
      "Show the map in meters",
      "Show the map in feet",
    ]);
    expect(copyProblems(texts)).toEqual([]);
  });
});

describe("zone map card copy module", () => {
  /** Words the copy rules keep out of anything a user reads. */
  const FILLER = /\b(?:simply|just|easy|easily|powerful|seamlessly)\b/i;
  /** British spellings a zone map string could pick up. */
  const BRITISH =
    /\b(?:colou?rs?|behaviours?|favourite|centres?|metres?|litres?|grey(?:ed)?|organised?|recognised?|realised?|customised?|minimised?|maximised?|optimised?|cancelled|cancelling|labelled|labelling|travelled|travelling|modelled|licence|catalogue|dialogue|programme|whilst|amongst)\b/i;

  /** Each function copy.ts exports, with the arguments its output is
   *  checked with: every case it words differently. */
  const CALLS: Record<string, unknown[][]> = {
    walkHintNext: [[1], [2], [5]],
    lockOnToast: [[false], [true]],
    lockOffToast: [[false], [true]],
    lockTitle: [[false], [true]],
    unlockTitle: [[false], [true]],
    mountSavedToast: [["wall"], ["ceiling"], ["high"]],
    highCoverageLine: [["0.6 m", "5.9 m"], ["1.8 ft", "19.3 ft"]],
    ceilingBandLine: [["5.9 m", "1.2 m"], ["19.3 ft", "3.9 ft"]],
    ceilingBandRangeLabel: [["5.9 m", "1.2 m"]],
    testBandEdge: [["1.2 m"]],
    mountRangeNote: [["Mount height", "1.2 m", "4.0 m"]],
    footprintRangeLabel: [["0.6 m", "5.9 m"]],
    testFar: [["5.9 m"]],
    testOut: [["2.0 m", "1.1 m"]],
    testLostInside: [["2.0 m"]],
    testLostAtEdge: [["5.8 m"]],
    ceilingCoverageLine: [["3.5 m", false, "4.0 m"], ["13.1 ft", true, "13.1 ft"]],
    ceilingHighNote: [["3 m"], ["9.8 ft"]],
    ceilingRangeNote: [["2.0 m", "4.0 m"]],
    ceilingRangeLabel: [["4 m", "13 ft"]],
    testEdge: [["4.0 m"]],
    testBetween: [["1.2 m", "2.8 m"]],
    testLostEdge: [["3.9 m"]],
    testLost: [["2.0 m"]],
    historyError: [["Home Assistant is restarting"]],
    historyClearError: [["Home Assistant is restarting"]],
    replayBadge: [["10:24:05 AM"]],
    formatAgo: [[0], [120000], [3900000]],
    zoomReadout: [[Math.SQRT2], [2], [8]],
    fullWindowLabel: [["Office radar"], [""]],
    zonesFullNote: [[32]],
    deleteZoneConfirm: [["Doorway"]],
    drawHint: [
      ["rect", false, 32],
      ["rect", true, 32],
      ["ellipse", false, 32],
      ["ellipse", true, 32],
      ["polygon", false, 32],
      ["polygon", true, 32],
      ["rect", false, 32, { armed: true }],
      ["ellipse", true, 32, { armed: true }],
      ["polygon", true, 32, { armed: true }],
      ["rect", true, 32, { canExpand: true }],
      ["polygon", false, 32, { canExpand: true }],
    ],
    drawChipLabel: [["Couch", false], ["Couch", true]],
    drawingBanner: [["Couch"]],
    walkingBanner: [["Couch"], [""]],
    armFirstToast: [["Couch", false], ["Couch", true]],
    zoneDrawnToast: [["Couch"]],
    zoneRedrawnToast: [["Couch"]],
    shapeRestoredToast: [["Couch"]],
    undoneToast: [["Couch"]],
    undoSkippedToast: [[["Couch"]], [["Couch", "Desk"]], [["Couch", "Desk", "Bed"]]],
    restoreSkippedToast: [["Couch"]],
    couldNotUndo: [["Home Assistant is restarting"]],
    couldNotRestore: [["Home Assistant is restarting"]],
    restoreShapeHint: [["5 min ago"]],
    formatReplacedAgo: [[0], [300000], [7200000], [86400000 * 3]],
  };

  /** Every string copy.ts exports, the functions' output included. */
  function zoneMapTexts(): string[] {
    const exports = zoneMapCopy as Record<string, unknown>;
    return [
      ...strings(Object.values(zoneMapCopy)),
      ...Object.entries(CALLS).flatMap(([name, calls]) =>
        calls.map((args) => (exports[name] as (...a: unknown[]) => string)(...args))
      ),
    ];
  }

  it("checks every export, the functions through their output", () => {
    const functions = Object.entries(zoneMapCopy)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name);
    expect(functions.sort()).toEqual(Object.keys(CALLS).sort());
    // Everything else is a string or a list the string checks reach (the
    // hold seconds are numbers, labeled through formatHold).
    for (const [name, value] of Object.entries(zoneMapCopy)) {
      if (typeof value === "function") continue;
      expect(typeof value === "string" || Array.isArray(value), name).toBe(true);
    }
  });

  it("writes every zone map string in US English without em dashes or filler", () => {
    const texts = zoneMapTexts();
    expect(texts.length).toBeGreaterThan(70);
    expect(texts.every((t) => typeof t === "string" && t.length > 0)).toBe(true);
    expect(copyProblems(texts)).toEqual([]);
    expect(texts.filter((t) => FILLER.test(t))).toEqual([]);
    expect(texts.filter((t) => BRITISH.test(t))).toEqual([]);
  });

  it("words movement history's decode errors by the same rules", () => {
    // Not copy.ts constants: like a websocket error's own message, each is
    // the technical end of historyError's sentence, thrown by history.ts.
    const answer = {
      enabled: true,
      now: 1767229200000,
      since: 1767225600000,
      retention_s: 86400,
      n: 4,
      t0: 1767225590000,
      dt: "AAAAAPQBAAAAAgAAjDoAAA==",
      s: "AAAAAAEA//8=",
      x: "eACqAOD8AAA=",
      y: "YAlqCRwMAAA=",
    };
    expect(decodeMovement(answer).count).toBe(4);
    const broken: Record<string, unknown>[] = [
      { n: 3 },
      { n: 1 },
      { x: btoa("\u0001") },
      { s: "not base64!" },
      { t0: null },
      { n: 1.5 },
      { y: undefined },
    ];
    const texts = broken.map((fields) => {
      try {
        decodeMovement({ ...answer, ...fields } as MovementPayload);
      } catch (error) {
        return zoneMapCopy.historyError((error as Error).message);
      }
      return "decoded";
    });
    expect(texts).not.toContain("decoded");
    expect(copyProblems(texts)).toEqual([]);
    expect(texts.filter((t) => FILLER.test(t) || BRITISH.test(t))).toEqual([]);
  });

  it("words an LD2450 ceiling as a band with the radar in its middle", () => {
    const copy = zoneMapCopy as Record<string, unknown>;
    // The wall line and Flip room side are gone.
    for (const gone of [
      "FLIP_ROOM_SIDE_LABEL",
      "FLIP_ROOM_SIDE_ZONES",
      "CEILING_STRIP_NOTE",
      "ceilingStripLine",
      "TEST_LABEL_CEILING_LD2450",
      "TEST_CHECK_WALL_LINE",
      "TEST_WALL_LINE",
    ]) {
      expect(copy[gone], gone).toBeUndefined();
    }
    const texts = zoneMapTexts();
    expect(texts.filter((t) => /wall line|flip room side|room side|near a wall/i.test(t))).toEqual([]);
    expect(zoneMapCopy.TEST_LABEL).toBe("Test center and edge");
    expect(zoneMapCopy.COVERAGE_ZONE_LABEL).toBe("Add coverage zone");
    expect(zoneMapCopy.CEILING_SIDE_EXPLAIN).toBe(
      "Looking straight down, this radar cannot tell which side of it a person is on, so each person shows on both sides: a solid dot and a dashed twin. A zone turns on when either dot is in it."
    );
    expect(zoneMapCopy.ceilingBandLine("5.9 m", "1.2 m")).toBe(
      "Covers a band about 5.9 m long and 1.2 m to each side of the radar."
    );
    expect(zoneMapCopy.CEILING_BAND_NOTE).toBe(
      "A ceiling sensor of this kind only sees that band, not the whole room. For a whole room, mount it high on a wall and choose High."
    );
    expect(zoneMapCopy.ceilingBandRangeLabel("5.9 m", "1.2 m")).toBe("Coverage 5.9 m long, 1.2 m each side");
    expect(zoneMapCopy.testBandEdge("1.2 m")).toBe(
      "You are at the edge of the band, about 1.2 m to the side of the radar. Leaving from here counts as leaving."
    );
    expect(zoneMapCopy.WALK_HINT_START_MIRRORED).toBe(
      "Stand still in one corner of the zone for about 3 seconds, then press Corner here. Walk every corner on the same side of the radar. The radar cannot tell its two sides apart, so a zone walked on one side also turns on for someone the same distance out on the other side."
    );
  });

  it("builds the zone map's sentences from their parts", () => {
    expect(zoneMapCopy.walkHintNext(1)).toBe(
      "Corner 1 marked. Walk along the edge to the next corner, stand still for about 3 seconds, and press Corner here."
    );
    expect(zoneMapCopy.walkHintNext(3)).toBe(
      "Corner 3 marked. Keep going around the zone in order, and stand still for about 3 seconds at each corner. Two corners make a rectangle, three or more a polygon. Press Finish when done."
    );
    expect(zoneMapCopy.historyError("timeout")).toBe("Could not load movement history: timeout");
    expect(zoneMapCopy.historyError(zoneMapCopy.HISTORY_UNREADABLE)).toBe(
      "Could not load movement history: Home Assistant sent an answer this card cannot read."
    );
    expect(zoneMapCopy.historyClearError("timeout")).toBe(
      "Could not clear movement history: timeout"
    );
    expect(zoneMapCopy.replayBadge("22:05:09")).toBe("Replay 22:05:09");
    expect(zoneMapCopy.formatAgo(59999)).toBe("under a minute ago");
    expect(zoneMapCopy.formatAgo(-5000)).toBe("under a minute ago");
    expect(zoneMapCopy.formatAgo(60000)).toBe("1 min ago");
    expect(zoneMapCopy.formatAgo(3599999)).toBe("59 min ago");
    expect(zoneMapCopy.formatAgo(3900000)).toBe("1 h 5 min ago");
  });

  it("words drawing, arming and Undo", () => {
    expect(zoneMapCopy.drawHint("rect", false, 32)).toBe(
      "Press Draw shape, then drag on the map to draw this zone as a rectangle. Shapes, at the map's bottom left, offers an ellipse or a polygon. A tap on a zone on the map picks it."
    );
    expect(zoneMapCopy.drawHint("rect", true, 32)).toBe(
      "Press Redraw shape, then drag on the map to give this zone a new rectangle. Shapes, at the map's bottom left, offers an ellipse or a polygon. A tap on a zone on the map picks it."
    );
    expect(zoneMapCopy.drawHint("ellipse", true, 32)).toBe(
      "Press Redraw shape, then drag on the map to give this zone a new ellipse. Shapes, at the map's bottom left, offers a rectangle or a polygon. A tap on a zone on the map picks it."
    );
    expect(zoneMapCopy.drawHint("polygon", false, 32)).toBe(
      "Press Draw shape, then tap each corner of this zone on the map, up to 32, and double-tap the last one or press ✓."
    );
    expect(zoneMapCopy.drawHint("polygon", true, 32)).toBe(
      "Press Redraw shape, then tap each corner of the new shape on the map, up to 32, and double-tap the last one or press ✓."
    );
    expect(zoneMapCopy.drawHint("ellipse", false, 32, { armed: true, canExpand: true })).toBe(
      "Drag on the map to draw this zone as an ellipse. Cancel drawing or Esc stops without a change."
    );
    expect(zoneMapCopy.drawHint("polygon", true, 32, { armed: true })).toBe(
      "Tap each corner of this zone on the map, up to 32, then double-tap the last one or press ✓. Cancel drawing or Esc stops without a change."
    );
    expect(zoneMapCopy.drawHint("rect", false, 32, { canExpand: true })).toBe(
      "Press Draw shape, then drag on the map to draw this zone as a rectangle. Shapes, at the map's bottom left, offers an ellipse or a polygon. A tap on a zone on the map picks it. Expand, at the map's top right, fills the window with the map."
    );
    for (const mode of ["rect", "ellipse", "polygon"]) {
      for (const drawn of [false, true]) {
        for (const armed of [false, true]) {
          expect(zoneMapCopy.drawHint(mode, drawn, 32, { armed, canExpand: true })).not.toContain(
            "✎"
          );
        }
      }
    }
    expect(zoneMapCopy.SHAPES_MENU_LABEL).toBe("Shapes");
    expect(zoneMapCopy.SHAPES_MENU_TITLE).toBe("Shapes: rectangle, ellipse or polygon");
    expect(zoneMapCopy.drawChipLabel("Couch", false)).toBe("Draw Couch");
    expect(zoneMapCopy.drawChipLabel("Couch", true)).toBe("Redraw Couch");
    expect(zoneMapCopy.drawingBanner("Couch")).toBe("Drawing Couch");
    expect(zoneMapCopy.walkingBanner("Couch")).toBe("Marking Couch by walking");
    expect(zoneMapCopy.walkingBanner("")).toBe("Marking corners by walking");
    expect(zoneMapCopy.armFirstToast("Couch", false)).toBe("To draw Couch, press Draw shape first.");
    expect(zoneMapCopy.armFirstToast("Couch", true)).toBe("To redraw Couch, press Redraw shape first.");
    expect(zoneMapCopy.zoneDrawnToast("Couch")).toBe("Couch drawn");
    expect(zoneMapCopy.zoneRedrawnToast("Couch")).toBe("Couch redrawn");
    expect(zoneMapCopy.shapeRestoredToast("Couch")).toBe("Previous shape of Couch restored");
    expect(zoneMapCopy.undoneToast("Couch")).toBe("Undid the change to Couch");
    expect(zoneMapCopy.undoSkippedToast(["Couch"])).toBe(
      "Couch was changed in the meantime, so it was not undone."
    );
    expect(zoneMapCopy.undoSkippedToast(["Couch", "Desk"])).toBe(
      "Couch and Desk were changed in the meantime, so they were not undone."
    );
    expect(zoneMapCopy.undoSkippedToast(["Couch", "Desk", "Bed"])).toBe(
      "Couch, Desk, and Bed were changed in the meantime, so they were not undone."
    );
    expect(zoneMapCopy.restoreSkippedToast("Couch")).toBe(
      "Couch was changed in the meantime, so nothing was restored."
    );
    expect(zoneMapCopy.couldNotUndo("timeout")).toBe("Could not undo: timeout");
    expect(zoneMapCopy.couldNotRestore("timeout")).toBe("Could not restore: timeout");
    expect(zoneMapCopy.restoreShapeHint("5 min ago")).toBe("Replaced 5 min ago");
  });

  it("says how long ago a shape was replaced", () => {
    const f = zoneMapCopy.formatReplacedAgo;
    expect(f(-5000)).toBe("under a minute ago");
    expect(f(Number.NaN)).toBe("under a minute ago");
    expect(f(59999)).toBe("under a minute ago");
    expect(f(60000)).toBe("1 min ago");
    expect(f(3599999)).toBe("59 min ago");
    expect(f(3600000)).toBe("1 h ago");
    expect(f(48 * 3600000 - 1)).toBe("47 h ago");
    expect(f(48 * 3600000)).toBe("2 days ago");
    expect(f(10 * 86400000)).toBe("10 days ago");
  });
});

describe("slider lock copy", () => {
  it("writes the lock row, the toasts and the tip without em dashes", () => {
    const texts = strings(Object.values(sliderLock));
    expect(texts).toContain(sliderLock.REMINDER_TOAST);
    expect(texts).toContain(sliderLock.UNLOCKED_HINT);
    expect(copyProblems(texts)).toEqual([]);
    expect(LD2410_PROFILE.gateTip).toContain("The sliders start locked");
  });
});
