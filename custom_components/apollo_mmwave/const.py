"""Constants for the Apollo mmWave integration."""

# Core domain
DOMAIN = "apollo_mmwave"

# Services
SERVICE_UPDATE_ZONE = "update_zone"
SERVICE_CALIBRATE_GATES = "calibrate_gates"
SERVICE_CANCEL_CALIBRATION = "cancel_calibration"
SERVICE_RESTORE_GATE_THRESHOLDS = "restore_gate_thresholds"

# Event names (public bus event, part of the integration's API surface)
EVENT_ZONE_UPDATED = f"{DOMAIN}_zone_updated"
EVENT_CALIBRATION_STARTED = f"{DOMAIN}_calibration_started"
EVENT_CALIBRATION_FINISHED = f"{DOMAIN}_calibration_finished"

# Internal dispatcher signal fired with the device id on any zone change.
SIGNAL_ZONES_UPDATED = f"{DOMAIN}_zones_updated"
# Internal dispatcher signal fired with the device id when only the zones
# payload changed, such as a renamed presence entity id. Only the websocket
# zone subscribers listen: the platforms and the movement recorder have
# nothing to redo, so they stay on SIGNAL_ZONES_UPDATED.
SIGNAL_ZONES_PAYLOAD = f"{DOMAIN}_zones_payload"
# Internal dispatcher signal fired with the device id on every calibration
# job status change and once per sampling tick.
SIGNAL_CALIBRATION_UPDATED = f"{DOMAIN}_calibration_updated"

# hass.data keys
DATA_STORE = "store"
DATA_ASSETS_REGISTERED = "assets_registered"
# The versioned bundle urls this run serves, and the flag entry removal sets
# after deleting their resource rows, so an entry added again in the same run
# puts the rows back.
DATA_RESOURCE_URLS = "resource_urls"
DATA_RESOURCES_REMOVED = "resources_removed"
DATA_PAIR_CACHE = "ld2450_pair_cache"
DATA_CALIBRATION_STORE = "calibration_store"
DATA_CALIBRATION_JOBS = "calibration_jobs"
# The live MovementHistory: the recorder of every radar with movement history
# on, and the store of their positions.
DATA_MOVEMENT = "movement"

# Store keys (v2). Zones are keyed by Home Assistant device id, which survives
# renames. `label` is display only and never used to build an identifier.
STORE_ZONES = "zones"
STORE_ENTITIES = "entities"
STORE_DEVICES = "devices"
STORE_ORPHANS = "orphans"
STORE_LABEL = "label"
# Every other v1 or legacy location name that merged onto the same device. A
# rename left the old name behind as a second location; pre-2.0 unique ids were
# built from either name and a deprecated `location` call can use either, so
# both have to keep resolving. Like `label`, never used to build an identifier.
STORE_ALIASES = "aliases"
# Unit for target readings whose sensor carries no length unit of its own, a
# DIY template sensor for example. A reading whose unit_of_measurement is a
# Home Assistant length unit is converted by that instead (see
# SENSOR_UNIT_FACTORS), so for an Apollo radar, whose target sensors always
# carry one, this decides nothing. The card and the presence sensor apply the
# same rule before testing readings against millimeter zone geometry, or the
# two would disagree about who is inside a zone. Absent means millimeters.
STORE_INPUT_UNITS = "input_units"
# TODO(REVIEW_REPORT.md X04): card lacks yd; decide unit owner.  # noqa: FIX002, TD003
# The zone card maps yd to mm and rewrites input_units from its YAML on every
# save. Keep yd here; removing it is the less safe direction.
INPUT_UNIT_FACTORS = {
    "mm": 1.0,
    "cm": 10.0,
    "m": 1000.0,
    "in": 25.4,
    "ft": 304.8,
    "yd": 914.4,
}
# The unit the zone card shows one radar's map in, saved per radar so every
# viewer sees the same one. Display only: zone geometry stays millimeters and
# presence detection never reads it. Absent means the card follows Home
# Assistant's unit system, feet for US customary and meters otherwise.
STORE_DISPLAY_UNITS = "display_units"
DISPLAY_UNITS = ("m", "ft")
# What update_zone takes to forget the saved unit, so the card follows Home
# Assistant's unit system again. Never stored.
DISPLAY_UNITS_AUTO = "auto"
# Millimeters per Home Assistant length unit, keyed by the UnitOfLength
# symbols exactly as Home Assistant writes them. ESPHome reports LD2450
# targets in mm, but Home Assistant set to US customary units shows a new
# distance sensor reported in mm (or cm) in inches, and anyone can pick
# another unit in an entity's settings, so a target's state is in whatever
# its unit_of_measurement says.
# Not INPUT_UNIT_FACTORS, which is what the service accepts. Not Home
# Assistant's DistanceConverter either: it converts through meters, which
# ends one bit away from a single multiplication for about a quarter of
# readings, and the zone card has to compute exactly the same number or a
# target on a zone's edge is drawn inside while presence reads off. The
# card's SENSOR_LENGTH_UNITS is this table. tests/test_contracts.py keeps
# the two equal, and tests/test_binary_sensor.py checks this one against
# DistanceConverter.
SENSOR_UNIT_FACTORS = {
    "mm": 1.0,
    "cm": 10.0,
    "m": 1000.0,
    "km": 1_000_000.0,
    "in": 25.4,
    "ft": 304.8,
    "yd": 914.4,
    "mi": 1_609_344.0,
    "nmi": 1_852_000.0,
}
# Target X and Y units (target_units.py). An LD2450 target sensor registered
# at most this many seconds ago is new and shows mm from the start; a deleted
# entity that comes back keeps its old created_at, so it never counts as new.
TARGET_UNITS_FRESH_S = 60.0
# How long after a new target sensor is registered its unit is decided: never
# inside the registry's create event, which fires before the entity is added
# and listens for registry updates, so it would keep showing the old unit.
TARGET_UNITS_DELAY_S = 2.0
# The one notification the pass over existing sensors raises when it switched
# any, so a later pass replaces it rather than adding a second.
TARGET_UNITS_NOTIFICATION_ID = f"{DOMAIN}_target_units"
# Each target sensor's decision, kept in its own registry options under DOMAIN
# so it outlives the store, a downgrade, a rename and a delete-and-restore:
# TARGET_UNITS_MM when Apollo mmWave switched it to mm, TARGET_UNITS_KEPT when
# it was left as it was. A sensor that has one is never looked at again.
OPTION_TARGET_UNITS = "target_units"
TARGET_UNITS_MM = "mm"
TARGET_UNITS_KEPT = "kept"
# Zone settings, kept in the zone's own dict beside shape, data and name. A
# default is never stored: absent means a detect zone with no hold, and
# update_zone pops the key instead of writing "detect" or 0. Zone dicts load
# verbatim, so read them through store.zone_type_of and store.zone_hold_s.
STORE_ZONE_TYPE = "zone_type"
# An ignore zone is a mask in Home Assistant: a target inside it is dropped
# before the radar's detect zones are checked. It is not the LD2450 Zone Type
# setting of the R PRO-1 or MTR-1, and nothing is written to the radar.
ZONE_TYPE_DETECT = "detect"
ZONE_TYPE_IGNORE = "ignore"
ZONE_TYPES = (ZONE_TYPE_DETECT, ZONE_TYPE_IGNORE)
# Seconds a detect zone stays on after someone inside it is lost without
# being seen to leave; the service takes 0 to HOLD_S_MAX.
STORE_HOLD_S = "hold_s"
HOLD_S_MAX = 3600
# Radar flags, device-wide like display_units and stored only as True, so
# absent means off. mirror_x draws the radar's map mirrored left to right for
# every viewer and is display only: zone geometry and presence never read it.
# movement_history keeps up to 24 hours of target positions that an
# administrator can replay.
STORE_MIRROR_X = "mirror_x"
STORE_MOVEMENT_HISTORY = "movement_history"
# Device-wide; stored only as "high" or "ceiling".
STORE_MOUNT = "mount"
MOUNT_WALL = "wall"
MOUNT_HIGH = "high"
MOUNT_CEILING = "ceiling"
MOUNTS = (MOUNT_WALL, MOUNT_HIGH, MOUNT_CEILING)
# Mount settings; twins in frontend-src/src/mounts.ts.
STORE_CEILING_HEIGHT_MM = "ceiling_height_mm"
CEILING_HEIGHT_DEFAULT_MM = 2700
CEILING_HEIGHT_MIN_MM = 2000
CEILING_HEIGHT_MAX_MM = 4000
STORE_MOUNT_HEIGHT_MM = "mount_height_mm"
MOUNT_HEIGHT_DEFAULT_MM = 2200
MOUNT_HEIGHT_MIN_MM = 1200
MOUNT_HEIGHT_MAX_MM = 4000
STORE_TILT_DEG = "tilt_deg"
TILT_DEFAULT_DEG = 30
TILT_MIN_DEG = 0
TILT_MAX_DEG = 60
STORE_TARGET_HEIGHT_MM = "target_height_mm"
TARGET_HEIGHT_DEFAULT_MM = 1000
TARGET_HEIGHT_MIN_MM = 0
TARGET_HEIGHT_MAX_MM = 2000
# Stored only as True. Unused since 2.7.0.
STORE_FLIP_ROOM_SIDE = "flip_room_side"
# Least drop from radar to person.
MIN_DROP_MM = 500
# LD2450 beam, from the HLK-LD2450 manual.
LD2450_RANGE_MM = 6000
LD2450_AZIMUTH_HALF_DEG = 60
LD2450_ELEVATION_HALF_DEG = 35
CEILING_TILT_DEG = 90
FOOTPRINT_STEPS = 24
# Fits POLYGON_MAX_POINTS: 2 * (15 + 1) points.
COVERAGE_ZONE_STEPS = 15
# A High coverage zone reaches this far past its wall.
COVERAGE_ZONE_WALL_MARGIN_MM = 50

# Attribute / data keys. Persisted coordinates are rounded to whole mm
ATTR_SHAPE = "shape"
ATTR_DATA = "data"
ATTR_POINTS = "points"
ATTR_X_MIN = "x_min"
ATTR_X_MAX = "x_max"
ATTR_Y_MIN = "y_min"
ATTR_Y_MAX = "y_max"
ATTR_CX = "cx"
ATTR_CY = "cy"
ATTR_RX = "rx"
ATTR_RY = "ry"
ATTR_ROTATION_DEG = "rotation_deg"
ATTR_NAME = "name"
# Zone presence attributes. `held` is on zones with a hold time only, and
# `zone_type` (the store key's string) marks an ignore zone on its presence
# and geometry sensors.
ATTR_HELD = "held"
ATTR_ZONE_TYPE = "zone_type"
# Zones payload, per zone: the presence entity's current id, so the card can
# light a zone from its state whatever the entity was renamed to.
KEY_PRESENCE_ENTITY_ID = "presence_entity_id"
# Per zone: the shape its last shape change replaced.
STORE_PREVIOUS_SHAPE = "previous_shape"
# When it was replaced: UTC ISO 8601, whole seconds.
PREVIOUS_REPLACED_AT = "replaced_at"
# Zones payload: replaced when, and whether it had geometry.
KEY_PREVIOUS_SHAPE_AT = "previous_shape_at"
KEY_PREVIOUS_SHAPE_DRAWN = "previous_shape_drawn"

# Shapes
SHAPE_RECT = "rect"
SHAPE_ELLIPSE = "ellipse"
SHAPE_POLYGON = "polygon"
SHAPE_NONE = "none"
SUPPORTED_SHAPES = (SHAPE_NONE, SHAPE_RECT, SHAPE_ELLIPSE, SHAPE_POLYGON)

# Limits / defaults
POLYGON_MAX_POINTS = 32
POLYGON_MIN_POINTS = 3
# JavaScript's Number.MAX_SAFE_INTEGER: the largest zone coordinate or id.
MAX_SAFE_INT = 2**53 - 1
# Most zones one zones/restore_shape request takes.
RESTORE_SHAPE_MAX_ZONES = 64

# The zone-drawing card this integration bundles (forked from zone-mapper-card).
# The name is ours alone: the standalone card keeps `zone-mapper-card`, and a
# browser that loads both bundles can no longer hand one card the other's
# backend. Nothing aliases the old name.
CARD_TYPE = "custom:apollo-radar-zone-map-card"

# Config flow and the options flow's "add" step: create the Apollo mmWave
# dashboard once, when the administrator submits the form, and whether only
# administrators can see it. Neither choice is stored on the entry.
CONF_CREATE_DASHBOARD = "create_dashboard"
DEFAULT_CREATE_DASHBOARD = True
CONF_DASHBOARD_ADMIN_ONLY = "dashboard_admin_only"
DEFAULT_DASHBOARD_ADMIN_ONLY = True

# Entry options: the dashboard this integration created, by its dashboards
# collection id and url path, or None for both when it owns none. Only that row
# is ever written to or deleted, and only while its config is still our
# strategy. Setup never writes a dashboard.
CONF_DASHBOARD_ID = "dashboard_id"
CONF_DASHBOARD_URL_PATH = "dashboard_url_path"

# Entries from 2.2.5 and earlier: whether setup kept the dashboard in place.
# async_migrate_entry reads it once to record ownership, then drops it.
CONF_AUTO_CREATE_VIEW = "auto_create_view"
# The config entry minor version that records dashboard ownership. Entries on
# minor version 1 come from 2.2.5 or earlier.
ENTRY_MINOR_VERSION = 2
# New entries only; existing entries keep their title.
ENTRY_TITLE = "Apollo mmWave Dashboard"

# Options flow: explicit device selection for the dashboard. Empty means
# automatic detection (live Apollo mmWave devices); a non-empty list means
# exactly these devices, shown even while offline/unplugged.
CONF_DASHBOARD_DEVICES = "dashboard_devices"

# Strategy-backed dashboard this integration can create in the sidebar. The
# dashboard config is just `{"strategy": {"type": DASHBOARD_STRATEGY_TYPE}}`;
# the frontend strategy detects every Apollo mmWave device and builds one tab each.
DASHBOARD_URL_PATH = "apollo-mmwave"
# New dashboards only; nothing renames an existing one.
DASHBOARD_TITLE = "Apollo mmWave Dashboard"
DASHBOARD_ICON = "mdi:radar"
DASHBOARD_STRATEGY_TYPE = "custom:apollo-radar-tuning"
# Every card and row type the bundles define starts with this. A stored config
# made of views that names one is a saved copy of our dashboard: "take control"
# wrote out what the strategy generated then.
CARD_TYPE_PREFIX = "custom:apollo-"

# The repair raised while the dashboard the entry recorded is such a saved copy,
# and its translation key. Its fix keeps the copy as a dashboard of its own,
# out of the sidebar, on the first free url path of SAVED_COPY_URL_PATH,
# SAVED_COPY_URL_PATH-2, -3 and so on, then puts the strategy back.
ISSUE_DASHBOARD_SAVED_COPY = "dashboard_saved_copy"
SAVED_COPY_URL_PATH = "apollo-mmwave-saved"
SAVED_COPY_TITLE = "Apollo mmWave Dashboard (saved copy)"

# Frontend assets bundled with the integration and served as Lovelace resources,
# so users install ONE thing (no separate card downloads). Filenames live in www/.
STATIC_URL_BASE = f"/{DOMAIN}"
FRONTEND_DIR = "www"
JS_BUNDLES = (
    "apollo-radar-tuning.js",  # tuning cards + dashboard strategy
    "apollo-radar-zone-map-card.js",  # 2D zone-drawing card
)

# Log / warning templates
WARN_POLY_INSUFFICIENT = (
    "Polygon zone %s on device '%s' has insufficient points (<%d); clearing zone."
)
# Enough points were sent, but too few parsed: the usual cause is `[x, y]`
# lists where `{x, y}` objects are expected.
WARN_POLY_MALFORMED = (
    "Polygon zone %s on device '%s' has %d points but only %d are valid {x, y}"
    " numbers (need %d); clearing zone."
)
WARN_POLY_TRUNCATING = "Polygon zone %s on device '%s' has %d points; truncating to %d."
WARN_RECT_INVALID = (
    "Rectangle zone %s on device '%s' has invalid bounds; clearing zone."
)
WARN_RECT_NON_NUM = (
    "Rectangle zone %s on device '%s' has non-numeric bounds; clearing zone."
)
WARN_ELLIPSE_NON_POSITIVE = (
    "Ellipse zone %s on device '%s' has non-positive radii; clearing zone."
)
WARN_ELLIPSE_INVALID = (
    "Ellipse zone %s on device '%s' has invalid radii; clearing zone."
)
WARN_ZONE_NO_GEOMETRY = (
    "Zone %s on device '%s' was stored with shape %s and no geometry."
)
