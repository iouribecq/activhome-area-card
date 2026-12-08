// Activhome Area Card - v0.1.10
//
// CHANGELOG v0.1.10:
// - CORRECTIF INSTALLATION: hacs.json était vide ; les versions récentes de HACS
//   refusent la mise à jour (« missing the hacs.json file »). Code de la carte inchangé.
//
// CHANGELOG v0.1.9:
// - FIX NAVIGATION: navigation delegated to Home Assistant via hass-action.
// - FIX NAVIGATION: removed direct browser history navigation to preserve subview history and native Back behavior.
// No build, no dependency.
//
// Type: custom:activhome-area-card
//
// Philosophy:
// - Native Home Assistant Area card look and navigation behavior.
// - No area icon to the left of the room name.
// - Explicit include only: lights, covers, temperature, humidity.
// - No automatic area entity discovery.
// - Light and cover icons are status indicators only, never interactive.

const AH_AREA_TAG = "activhome-area-card";
const AH_AREA_EDITOR_TAG = "activhome-area-card-editor";
const AH_STORE_ICON = "/local/community/activhome-icons/icons/store_0.svg?v=1";
const AH_DOT = " • ";

function ahArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value.filter(Boolean) : [value];
}

function ahEscapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function ahFireEvent(node, type, detail = {}) {
  node.dispatchEvent(
    new CustomEvent(type, {
      bubbles: true,
      composed: true,
      detail,
    })
  );
}

function ahNavigate(node, path) {
  if (!node || !path) return;
  ahFireEvent(node, "hass-action", {
    config: {
      tap_action: {
        action: "navigate",
        navigation_path: path,
      },
    },
    action: "tap",
  });
}

function ahDomain(entityId) {
  return String(entityId || "").split(".")[0] || "";
}

function ahMedian(values) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function ahValidNumericState(stateObj) {
  if (!stateObj) return false;
  if (stateObj.state === "unknown" || stateObj.state === "unavailable") {
    return false;
  }
  return Number.isFinite(Number(stateObj.state));
}

function ahFormatNumber(hass, value) {
  try {
    return new Intl.NumberFormat(hass?.locale?.language || undefined, {
      maximumFractionDigits: 1,
    }).format(value);
  } catch (_error) {
    return String(Math.round(value * 10) / 10);
  }
}

class ActivhomeAreaCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });

    this._config = null;
    this._hass = null;
    this._signature = "";

    this._onCardClick = this._onCardClick.bind(this);
    this._onCardKeyDown = this._onCardKeyDown.bind(this);
  }

  static getStubConfig(hass) {
    const firstArea = Object.values(hass?.areas || {})[0];

    return {
      area: firstArea?.area_id || "",
      navigation_path: "",
      include: {
        lights: [],
        covers: [],
        temperature: [],
        humidity: [],
      },
    };
  }

  static getConfigElement() {
    return document.createElement(AH_AREA_EDITOR_TAG);
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Activhome Area Card: configuration invalide.");
    }

    const includeConfig =
      config.include && typeof config.include === "object"
        ? config.include
        : {};

    const include = {
      lights: ahArray(includeConfig.lights),
      covers: ahArray(includeConfig.covers),
      temperature: ahArray(includeConfig.temperature),
      humidity: ahArray(includeConfig.humidity),
    };

    const wrongLights = include.lights.filter((id) => ahDomain(id) !== "light");
    const wrongCovers = include.covers.filter((id) => ahDomain(id) !== "cover");

    if (wrongLights.length) {
      throw new Error(
        `Activhome Area Card: include.lights accepte uniquement des entités light.* (${wrongLights.join(", ")}).`
      );
    }

    if (wrongCovers.length) {
      throw new Error(
        `Activhome Area Card: include.covers accepte uniquement des entités cover.* (${wrongCovers.join(", ")}).`
      );
    }

    this._config = {
      type: `custom:${AH_AREA_TAG}`,
      ...config,
      include,
    };

    this._signature = "";
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  getCardSize() {
    return 3;
  }

  getGridOptions() {
    return {
      columns: 6,
      rows: 3,
      min_columns: 6,
      min_rows: 3,
    };
  }

  _getArea() {
    if (!this._config?.area) return undefined;
    return this._hass?.areas?.[this._config.area];
  }

  _isLightActive() {
    return this._config.include.lights.some(
      (entityId) => this._hass?.states?.[entityId]?.state === "on"
    );
  }

  _isCoverActive() {
    return this._config.include.covers.some((entityId) => {
      const state = this._hass?.states?.[entityId]?.state;
      return state === "open" || state === "opening";
    });
  }

  _computeIncludedSensorDisplay(entityIds) {
    const validStates = entityIds
      .map((entityId) => this._hass?.states?.[entityId])
      .filter(ahValidNumericState);

    if (!validStates.length) return "";

    if (validStates.length === 1) {
      const stateObj = validStates[0];
      try {
        return this._hass.formatEntityState(stateObj);
      } catch (_error) {
        const unit = stateObj.attributes?.unit_of_measurement || "";
        return `${stateObj.state}${unit ? ` ${unit}` : ""}`;
      }
    }

    const firstUnit = validStates[0].attributes?.unit_of_measurement;
    const values = validStates
      .filter((stateObj) => stateObj.attributes?.unit_of_measurement === firstUnit)
      .map((stateObj) => Number(stateObj.state));

    const value = ahMedian(values);
    if (value === undefined) return "";

    const formatted = ahFormatNumber(this._hass, value);
    const unit = firstUnit || "";
    const noSpaceUnits = new Set(["%", "°", "°C", "°F"]);
    const separator = unit && !noSpaceUnits.has(unit) ? " " : "";

    return `${formatted}${separator}${unit}`;
  }

  _computeSecondary() {
    const temperature = this._computeIncludedSensorDisplay(
      this._config.include.temperature
    );
    const humidity = this._computeIncludedSensorDisplay(
      this._config.include.humidity
    );

    return [temperature, humidity].filter(Boolean).join(AH_DOT);
  }

  _navigationPath() {
    if (this._config.navigation_path) return this._config.navigation_path;

    const tapAction = this._config.tap_action;
    if (tapAction?.action === "navigate" && tapAction.navigation_path) {
      return tapAction.navigation_path;
    }

    return undefined;
  }

  _onCardClick(event) {
    if (event.defaultPrevented) return;
    const path = this._navigationPath();
    if (path) ahNavigate(this, path);
  }

  _onCardKeyDown(event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    this._onCardClick(event);
  }

  _buildSignature() {
    const area = this._getArea();
    const tracked = [
      ...this._config.include.lights,
      ...this._config.include.covers,
      ...this._config.include.temperature,
      ...this._config.include.humidity,
    ];

    const states = tracked
      .map((entityId) => {
        const stateObj = this._hass?.states?.[entityId];
        return `${entityId}:${stateObj?.state ?? ""}:${stateObj?.attributes?.unit_of_measurement ?? ""}`;
      })
      .join("|");

    return [
      this._config.area,
      this._config.name || "",
      this._config.navigation_path || "",
      area?.name || "",
      area?.picture || "",
      states,
    ].join("::");
  }

  _update() {
    if (!this.shadowRoot || !this._config || !this._hass) return;

    const signature = this._buildSignature();
    if (signature === this._signature && this.shadowRoot.childNodes.length) {
      return;
    }

    this._signature = signature;
    this._render();
  }

  _render() {
    const area = this._getArea();

    if (!area) {
      const message = this._config.area
        ? `Zone introuvable : ${ahEscapeHtml(this._config.area)}`
        : "Sélectionne une pièce dans l’éditeur visuel.";

      this.shadowRoot.innerHTML = `
        <ha-card>
          <div class="warning">${message}</div>
        </ha-card>
        <style>
          .warning {
            padding: 16px;
            color: var(--secondary-text-color);
          }
        </style>
      `;
      return;
    }

    const name = this._config.name || area.name || this._config.area;
    const secondary = this._computeSecondary();
    const lightActive = this._isLightActive();
    const coverActive = this._isCoverActive();
    const picture = area.picture || "";
    const interactive = Boolean(this._navigationPath());

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          height: 100%;
          min-height: 0;
        }

        ha-card {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          height: 100%;
          min-height: 0;
          box-sizing: border-box;
          overflow: hidden;
          cursor: ${interactive ? "pointer" : "default"};
          -webkit-tap-highlight-color: transparent;
        }

        ha-card:focus-visible {
          outline: 2px solid var(--primary-color);
          outline-offset: -2px;
        }

        .header {
          position: relative;
          z-index: 1;
          flex: 1 1 0;
          min-height: 0;
          overflow: hidden;
          border-radius: var(--ha-card-border-radius, var(--ha-border-radius-lg));
          border-end-end-radius: 0;
          border-end-start-radius: 0;
        }

        .picture {
          position: relative;
          width: 100%;
          height: 100%;
          overflow: hidden;
          background: var(--secondary-background-color);
        }

        .picture img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .pictureFallback {
          width: 100%;
          height: 100%;
          display: grid;
          place-items: center;
          background: color-mix(in srgb, var(--state-icon-color) 12%, transparent);
        }

        .infoRow {
          flex: none;
          min-height: 56px;
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: var(--ha-space-3, 12px);
          padding: var(--ha-space-2, 8px) var(--ha-space-4, 16px);
          box-sizing: border-box;
        }

        .info {
          min-width: 0;
          display: flex;
          flex-direction: column;
          justify-content: center;
        }

        .primary,
        .secondary {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .primary {
          color: var(--primary-text-color);
          font-size: var(--ha-font-size-m, 14px);
          font-weight: var(--ha-font-weight-medium, 500);
          line-height: var(--ha-line-height-condensed, 1.2);
        }

        .secondary {
          margin-top: 4px;
          color: var(--secondary-text-color);
          font-size: var(--ha-font-size-s, 12px);
          line-height: var(--ha-line-height-condensed, 1.2);
        }

        .indicators {
          display: flex;
          align-items: center;
          align-self: center;
          justify-content: flex-end;
          gap: var(--ha-space-3, 12px);
          min-width: 0;
          pointer-events: none;
          user-select: none;
        }

        .indicator {
          width: 22px;
          height: 22px;
          display: grid;
          place-items: center;
          line-height: 0;
          flex: 0 0 auto;
          pointer-events: none;
        }

        .indicator ha-icon {
          width: 22px;
          height: 22px;
          display: block;
          --mdc-icon-size: 22px;
          color: var(--state-icon-active-color, var(--amber-color, #ffc107));
          pointer-events: none;
        }

        .storeIcon {
          width: 22px;
          height: 22px;
          display: block;
          object-fit: contain;
          pointer-events: none;
          user-select: none;
          -webkit-user-drag: none;
          filter: invert(1) brightness(2);
        }
      </style>

      <ha-card
        ${interactive ? 'role="button" tabindex="0"' : ""}
        aria-label="${ahEscapeHtml(name)}"
      >
        <div class="header">
          <div class="picture">
            ${
              picture
                ? `<img src="${ahEscapeHtml(picture)}" alt="">`
                : `<div class="pictureFallback" aria-hidden="true"></div>`
            }
          </div>
        </div>

        <div class="infoRow">
          <div class="info">
            <div class="primary">${ahEscapeHtml(name)}</div>
            ${secondary ? `<div class="secondary">${ahEscapeHtml(secondary)}</div>` : ""}
          </div>

          <div class="indicators" aria-hidden="true">
            ${
              lightActive
                ? `<span class="indicator lightIndicator"><ha-icon icon="mdi:lightbulb"></ha-icon></span>`
                : ""
            }
            ${
              coverActive
                ? `<span class="indicator coverIndicator"><img class="storeIcon" src="${AH_STORE_ICON}" alt=""></span>`
                : ""
            }
          </div>
        </div>
      </ha-card>
    `;

    const card = this.shadowRoot.querySelector("ha-card");
    if (interactive && card) {
      card.addEventListener("click", this._onCardClick);
      card.addEventListener("keydown", this._onCardKeyDown);
    }
  }
}

if (!customElements.get(AH_AREA_TAG)) {
  customElements.define(AH_AREA_TAG, ActivhomeAreaCard);
}

class ActivhomeAreaCardEditor extends HTMLElement {
  constructor() {
    super();
    this._hass = null;
    this._config = {};
    this._form = null;
    this._onValueChanged = this._onValueChanged.bind(this);
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  setConfig(config) {
    const include = config?.include || {};

    this._config = {
      ...(config || {}),
      type: `custom:${AH_AREA_TAG}`,
      include: {
        lights: ahArray(include.lights),
        covers: ahArray(include.covers),
        temperature: ahArray(include.temperature),
        humidity: ahArray(include.humidity),
      },
    };

    this._render();
  }

  _onValueChanged(event) {
    event.stopPropagation();

    const value = event.detail?.value || {};
    const nextConfig = {
      ...this._config,
      type: `custom:${AH_AREA_TAG}`,
      area: value.area || "",
      navigation_path: value.navigation_path || "",
      include: {
        lights: ahArray(value.lights),
        covers: ahArray(value.covers),
        temperature: ahArray(value.temperature),
        humidity: ahArray(value.humidity),
      },
    };

    if (!nextConfig.navigation_path) {
      delete nextConfig.navigation_path;
    }

    this._config = nextConfig;

    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: nextConfig },
        bubbles: true,
        composed: true,
      })
    );
  }

  _render() {
    if (!this._hass) return;

    if (!this._form) {
      this.innerHTML = `
        <style>
          :host {
            display: block;
            width: 100%;
          }

          .editor {
            display: block;
            width: 100%;
            padding: 4px 0 12px;
            box-sizing: border-box;
          }

          .help {
            margin: 0 0 12px;
            color: var(--secondary-text-color);
            font-size: 12px;
            line-height: 1.4;
          }

          ha-form {
            display: block;
            width: 100%;
          }
        </style>

        <div class="editor">
          <div class="help">
            Seules les entités explicitement sélectionnées ci-dessous sont utilisées par la carte.
          </div>
          <ha-form></ha-form>
        </div>
      `;

      this._form = this.querySelector("ha-form");
      this._form.addEventListener("value-changed", this._onValueChanged);
    }

    this._form.hass = this._hass;
    this._form.schema = [
      {
        name: "area",
        required: true,
        selector: { area: {} },
      },
      {
        name: "navigation_path",
        selector: { navigation: {} },
      },
      {
        name: "lights",
        selector: {
          entity: {
            multiple: true,
            filter: { domain: "light" },
          },
        },
      },
      {
        name: "covers",
        selector: {
          entity: {
            multiple: true,
            filter: { domain: "cover" },
          },
        },
      },
      {
        name: "temperature",
        selector: {
          entity: {
            multiple: true,
            filter: { domain: "sensor", device_class: "temperature" },
          },
        },
      },
      {
        name: "humidity",
        selector: {
          entity: {
            multiple: true,
            filter: { domain: "sensor", device_class: "humidity" },
          },
        },
      },
    ];

    this._form.data = {
      area: this._config.area || "",
      navigation_path: this._config.navigation_path || "",
      lights: ahArray(this._config.include?.lights),
      covers: ahArray(this._config.include?.covers),
      temperature: ahArray(this._config.include?.temperature),
      humidity: ahArray(this._config.include?.humidity),
    };

    this._form.computeLabel = (schema) => {
      switch (schema.name) {
        case "area":
          return "Pièce";
        case "navigation_path":
          return "Chemin de navigation";
        case "lights":
          return "Lumières";
        case "covers":
          return "Stores";
        case "temperature":
          return "Température";
        case "humidity":
          return "Humidité";
        default:
          return schema.name;
      }
    };
  }
}

if (!customElements.get(AH_AREA_EDITOR_TAG)) {
  customElements.define(AH_AREA_EDITOR_TAG, ActivhomeAreaCardEditor);
}


window.customCards = window.customCards || [];
window.customCards.push({
  type: AH_AREA_TAG,
  name: "Activhome – Area Card",
  description:
    "Carte de pièce inspirée de la carte Area native, avec indicateurs Activhome sur include explicite.",
  preview: true,
});

console.info(
  "%c ACTIVHOME %c Area Card v0.1.9 ",
  "background:#ffc107;color:#111;font-weight:bold;padding:2px 5px;border-radius:3px 0 0 3px;",
  "background:#222;color:#fff;padding:2px 5px;border-radius:0 3px 3px 0;"
);
