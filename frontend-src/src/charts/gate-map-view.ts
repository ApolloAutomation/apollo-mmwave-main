import { css, html, svg, nothing, type TemplateResult } from "lit";
import type { EntityMap, HomeAssistant } from "../types";
import { callService } from "../calibration/api";
import {
  LEGEND_MOVING,
  LEGEND_OFF,
  LEGEND_STILL,
  LEGEND_ZONE,
  MAP_HINT,
  PRESENCE_CLEAR_TEXT,
  PRESENCE_ON_TEXT,
  PRESENCE_UNKNOWN_TEXT,
  SELECT_HINT,
  SENSOR_LABEL,
  ENGINEERING_AFTER_BUTTON,
  ENGINEERING_BUTTON,
  ENGINEERING_OFF_LINE,
  UNAVAILABLE_LINE,
  arcPath,
  bandPath,
  bandShapes,
  gateName,
  gateNumberLabels,
  gateReadout,
  mapLayout,
  radiusFor,
  scaleLabels,
  targetArcs,
  zoneLabels,
  type FanLayout,
  type GateMapModel,
  type GateStripe,
  type PlacedLabel,
} from "./gate-map";

const MOVING_COLOR = "var(--purple-color, #926bc7)";
const STILL_COLOR = "var(--green-color, #4caf50)";
const TXT = "var(--primary-text-color, #212121)";
const TXT2 = "var(--secondary-text-color, #727272)";
const CARD_BG = "var(--card-background-color, #fff)";
const OFF_PATTERN_ID = "apollo-gate-map-off";
const OFF_FILL = `url(#${OFF_PATTERN_ID}) rgba(127, 127, 127, 0.25)`;
const SOLID_OPACITY = 0.95;

/** Styles for the map and the presence pill. */
export const gateMapStyles = css`
  .map-plot {
    max-width: 560px;
    margin: 0 auto;
  }
  .map-plot svg {
    display: block;
    width: 100%;
    font-family: inherit;
  }
  .map-plot .gate {
    cursor: pointer;
    outline: none;
  }
  .map-plot .gate .edge {
    fill: none;
    stroke: var(--divider-color, rgba(127, 127, 127, 0.5));
    stroke-width: 1;
  }
  .map-plot .gate:hover .edge,
  .map-plot .gate:focus-visible .edge {
    stroke: var(--secondary-text-color, #727272);
    stroke-width: 1.5;
  }
  .map-plot .selected,
  .map-plot .focus-ring {
    fill: none;
    stroke: var(--primary-color, #03a9f4);
    stroke-width: 3;
    stroke-linejoin: round;
    pointer-events: none;
  }
  .map-plot .focus-ring {
    stroke: var(--primary-text-color, #212121);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .map-plot .halo {
    paint-order: stroke;
    stroke: var(--card-background-color, #fff);
    stroke-width: 3.5px;
    stroke-linejoin: round;
  }
  .map-held,
  .map-readout {
    font-size: 0.9em;
    line-height: 1.35;
    min-height: 2.7em;
    margin-top: 6px;
  }
  .map-held {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .map-held button.overlay {
    font-size: 1em;
  }
  .map-readout {
    color: var(--secondary-text-color);
    margin-top: 2px;
  }
  .map-readout.picked {
    color: var(--primary-text-color);
  }
  .map-legend .swatch {
    display: inline-block;
    width: 0.9em;
    height: 0.9em;
    border-radius: 2px;
    vertical-align: -0.1em;
    margin-right: 4px;
    box-sizing: border-box;
  }
  .map-legend .swatch.off {
    border: 1px solid var(--secondary-text-color, #727272);
    background: repeating-linear-gradient(
      45deg,
      transparent 0 2px,
      var(--secondary-text-color, #727272) 2px 3px
    );
    opacity: 0.7;
  }
  .map-legend .swatch.zone {
    height: 0;
    width: 1.4em;
    border-radius: 0;
    border-top: 2px dashed var(--primary-text-color, #212121);
    vertical-align: 0.25em;
  }
  .map-hint {
    font-size: 0.8em;
    color: var(--secondary-text-color);
    margin-top: 4px;
  }
  .presence {
    font-size: 0.85em;
    font-weight: 500;
    line-height: 1;
    padding: 6px 10px;
    border-radius: 999px;
    white-space: nowrap;
    border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.5));
    color: var(--secondary-text-color);
  }
  .presence.on {
    border-color: transparent;
    background: var(--primary-color, #03a9f4);
    color: var(--text-primary-color, #fff);
  }
`;

/** What the presence sensor says, in words. */
export function presencePill(model: GateMapModel): TemplateResult | typeof nothing {
  if (!model.presence) return nothing;
  const text =
    model.presence === "on"
      ? PRESENCE_ON_TEXT
      : model.presence === "clear"
        ? PRESENCE_CLEAR_TEXT
        : PRESENCE_UNKNOWN_TEXT;
  return html`<span class="presence ${model.presence}">${text}</span>`;
}

function stripePath(
  layout: FanLayout,
  inner: number,
  outer: number,
  stripe: GateStripe,
  color: string
): TemplateResult {
  const d = bandPath(layout, inner, outer);
  if (stripe.off) return svg`<path class="stripe off" d=${d} style="fill:${OFF_FILL}"></path>`;
  const opacity = stripe.over ? SOLID_OPACITY : stripe.level;
  return svg`<path class="stripe${stripe.over ? " over" : ""}" d=${d}
    fill=${color} fill-opacity=${opacity}></path>`;
}

function label(l: PlacedLabel, size: number, fill: string, halo = false): TemplateResult {
  return svg`<text x=${l.x} y=${l.y} font-size=${size} text-anchor=${l.anchor}
    font-weight="${l.strong ? "700" : nothing}" class="${halo ? "halo" : nothing}"
    fill=${fill}>${l.text}</text>`;
}

export interface GateMapOptions {
  label?: string;
  selected?: number;
  /** The gate holding keyboard focus. */
  focused?: number;
  /** Drawn for a narrow card. */
  compact?: boolean;
  /** Read out once, on a new selection. */
  announce?: string;
}

/** The fan, the held on line, readout and legend. */
export function renderGateMap(
  hass: HomeAssistant,
  m: EntityMap,
  model: GateMapModel,
  options: GateMapOptions = {}
): TemplateResult | typeof nothing {
  if (!model.present) return nothing;
  const chip = options.label ?? "LD2410";
  const layout = mapLayout(model, options.compact);
  const shapes = bandShapes(model, layout);
  const selected =
    options.selected !== undefined && model.bands[options.selected] ? options.selected : undefined;

  const gates = shapes.map((s) => {
    const band = model.bands[s.index];
    const picked = s.index === selected;
    return svg`<g class="gate" data-gate=${s.index} tabindex="0" role="button"
      aria-pressed=${picked ? "true" : "false"}
      aria-label=${gateName(model, s.index)}>
      ${stripePath(layout, s.inner, s.split, band.moving, MOVING_COLOR)}
      ${stripePath(layout, s.split, s.outer, band.still, STILL_COLOR)}
      <path class="edge" d=${bandPath(layout, s.inner, s.outer)}
        pointer-events="all"></path>
    </g>`;
  });

  const picked = shapes.find((s) => s.index === selected);
  const selection = picked
    ? svg`<path d=${bandPath(layout, picked.inner, picked.outer)} fill="none"
          stroke=${CARD_BG} stroke-width="5.5" stroke-linejoin="round"
          pointer-events="none"></path>
        <path class="selected" d=${bandPath(layout, picked.inner, picked.outer)}></path>`
    : nothing;

  // Focus without a selection, as after Escape.
  const focused = shapes.find((s) => s.index === options.focused && s.index !== selected);
  const focusRing = focused
    ? svg`<path d=${bandPath(layout, focused.inner, focused.outer)} fill="none"
          stroke=${CARD_BG} stroke-width="5.5" stroke-linejoin="round"
          pointer-events="none"></path>
        <path class="focus-ring" d=${bandPath(layout, focused.inner, focused.outer)}></path>`
    : nothing;

  const zoneArcs = model.zoneEdges
    .filter((edge) => edge > 0 && edge <= model.maxRangeM)
    .map(
      (edge) => svg`<path class="zone-edge" d=${arcPath(layout, radiusFor(layout, edge, model.maxRangeM))}
        fill="none" stroke=${TXT} stroke-width="1.4" stroke-dasharray="5 4"
        opacity="0.75" pointer-events="none"></path>`
    );
  const zoneNames = zoneLabels(model, layout).map((l) => label(l, 12, l.strong ? TXT : TXT2));

  const arcs = targetArcs(model, layout, gateNumberLabels(model, layout));
  const numbers = gateNumberLabels(
    model,
    layout,
    arcs.map((t) => t.label)
  ).map(
    (l) => svg`<text x=${l.x} y=${l.y} font-size="11" text-anchor="middle" class="halo gate-number"
      aria-hidden="true" pointer-events="none" fill=${TXT}>${l.text}</text>`
  );
  const targets = arcs.map(
    (t) => svg`<g class="target" pointer-events="none">
      <path d=${arcPath(layout, t.r)} fill="none" stroke=${CARD_BG} stroke-width="6"
        stroke-linecap="round"></path>
      <path d=${arcPath(layout, t.r)} fill="none" stroke=${TXT} stroke-width="2.5"
        stroke-linecap="round"></path>
      ${label({ ...t.label, strong: true }, 12, TXT, true)}
    </g>`
  );

  const scale = scaleLabels(model, layout).map((l) => label(l, 12, TXT2));

  // An offline radar gets no button.
  const switchId = m.engineering_mode;
  const switchState = switchId ? hass.states[switchId]?.state : undefined;
  const canTurnOn =
    !model.engineeringMode &&
    !!switchId &&
    !!hass.callService &&
    switchState !== undefined &&
    switchState !== "unavailable";
  const turnOn = () =>
    callService(
      hass as Required<Pick<HomeAssistant, "callService">>,
      "switch",
      "turn_on",
      { entity_id: switchId },
      true
    ).catch(() => undefined);
  const held = model.engineeringMode
    ? html`<span>${model.heldBy ?? ""}</span>`
    : model.unavailable
      ? html`<span>${UNAVAILABLE_LINE}</span>`
      : canTurnOn
        ? html`<button type="button" class="overlay" tabindex="0" @click=${turnOn}>
              ${ENGINEERING_BUTTON}
            </button>
            <span>${ENGINEERING_AFTER_BUTTON}</span>`
        : html`<span>${ENGINEERING_OFF_LINE}</span>`;

  // Own template: happy-dom loses markers inside svg.
  const plot = html`
    <svg viewBox="0 0 ${layout.width} ${layout.height}" role="group"
      aria-label="${chip} gate map">
      <defs>
        <pattern id=${OFF_PATTERN_ID} width="6" height="6" patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)">
          <rect width="6" height="6" fill="rgba(127, 127, 127, 0.16)"></rect>
          <line x1="0" y1="0" x2="0" y2="6" stroke=${TXT2} stroke-width="1.4"
            opacity="0.45"></line>
        </pattern>
      </defs>
      ${gates} ${zoneArcs} ${selection} ${focusRing} ${targets} ${numbers} ${scale} ${zoneNames}
      <circle cx=${layout.cx} cy=${layout.cy} r="4" fill=${TXT}
        stroke=${CARD_BG} stroke-width="1.5" pointer-events="none"></circle>
      <text x=${layout.cx} y=${layout.cy + 17} font-size="12" text-anchor="middle"
        fill=${TXT2}>${SENSOR_LABEL}</text>
    </svg>
  `;

  const readout = selected === undefined ? undefined : gateReadout(model, selected);
  return html`
    <div class="map-plot">${plot}</div>
    <div class="map-held">${held}</div>
    <div class="map-readout ${readout ? "picked" : ""}">${readout ?? SELECT_HINT}</div>
    <div class="visually-hidden map-announce" role="status" aria-live="polite">
      ${options.announce ?? ""}
    </div>
    <div class="chart-legend map-legend">
      <span><span class="swatch" style="background:${MOVING_COLOR}"></span>${LEGEND_MOVING}</span>
      <span><span class="swatch" style="background:${STILL_COLOR}"></span>${LEGEND_STILL}</span>
      <span><span class="swatch off"></span>${LEGEND_OFF}</span>
      ${model.zoneEdges.length
        ? html`<span><span class="swatch zone"></span>${LEGEND_ZONE}</span>`
        : nothing}
    </div>
    <div class="map-hint">${MAP_HINT}</div>
  `;
}
