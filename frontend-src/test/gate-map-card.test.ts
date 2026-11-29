// The Chart / Map switch, mounted in happy-dom.
// happy-dom drops nested svg parts, so stand-ins are picked.

import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { ApolloLd2410GateEnergyCard } from "../src/cards/gate-energy-card";
import { entityIds, resolveRadar, watchedIds } from "../src/cards/resolution";
import { GATE_ENERGY_CHART_SLOTS } from "../src/charts/gate-energy-chart";
import { GATE_MAP_SLOTS, SELECT_HINT } from "../src/charts/gate-map";
import { LD2410_PROFILE, LD2412_PROFILE, type RadarProfile } from "../src/profiles";
import type { HassEntity, HomeAssistant } from "../src/types";

const VIEW_KEY = "apollo-mmwave.gate-energy.view";
const MSR = "apollo_msr_2_abc123";
const RPRO = "apollo_r_pro_1_w_abc123";

/** One live device; gate 3 is above both thresholds. */
function deviceHass(profile: RadarProfile, base: string, deviceId = "dev"): HomeAssistant {
  const m = profile.entityMap(base);
  const states: Record<string, HassEntity> = {};
  const entities: HomeAssistant["entities"] = {};
  const set = (id: string | undefined, state: string, attributes: Record<string, unknown> = {}) => {
    if (!id) return;
    states[id] = { entity_id: id, state, attributes };
    entities[id] = { device_id: deviceId };
  };
  for (const id of entityIds(m)) set(id, "unknown");
  set(m.engineering_mode, "on");
  set(m.gate_size, "0.75m");
  set(m.radar_target, "on");
  set(m.moving_target, "on");
  set(m.still_target, "off");
  set(m.max_move_distance, profile.key === "ld2412" ? "13" : "8");
  set(m.max_still_distance, profile.key === "ld2412" ? "1" : "8");
  m.move_energy.forEach((id, n) => set(id, n === 3 ? "62" : "5"));
  m.still_energy.forEach((id, n) => set(id, n === 3 ? "55" : "5"));
  m.move_threshold.forEach((id) => set(id, "40"));
  m.still_threshold.forEach((id) => set(id, "40"));
  const cm = { unit_of_measurement: "cm" };
  set(m.moving_distance, "200", cm);
  set(m.zone_1_start, "0", cm);
  set(m.end_zone_1, "150", cm);
  set(m.end_zone_2, "375", cm);
  set(m.end_zone_3, "600", cm);
  set(m.zone_1_occupancy, "off");
  set(m.zone_2_occupancy, "on");
  set(m.zone_3_occupancy, "off");
  return {
    states,
    entities,
    devices: {
      [deviceId]: {
        name: "Living Room",
        manufacturer: "ApolloAutomation",
        model: profile.key === "ld2412" ? "R-PRO-1-W" : "MSR-2",
      },
    },
    config: { unit_system: { length: "km" } },
  };
}

type Card = ApolloLd2410GateEnergyCard;

async function mount(h: HomeAssistant, config: Record<string, unknown> = { device_id: "dev" }): Promise<Card> {
  const card = new ApolloLd2410GateEnergyCard();
  document.body.appendChild(card);
  card.setConfig({ type: "custom:apollo-radar-gate-energy-card", ...config });
  card.hass = h;
  await card.updateComplete;
  return card;
}

function buttons(card: Card): HTMLButtonElement[] {
  return [...card.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.view")];
}

function pressed(card: Card): string[] {
  return buttons(card)
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent!.trim());
}

async function show(card: Card, view: "Chart" | "Map"): Promise<void> {
  buttons(card)
    .find((b) => b.textContent!.trim() === view)!
    .click();
  await card.updateComplete;
}

function text(card: Card, selector: string): string {
  return card.shadowRoot!.querySelector(selector)!.textContent!.replace(/\s+/g, " ").trim();
}

/** A stand-in for a gate element. */
function standIn(card: Card, gate: number): Element {
  const el = document.createElement("span");
  el.setAttribute("data-gate", String(gate));
  card.shadowRoot!.querySelector(".map-plot")!.appendChild(el);
  return el;
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("Chart / Map switch", () => {
  it("opens on the chart, with two real buttons in a labelled group", async () => {
    const card = await mount(deviceHass(LD2410_PROFILE, MSR));
    const group = card.shadowRoot!.querySelector(".view-switch")!;
    expect(group.getAttribute("role")).toBe("group");
    expect(group.getAttribute("aria-label")).toBe("View");
    expect(buttons(card).map((b) => b.textContent!.trim())).toEqual(["Chart", "Map"]);
    for (const b of buttons(card)) {
      expect(b.tagName).toBe("BUTTON");
      expect(b.type).toBe("button");
    }
    expect(pressed(card)).toEqual(["Chart"]);
    expect(card.shadowRoot!.querySelector("svg")!.getAttribute("aria-label")).toBe("LD2410 gate energy");
    expect(card.shadowRoot!.querySelector(".map-plot")).toBeNull();
    expect(card.shadowRoot!.querySelector(".presence")).toBeNull();
  });

  it("switches to the map and back", async () => {
    const card = await mount(deviceHass(LD2410_PROFILE, MSR));
    await show(card, "Map");
    expect(pressed(card)).toEqual(["Map"]);
    expect(card.shadowRoot!.querySelector("svg")!.getAttribute("aria-label")).toBe("LD2410 gate map");
    expect(card.shadowRoot!.querySelector("svg")!.getAttribute("role")).toBe("group");
    expect(card.shadowRoot!.querySelector(".chart-plot")).toBeNull();
    await show(card, "Chart");
    expect(pressed(card)).toEqual(["Chart"]);
    expect(card.shadowRoot!.querySelector(".map-plot")).toBeNull();
    expect(card.shadowRoot!.querySelector(".chart-plot")).not.toBeNull();
  });

  it("keeps the card's title in both views", async () => {
    const card = await mount(deviceHass(LD2412_PROFILE, RPRO));
    const header = () =>
      (card.shadowRoot!.querySelector("ha-card") as unknown as { header?: string }).header;
    expect(header()).toBe("LD2412 Gate Energy");
    await show(card, "Map");
    expect(header()).toBe("LD2412 Gate Energy");
    expect(card.shadowRoot!.querySelector("svg")!.getAttribute("aria-label")).toBe("LD2412 gate map");
  });

  it("keeps the same buttons, and keyboard focus, across a switch", async () => {
    const card = await mount(deviceHass(LD2410_PROFILE, MSR));
    const [chart, map] = buttons(card);
    const haCard = card.shadowRoot!.querySelector("ha-card");
    map.focus();
    expect(card.shadowRoot!.activeElement).toBe(map);
    map.click();
    await card.updateComplete;
    expect(buttons(card)).toEqual([chart, map]);
    expect(map.isConnected).toBe(true);
    expect(card.shadowRoot!.querySelector("ha-card")).toBe(haCard);
    expect(card.shadowRoot!.activeElement).toBe(map);
    expect(map.getAttribute("aria-pressed")).toBe("true");
    chart.focus();
    chart.click();
    await card.updateComplete;
    expect(card.shadowRoot!.activeElement).toBe(chart);
    expect(buttons(card)).toEqual([chart, map]);
    expect(chart.getAttribute("aria-pressed")).toBe("true");
  });

  it("has no switch on the device-not-found card", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const card = await mount(h, { device_id: "gone" });
    expect(card.shadowRoot!.textContent).toContain("device not found");
    expect(buttons(card)).toEqual([]);
  });
});

describe("remembered view", () => {
  it("stores the choice under the device's own key", async () => {
    const card = await mount(deviceHass(LD2410_PROFILE, MSR));
    expect(window.localStorage.getItem(`${VIEW_KEY}.dev`)).toBeNull();
    await show(card, "Map");
    expect(window.localStorage.getItem(`${VIEW_KEY}.dev`)).toBe("map");
    await show(card, "Chart");
    expect(window.localStorage.getItem(`${VIEW_KEY}.dev`)).toBe("chart");
  });

  it("opens on the map for a device that chose it, and on the chart for another", async () => {
    window.localStorage.setItem(`${VIEW_KEY}.dev`, "map");
    const first = await mount(deviceHass(LD2410_PROFILE, MSR));
    expect(pressed(first)).toEqual(["Map"]);
    const other = await mount(deviceHass(LD2410_PROFILE, MSR, "other"), { device_id: "other" });
    expect(pressed(other)).toEqual(["Chart"]);
  });

  it("keys a base-name card by the device its entities belong to", async () => {
    const card = await mount(deviceHass(LD2410_PROFILE, MSR, "msr"), { device_base_name: MSR });
    await show(card, "Map");
    expect(window.localStorage.getItem(`${VIEW_KEY}.msr`)).toBe("map");
  });

  it("falls back to the base name when no entity is registered", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const card = await mount({ ...h, entities: {} }, { device_base_name: MSR });
    await show(card, "Map");
    expect(window.localStorage.getItem(`${VIEW_KEY}.${MSR}`)).toBe("map");
  });

  it("reads the new device's choice when the config changes", async () => {
    window.localStorage.setItem(`${VIEW_KEY}.b`, "map");
    const a = deviceHass(LD2410_PROFILE, MSR, "a");
    const b = deviceHass(LD2412_PROFILE, RPRO, "b");
    const h: HomeAssistant = {
      ...a,
      states: { ...a.states, ...b.states },
      entities: { ...a.entities, ...b.entities },
      devices: { ...a.devices, ...b.devices },
    };
    const card = await mount(h, { device_id: "a" });
    expect(pressed(card)).toEqual(["Chart"]);
    card.setConfig({ type: "custom:apollo-radar-gate-energy-card", device_id: "b" });
    await card.updateComplete;
    expect(pressed(card)).toEqual(["Map"]);
  });

  it("treats any other stored value as the chart", async () => {
    window.localStorage.setItem(`${VIEW_KEY}.dev`, "sideways");
    expect(pressed(await mount(deviceHass(LD2410_PROFILE, MSR)))).toEqual(["Chart"]);
  });

  it("works for the page load when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const card = await mount(deviceHass(LD2410_PROFILE, MSR));
    expect(pressed(card)).toEqual(["Chart"]);
    await show(card, "Map");
    expect(pressed(card)).toEqual(["Map"]);
    expect(card.shadowRoot!.querySelector(".map-plot")).not.toBeNull();
  });
});

describe("map view", () => {
  async function mapCard(h = deviceHass(LD2410_PROFILE, MSR)): Promise<Card> {
    window.localStorage.setItem(`${VIEW_KEY}.dev`, "map");
    return mount(h);
  }

  it("shows the presence pill, the held on line, the hint and the legend", async () => {
    const card = await mapCard();
    expect(text(card, ".presence")).toBe("Presence on");
    expect(text(card, ".map-held")).toBe("Held on by: moving at gate 3, still at gate 3.");
    expect(text(card, ".map-readout")).toBe(SELECT_HINT);
    expect(card.shadowRoot!.querySelector(".map-readout")!.hasAttribute("aria-live")).toBe(false);
    expect(text(card, ".map-legend")).toBe(
      "Moving over threshold Still over threshold Gate off Zone edge"
    );
    expect(text(card, ".map-hint")).toContain("The fan shows distance only, not direction.");
  });

  it("says clear when the radar reports nobody", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const id = LD2410_PROFILE.entityMap(MSR).radar_target!;
    h.states[id] = { ...h.states[id], state: "off" };
    const card = await mapCard(h);
    expect(text(card, ".presence")).toBe("Clear");
    expect(text(card, ".map-held")).toBe("Over threshold: moving at gate 3, still at gate 3.");
  });

  it("has no zone legend entry on an LD2412", async () => {
    const card = await mapCard(deviceHass(LD2412_PROFILE, RPRO));
    expect(text(card, ".map-legend")).toBe("Moving over threshold Still over threshold Gate off");
    expect(text(card, ".presence")).toBe("Presence on");
  });

  it("selects the gate that is clicked and reads it out", async () => {
    const card = await mapCard();
    standIn(card, 3).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await card.updateComplete;
    expect(text(card, ".map-readout")).toBe(
      "Gate 3 (1.5 to 2.25 m): moving 62 of 40 (over threshold), still 55 of 40 (over threshold)."
    );
    expect(card.shadowRoot!.querySelector(".map-readout")!.classList.contains("picked")).toBe(true);
  });

  it("selects the gate that takes keyboard focus", async () => {
    const card = await mapCard();
    standIn(card, 5).dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
    await card.updateComplete;
    expect(text(card, ".map-readout")).toBe("Gate 5 (3 to 3.75 m): moving 5 of 40, still 5 of 40.");
  });

  it("selects with Enter or Space and clears with Escape", async () => {
    const card = await mapCard();
    const key = (el: Element, k: string) => {
      const ev = new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev;
    };
    expect(key(standIn(card, 2), "Enter").defaultPrevented).toBe(true);
    await card.updateComplete;
    expect(text(card, ".map-readout")).toContain("Gate 2 (0.75 to 1.5 m)");
    expect(key(standIn(card, 4), " ").defaultPrevented).toBe(true);
    await card.updateComplete;
    expect(text(card, ".map-readout")).toContain("Gate 4 (2.25 to 3 m)");
    expect(key(standIn(card, 6), "a").defaultPrevented).toBe(false);
    await card.updateComplete;
    expect(text(card, ".map-readout")).toContain("Gate 4");
    key(card.shadowRoot!.querySelector(".map-plot")!, "Escape");
    await card.updateComplete;
    expect(text(card, ".map-readout")).toBe(SELECT_HINT);
  });

  it("speaks a newly selected gate once, not every radar update", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const card = await mapCard(h);
    const region = card.shadowRoot!.querySelector(".map-announce")!;
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(text(card, ".map-announce")).toBe("");
    standIn(card, 3).dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
    await card.updateComplete;
    const said = "moving 62 of 40 (over threshold), still 55 of 40 (over threshold).";
    expect(text(card, ".map-announce")).toBe(said);

    let spoken = 0;
    const observer = new MutationObserver((records) => (spoken += records.length));
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    const id = LD2410_PROFILE.entityMap(MSR).move_energy[3];
    for (const value of ["70", "81", "64"]) {
      card.hass = { ...h, states: { ...h.states, [id]: { ...h.states[id], state: value } } };
      await card.updateComplete;
    }
    // The readout follows; the spoken text does not.
    expect(text(card, ".map-readout")).toContain("moving 64 of 40");
    expect(text(card, ".map-announce")).toBe(said);
    // The same gate again says nothing new.
    standIn(card, 3).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await card.updateComplete;
    await Promise.resolve();
    expect(spoken).toBe(0);

    standIn(card, 5).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await card.updateComplete;
    expect(text(card, ".map-announce")).toBe("moving 5 of 40, still 5 of 40.");
    card.shadowRoot!.querySelector(".map-plot")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true })
    );
    await card.updateComplete;
    expect(text(card, ".map-announce")).toBe("");
    observer.disconnect();
  });

  it("tracks the focused gate, so Escape leaves a focus ring to draw", async () => {
    const card = await mapCard();
    const state = card as unknown as { _focused?: number; _selected?: number };
    const gate = standIn(card, 4);
    gate.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
    await card.updateComplete;
    expect([state._focused, state._selected]).toEqual([4, 4]);
    gate.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await card.updateComplete;
    expect([state._focused, state._selected]).toEqual([4, undefined]);
    gate.dispatchEvent(new FocusEvent("focusout", { bubbles: true, composed: true }));
    await card.updateComplete;
    expect(state._focused).toBeUndefined();
    // Focus on something else is no gate.
    gate.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
    card.shadowRoot!.querySelector(".map-legend")!.dispatchEvent(
      new FocusEvent("focusin", { bubbles: true, composed: true })
    );
    expect(state._focused).toBeUndefined();
  });

  it("draws the narrower map once the card is narrow", async () => {
    const observed: Element[] = [];
    let report: (width: number) => void = () => undefined;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: (entries: { contentRect: { width: number } }[]) => void) {
          report = (width) => cb([{ contentRect: { width } }]);
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve() {}
        disconnect = disconnect;
      }
    );
    const card = await mapCard();
    const viewBox = () => card.shadowRoot!.querySelector(".map-plot svg")!.getAttribute("viewBox")!;
    expect(observed).toEqual([card.shadowRoot!.querySelector(".wrap")]);
    expect(viewBox()).toMatch(/^0 0 380 /);
    report(320);
    await card.updateComplete;
    expect(viewBox()).toMatch(/^0 0 300 /);
    // A hidden card reports no width.
    report(0);
    await card.updateComplete;
    expect(viewBox()).toMatch(/^0 0 300 /);
    report(480);
    await card.updateComplete;
    expect(viewBox()).toMatch(/^0 0 380 /);
    card.remove();
    expect(disconnect).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("ignores a click that is not on a gate", async () => {
    const card = await mapCard();
    card.shadowRoot!.querySelector(".map-legend")!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true })
    );
    await card.updateComplete;
    expect(text(card, ".map-readout")).toBe(SELECT_HINT);
  });

  it("forgets the selection when the view changes", async () => {
    const card = await mapCard();
    standIn(card, 3).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await card.updateComplete;
    await show(card, "Chart");
    await show(card, "Map");
    expect(text(card, ".map-readout")).toBe(SELECT_HINT);
  });

  it("writes the readout in feet on a US customary system, or when the card says so", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const us = await mapCard({ ...h, config: { unit_system: { length: "mi" } } });
    standIn(us, 3).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await us.updateComplete;
    expect(text(us, ".map-readout")).toContain("Gate 3 (4.9 to 7.4 ft)");
    const set = await mount(h, { device_id: "dev", distance_unit: "ft" });
    standIn(set, 1).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await set.updateComplete;
    expect(text(set, ".map-readout")).toContain("Gate 1 (0 to 2.5 ft)");
  });

  it("turns on engineering mode from the button under the map", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const id = LD2410_PROFILE.entityMap(MSR).engineering_mode!;
    h.states[id] = { ...h.states[id], state: "off" };
    const callService = vi.fn().mockResolvedValue(undefined);
    h.callService = callService;
    const card = await mapCard(h);
    const button = card.shadowRoot!.querySelector<HTMLButtonElement>(".map-held button.overlay")!;
    expect(button.textContent!.trim()).toBe("Turn on Radar Engineering Mode");
    expect(text(card, ".map-held")).toBe(
      "Turn on Radar Engineering Mode to see gate energy values."
    );
    button.click();
    expect(callService).toHaveBeenCalledWith("switch", "turn_on", { entity_id: id }, undefined, true);
  });

  it("says the radar is unavailable with no button", async () => {
    const h = deviceHass(LD2410_PROFILE, MSR);
    const m = LD2410_PROFILE.entityMap(MSR);
    for (const id of entityIds(m)) h.states[id] = { ...h.states[id], state: "unavailable" };
    h.callService = vi.fn();
    const card = await mapCard(h);
    expect(text(card, ".map-held")).toBe("Radar unavailable. Waiting for the device to reconnect.");
    expect(card.shadowRoot!.querySelector(".map-held button")).toBeNull();
    expect(text(card, ".presence")).toBe("Presence unknown");
  });
});

describe("map render gate", () => {
  const config = { type: "custom:apollo-radar-gate-energy-card", device_id: "dev" };
  const base = deviceHass(LD2410_PROFILE, MSR);
  const map = resolveRadar(undefined, base, config).map;
  const chartIds = watchedIds(map, GATE_ENERGY_CHART_SLOTS);
  const mapIds = watchedIds(map, GATE_MAP_SLOTS);
  const mapOnly = mapIds.filter((id) => !chartIds.includes(id));
  const undrawn = entityIds(map).filter((id) => !mapIds.includes(id));

  function tick(h: HomeAssistant, id: string): HomeAssistant {
    const old = h.states[id];
    return { ...h, states: { ...h.states, [id]: { ...old, state: `${old.state}0` } } };
  }

  async function rendersFor(card: Card, next: HomeAssistant): Promise<boolean> {
    card.hass = base;
    await card.updateComplete;
    const spy = vi.spyOn(card as unknown as { render(): unknown }, "render");
    card.hass = next;
    await card.updateComplete;
    const called = spy.mock.calls.length > 0;
    spy.mockRestore();
    return called;
  }

  it("splits the device's entities into drawn and undrawn ones", () => {
    expect(mapOnly).toEqual(
      expect.arrayContaining([map.gate_size, map.radar_target, map.moving_distance, map.end_zone_2])
    );
    expect(undrawn).toEqual(expect.arrayContaining([map.radar_timeout, map.bluetooth]));
  });

  it("re-renders the map for every entity it draws and for no other", async () => {
    window.localStorage.setItem(`${VIEW_KEY}.dev`, "map");
    const card = await mount(base);
    for (const id of mapIds) expect(await rendersFor(card, tick(base, id)), id).toBe(true);
    for (const id of undrawn) expect(await rendersFor(card, tick(base, id)), id).toBe(false);
  });

  it("keeps the chart's own gate while the chart shows", async () => {
    const card = await mount(base);
    for (const id of mapOnly) expect(await rendersFor(card, tick(base, id)), id).toBe(false);
    for (const id of chartIds.slice(0, 4)) expect(await rendersFor(card, tick(base, id)), id).toBe(true);
  });

  it("re-renders the map when the unit system changes", async () => {
    window.localStorage.setItem(`${VIEW_KEY}.dev`, "map");
    const card = await mount(base);
    expect(await rendersFor(card, { ...base })).toBe(false);
    expect(await rendersFor(card, { ...base, config: { unit_system: { length: "mi" } } })).toBe(true);
  });
});
