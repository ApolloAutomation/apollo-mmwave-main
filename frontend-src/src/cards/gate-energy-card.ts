import {
  LitElement,
  html,
  css,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { property, state } from "lit/decorators.js";
import type { HomeAssistant, Ld2410CardConfig } from "../types";
import {
  resolveRadar,
  drawnStatesChanged,
  watchResolved,
  anyResolved,
  resolvedDeviceId,
  type ResolvedRadar,
  type WatchedIds,
} from "./resolution";
import { registerCustomCard, registerElement } from "../register";
import {
  GATE_ENERGY_CHART_SLOTS,
  chartLegendStyles,
  renderGateEnergyChart,
} from "../charts/gate-energy-chart";
import {
  GATE_MAP_SLOTS,
  VIEW_CHART_LABEL,
  VIEW_GROUP_LABEL,
  VIEW_MAP_LABEL,
  gateMapModel,
  gateValuesText,
  mapUnit,
  type GateMapModel,
} from "../charts/gate-map";
import { gateMapStyles, presencePill, renderGateMap } from "../charts/gate-map-view";

export type GateEnergyView = "chart" | "map";

/** Below this plot width the map draws compact. */
const COMPACT_BELOW_PX = 336;

const VIEW_STORAGE_PREFIX = "apollo-mmwave.gate-energy.view";

/** The localStorage key of a radar's view. */
export function viewStorageKey(deviceKey: string): string {
  return `${VIEW_STORAGE_PREFIX}.${deviceKey}`;
}

// Remembered per radar in this browser.
function readStoredView(deviceKey: string): GateEnergyView {
  try {
    return window.localStorage.getItem(viewStorageKey(deviceKey)) === "map" ? "map" : "chart";
  } catch {
    return "chart";
  }
}

function writeStoredView(deviceKey: string, view: GateEnergyView): void {
  try {
    window.localStorage.setItem(viewStorageKey(deviceKey), view);
  } catch {
    // The choice still applies for this page load.
  }
}

export class ApolloLd2410GateEnergyCard extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;
  @state() private _config?: Ld2410CardConfig;

  private _resolved?: ResolvedRadar;
  /** The ids of the entities the chart draws, for the resolution above. */
  private _watched?: WatchedIds;
  /** The same for the Map view, which reads more entities. */
  private _watchedMap?: WatchedIds;

  /** Undefined until the stored choice is read. */
  @state() private _view?: GateEnergyView;
  /** The gate selected on the map. */
  @state() private _selected?: number;
  /** The gate holding focus on the map. */
  @state() private _focused?: number;
  /** Read out when the selection changes. */
  @state() private _announce = "";
  /** A narrow card draws a compact map. */
  @state() private _compact = false;
  /** The device the stored view was read for. */
  private _viewKey?: string;
  /** The map model last drawn. */
  private _model?: GateMapModel;
  private _resize?: ResizeObserver;
  /** The element whose width is watched. */
  private _sized?: Element;

  public connectedCallback(): void {
    super.connectedCallback();
    if (typeof ResizeObserver !== "function") return;
    this._resize = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width ?? 0;
      // A hidden card reports no width.
      if (width > 0) this._compact = width < COMPACT_BELOW_PX;
    });
    this._watchWidth();
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this._resize?.disconnect();
    this._resize = undefined;
    this._sized = undefined;
  }

  protected updated(): void {
    this._watchWidth();
  }

  /** Follow the body's width, whichever element it is. */
  private _watchWidth(): void {
    if (!this._resize) return;
    const wrap = this.renderRoot?.querySelector(".wrap") ?? undefined;
    if (wrap === this._sized) return;
    if (this._sized) this._resize.unobserve(this._sized);
    this._sized = wrap;
    if (wrap) this._resize.observe(wrap);
  }

  public setConfig(config: Ld2410CardConfig): void {
    this._config = config;
  }

  public getCardSize(): number {
    return 6;
  }

  static getStubConfig(): Ld2410CardConfig {
    return { type: "custom:apollo-radar-gate-energy-card" };
  }

  /** Skip the hass ticks (most of them) that touch none of the entities the
   *  chart draws. */
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!changed.has("hass") || changed.has("_config")) return true;
    // Card state changed along with hass.
    if (changed.size > 1) return true;
    const oldHass = changed.get("hass") as HomeAssistant | undefined;
    if (!oldHass || !this.hass || !this._config) return true;
    // Registry changes can alter resolution — re-render.
    if (
      oldHass.entities !== this.hass.entities ||
      oldHass.devices !== this.hass.devices
    ) {
      return true;
    }
    // The Map writes its scale in the unit system's unit.
    if (this._view === "map" && oldHass.config !== this.hass.config) return true;
    const cached = this._resolved;
    this._resolved = resolveRadar(cached, this.hass, this._config);
    return drawnStatesChanged(
      oldHass,
      this.hass,
      cached,
      this._resolved,
      this._watchedIds(this._resolved)
    );
  }

  /** The ids the shown view draws. */
  private _watchedIds(resolved: ResolvedRadar): string[] {
    if (this._view !== "map") {
      this._watched = watchResolved(this._watched, resolved, GATE_ENERGY_CHART_SLOTS);
      return this._watched.ids;
    }
    this._watchedMap = watchResolved(this._watchedMap, resolved, GATE_MAP_SLOTS);
    return this._watchedMap.ids;
  }

  /** Read the stored view once per device. */
  protected willUpdate(): void {
    if (!this.hass || !this._config) return;
    this._resolved = resolveRadar(this._resolved, this.hass, this._config);
    const deviceKey =
      resolvedDeviceId(this.hass, this._config, this._resolved.map) ??
      this._config.device_base_name;
    if (this._view !== undefined && deviceKey === this._viewKey) return;
    this._viewKey = deviceKey;
    this._view = deviceKey ? readStoredView(deviceKey) : "chart";
    this._select(undefined);
  }

  private _setView(view: GateEnergyView): void {
    if (view === this._view) return;
    this._view = view;
    this._select(undefined);
    this._focused = undefined;
    if (this._viewKey) writeStoredView(this._viewKey, view);
  }

  /** The gate a click, focus or key press landed on. */
  private _gateOf(ev: Event): number | undefined {
    for (const node of ev.composedPath()) {
      const gate = (node as Element).getAttribute?.("data-gate");
      if (gate !== null && gate !== undefined) {
        const n = Number(gate);
        return Number.isInteger(n) ? n : undefined;
      }
    }
    return undefined;
  }

  /** Select a gate; announce only a new one. */
  private _select(gate: number | undefined): void {
    if (gate === this._selected) return;
    this._selected = gate;
    this._announce =
      gate === undefined || !this._model ? "" : (gateValuesText(this._model, gate) ?? "");
  }

  private _onGatePick = (ev: Event): void => {
    const gate = this._gateOf(ev);
    if (ev.type === "focusin") this._focused = gate;
    if (gate !== undefined) this._select(gate);
  };

  private _onGateBlur = (): void => {
    this._focused = undefined;
  };

  private _onGateKey = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape") {
      this._select(undefined);
      return;
    }
    if (ev.key !== "Enter" && ev.key !== " ") return;
    const gate = this._gateOf(ev);
    if (gate === undefined) return;
    ev.preventDefault();
    this._select(gate);
  };

  private _renderToolbar(view: GateEnergyView, pill: unknown): TemplateResult {
    const button = (value: GateEnergyView, text: string) => html`<button
      type="button"
      class="view"
      aria-pressed=${view === value ? "true" : "false"}
      @click=${() => this._setView(value)}
    >
      ${text}
    </button>`;
    return html`
      <div class="toolbar">
        <div class="view-switch" role="group" aria-label=${VIEW_GROUP_LABEL}>
          ${button("chart", VIEW_CHART_LABEL)}${button("map", VIEW_MAP_LABEL)}
        </div>
        <div class="pill">${pill}</div>
      </div>
    `;
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this.hass || !this._config) return nothing;
    this._resolved = resolveRadar(this._resolved, this.hass, this._config);
    const { map: m, profile, radarIds } = this._resolved;
    // A configured card whose device vanished must say so, not render blank.
    // So must one pointed at a device with no gate radar (only its ESP Reboot
    // button resolves), where the chart has nothing to draw.
    if (!anyResolved(this.hass, radarIds)) return this._renderNotFound();
    // The chip the card is for; an undetermined profile keeps the LD2410
    // wording the card has always used.
    const label = profile?.label ?? "LD2410";
    const view: GateEnergyView = this._view === "map" ? "map" : "chart";
    let pill: unknown = nothing;
    let body: TemplateResult | typeof nothing;
    if (view === "map") {
      const unit = mapUnit(this._config.distance_unit, this.hass);
      const model = gateMapModel(this.hass, m, profile?.key, unit);
      this._model = model;
      pill = presencePill(model);
      body = renderGateMap(this.hass, m, model, {
        label,
        selected: this._selected,
        focused: this._focused,
        compact: this._compact,
        announce: this._announce,
      });
    } else {
      this._model = undefined;
      body = renderGateEnergyChart(this.hass, m, label, profile?.key);
    }
    // TODO(REVIEW_REPORT.md X20): a found device with no gate entities renders blank here;
    // consider an ha-card note "No gate radar (LD2410/LD2412) entities found for this device".
    if (body === nothing) return nothing;
    // One template, so the switch keeps focus.
    return html`
      <ha-card .header=${this._config.title ?? `${label} Gate Energy`}>
        ${this._renderToolbar(view, pill)}
        <div
          class="wrap"
          @click=${this._onGatePick}
          @focusin=${this._onGatePick}
          @focusout=${this._onGateBlur}
          @keydown=${this._onGateKey}
        >
          ${body}
        </div>
      </ha-card>
    `;
  }

  private _renderNotFound(): TemplateResult {
    const label = this._resolved?.profile?.label ?? "LD2410";
    return html`
      <ha-card .header=${this._config?.title ?? `${label} Gate Energy`}>
        <div class="not-found">
          Apollo mmWave Dashboard: device not found. Check the card's device
          configuration.
        </div>
      </ha-card>
    `;
  }

  static styles = [
    chartLegendStyles,
    gateMapStyles,
    css`
      .wrap {
        padding: 4px 12px 12px;
      }
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 0 12px 8px;
        min-height: 32px;
      }
      .view-switch {
        display: inline-flex;
        border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.5));
        border-radius: 8px;
        overflow: hidden;
      }
      button.view {
        font: inherit;
        font-size: 0.85em;
        font-weight: 500;
        cursor: pointer;
        border: none;
        margin: 0;
        padding: 6px 14px;
        background: transparent;
        color: var(--primary-text-color);
      }
      button.view[aria-pressed="true"] {
        background: var(--primary-color);
        color: var(--text-primary-color, #fff);
      }
      button.view:focus-visible {
        outline: 2px solid var(--primary-text-color);
        outline-offset: -2px;
      }
      .not-found {
        padding: 12px 16px 16px;
        color: var(--error-color, #db4437);
        font-size: 0.9em;
      }
      /* The chart's engineering-mode button; its position is inline so the
         chart template is self-contained. */
      button.overlay {
        font: inherit;
        font-size: 0.9em;
        font-weight: 500;
        cursor: pointer;
        border: none;
        border-radius: 4px;
        padding: 8px 14px;
        background: var(--primary-color);
        color: var(--text-primary-color, #fff);
        white-space: nowrap;
      }
    `,
  ];
}

registerElement("apollo-radar-gate-energy-card", ApolloLd2410GateEnergyCard);
registerCustomCard(
  "apollo-radar-gate-energy-card",
  "Apollo Radar Gate Energy Chart",
  "Per-gate move/still energy chart for Apollo MSR (LD2410) & R PRO (LD2412)."
);
