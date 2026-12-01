"""
Persistent zone storage for Apollo mmWave.

Zone definitions, tracked entity pairs, and device rotation used to live only
in ``hass.data``, "persisted" by piggybacking on a RestoreEntity sensor's
attributes and re-derived at boot by string-parsing entity friendly names.
That lost data on crashes (restore states are written periodically, not per
change) and broke when entities were renamed.

``ZoneStore`` owns the data now: a ``helpers.storage.Store`` under
``.storage/apollo_mmwave.zones``, saved (debounced) on every mutation. The
in-memory shape is::

    devices = {
        "<ha_device_id>": {
            "zones": {
                1: {
                    "shape": ..., "data": ..., "name": ...,
                    "zone_type": "ignore",  # optional; absent means detect
                    "hold_s": 30,  # optional, 1 to 3600; absent means no hold
                    # optional; written only by a shape change, never seeded
                    "previous_shape": {"shape": ..., "data": ..., "replaced_at": ...},
                },
                ...
            },
            "entities": [{"x": "<entity_id>", "y": "<entity_id>"}, ...],  # optional
            "rotation_deg": 0,          # optional
            "label": "Apollo R_PRO-1 abc123",   # optional, display only
            "aliases": ["Kitchen"],   # optional, other merged v1 names
            "input_units": "mm",  # optional; absent means millimeters
            "display_units": "ft",  # optional, "m" or "ft"; display only
            "mirror_x": True,  # optional, only ever True; display only
            "movement_history": True,  # optional, only ever True
            "mount": "ceiling",  # optional, "high" or "ceiling"; absent is wall
            "ceiling_height_mm": 3100,  # optional, 2000 to 4000, never 2700
            "mount_height_mm": 2500,  # optional, 1200 to 4000, never 2200
            "tilt_deg": 40,  # optional, 0 to 60, never 30
            "target_height_mm": 800,  # optional, 0 to 2000, never 1000
            "flip_room_side": True,  # optional, only ever True; unused
        },
    }

A default is never stored: ``zone_type``, ``hold_s``, ``mirror_x`` and
``movement_history`` are absent while they are at theirs (detect, no hold,
off, off). Zone dicts load verbatim, so a hand edit can leave anything in
``zone_type`` or ``hold_s``; ``zone_type_of`` and ``zone_hold_s`` read what
the service could not have written as the default, and every reader goes
through them. The two radar flags load only when they are exactly ``True``,
and ``device_flag`` reads them, ``flip_room_side`` among them (kept from 2.5
and 2.6, where it picked a ceiling LD2450's side; nothing reads it for
placing people now). ``mount`` loads
only as exactly "high" or "ceiling", and each mount number only as an int in
its range other than its default; ``device_mount`` and ``mount_number`` (with
``ceiling_height_mm``, ``mount_height_mm``, ``tilt_deg`` and
``target_height_mm``) read them.

None of the six mount keys changed STORAGE_VERSION, and it must stay 2: a
higher major version makes every older release fail setup. 2.4.2 and older
rebuild each entry from the keys they know, so they load this file cleanly
and drop all six keys at their next save, which leaves every radar reading
as a wall at the default heights.

``entities`` is three-valued on purpose. Absent means the user never picked
coordinate sensors, and readers fall back to the device's own LD2450 targets.
Present and empty means the user cleared the list, and clearing has to mean
"track nothing" rather than "track everything". Present and non-empty is an
explicit choice. So it is never seeded, and every reader branches on
``is None`` rather than on truthiness.

v1 keyed all of this by the device's display name. A rename orphaned the
zones, and two devices whose names slugified alike collided on one entity id.
The Home Assistant device id survives renames and is unique, so it is the key;
``label`` is carried along for display and is never used to build an
identifier. When several v1 names merge onto one device, the first is the
``label`` and the rest are kept in ``aliases``, so old unique ids and the
deprecated ``location`` service field still resolve through any of them. v1
entries that resolve to no device land in ``orphans``, still keyed by name, so
a user who renamed a device mid-upgrade does not silently lose their drawn
zones.
"""

from __future__ import annotations

import copy
import logging
import math
from typing import TYPE_CHECKING, Any

from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from .const import (
    ATTR_DATA,
    ATTR_ROTATION_DEG,
    ATTR_SHAPE,
    CEILING_HEIGHT_DEFAULT_MM,
    CEILING_HEIGHT_MAX_MM,
    CEILING_HEIGHT_MIN_MM,
    DISPLAY_UNITS,
    DOMAIN,
    HOLD_S_MAX,
    INPUT_UNIT_FACTORS,
    MOUNT_CEILING,
    MOUNT_HEIGHT_DEFAULT_MM,
    MOUNT_HEIGHT_MAX_MM,
    MOUNT_HEIGHT_MIN_MM,
    MOUNT_HIGH,
    PREVIOUS_REPLACED_AT,
    SHAPE_ELLIPSE,
    SHAPE_NONE,
    SHAPE_POLYGON,
    SHAPE_RECT,
    STORE_ALIASES,
    STORE_CEILING_HEIGHT_MM,
    STORE_DEVICES,
    STORE_DISPLAY_UNITS,
    STORE_ENTITIES,
    STORE_FLIP_ROOM_SIDE,
    STORE_HOLD_S,
    STORE_INPUT_UNITS,
    STORE_LABEL,
    STORE_MIRROR_X,
    STORE_MOUNT,
    STORE_MOUNT_HEIGHT_MM,
    STORE_MOVEMENT_HISTORY,
    STORE_ORPHANS,
    STORE_PREVIOUS_SHAPE,
    STORE_TARGET_HEIGHT_MM,
    STORE_TILT_DEG,
    STORE_ZONE_TYPE,
    STORE_ZONES,
    SUPPORTED_SHAPES,
    TARGET_HEIGHT_DEFAULT_MM,
    TARGET_HEIGHT_MAX_MM,
    TARGET_HEIGHT_MIN_MM,
    TILT_DEFAULT_DEG,
    TILT_MAX_DEG,
    TILT_MIN_DEG,
    ZONE_TYPE_DETECT,
    ZONE_TYPE_IGNORE,
)

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

STORAGE_VERSION = 2
STORAGE_KEY = f"{DOMAIN}.zones"
SAVE_DELAY_SECONDS = 2.0
_DRAWN_SHAPES = (SHAPE_RECT, SHAPE_ELLIPSE, SHAPE_POLYGON)


def _empty_device() -> dict[str, Any]:
    # No `entities` key: a new device has never been configured, which is a
    # different thing from having been configured with nothing.
    return {STORE_ZONES: {}}


def zone_type_of(zone_def: Any) -> str:
    """Return "ignore" for an ignore zone, else "detect"."""
    # Only the exact value the service stores makes a mask. Anything else a
    # hand edit left keeps the zone detecting, as zones did before the key.
    if isinstance(zone_def, dict) and zone_def.get(STORE_ZONE_TYPE) == ZONE_TYPE_IGNORE:
        return ZONE_TYPE_IGNORE
    return ZONE_TYPE_DETECT


def zone_hold_s(zone_def: Any) -> int:
    """
    Return a zone's hold time in whole seconds, or 0 for no hold.

    An int or a finite float above 0 counts, truncated to whole seconds the
    way the service reads one and capped at HOLD_S_MAX. Anything else, such as
    a bool, a str, nan or a negative number, is 0.
    """
    if not isinstance(zone_def, dict):
        return 0
    value = zone_def.get(STORE_HOLD_S)
    # A bool is an int to Python, but True is no number of seconds anyone set.
    if isinstance(value, bool) or not isinstance(value, int | float):
        return 0
    if isinstance(value, float) and not math.isfinite(value):
        return 0
    if value <= 0:
        return 0
    return min(int(value), HOLD_S_MAX)


def shape_of(zone_def: Any) -> tuple[str, dict[str, Any] | None]:
    """
    Return a zone's geometry as (shape, data), or ("none", None) for none.

    Only a rect, ellipse or polygon whose data is an object has geometry, so
    the legacy placeholder {} and a shape stored with data null read as none.
    """
    if isinstance(zone_def, dict):
        shape = zone_def.get(ATTR_SHAPE)
        data = zone_def.get(ATTR_DATA)
        if isinstance(shape, str) and shape in _DRAWN_SHAPES and isinstance(data, dict):
            return shape, data
    return SHAPE_NONE, None


def previous_shape_of(zone_def: Any) -> dict[str, Any] | None:
    """
    Return the shape a zone's last shape change replaced, or None.

    The result holds shape, data and replaced_at, with shape and data read
    through shape_of. A value update_zone could not have written, which only
    a hand edit leaves, is None: not an object, replaced_at not a string, a
    shape that is not one of SUPPORTED_SHAPES, or data neither an object nor
    null. The data is the store's own, not a copy.
    """
    previous = (
        zone_def.get(STORE_PREVIOUS_SHAPE) if isinstance(zone_def, dict) else None
    )
    if not isinstance(previous, dict):
        return None
    replaced_at = previous.get(PREVIOUS_REPLACED_AT)
    shape = previous.get(ATTR_SHAPE)
    data = previous.get(ATTR_DATA)
    if (
        not isinstance(replaced_at, str)
        or not isinstance(shape, str)
        or shape not in SUPPORTED_SHAPES
        or (data is not None and not isinstance(data, dict))
    ):
        return None
    shape, data = shape_of(previous)
    return {ATTR_SHAPE: shape, ATTR_DATA: data, PREVIOUS_REPLACED_AT: replaced_at}


def make_previous_shape(shape: str, data: dict[str, Any] | None) -> dict[str, Any]:
    """Return the previous_shape value for geometry replaced now."""
    return {
        ATTR_SHAPE: shape,
        ATTR_DATA: copy.deepcopy(data),
        PREVIOUS_REPLACED_AT: dt_util.utcnow().replace(microsecond=0).isoformat(),
    }


def device_flag(entry: Any, key: str) -> bool:
    """Report whether a radar's flag is on: entry[key] is exactly True."""
    return isinstance(entry, dict) and entry.get(key) is True


def device_mount(entry: Any) -> str | None:
    """Return the entry's stored "high" or "ceiling" mount, else None."""
    mount = entry.get(STORE_MOUNT) if isinstance(entry, dict) else None
    return mount if mount in (MOUNT_HIGH, MOUNT_CEILING) else None


# Each mount setting: (store key, min, max, default).
_MOUNT_NUMBERS = (
    (
        STORE_CEILING_HEIGHT_MM,
        CEILING_HEIGHT_MIN_MM,
        CEILING_HEIGHT_MAX_MM,
        CEILING_HEIGHT_DEFAULT_MM,
    ),
    (
        STORE_MOUNT_HEIGHT_MM,
        MOUNT_HEIGHT_MIN_MM,
        MOUNT_HEIGHT_MAX_MM,
        MOUNT_HEIGHT_DEFAULT_MM,
    ),
    (STORE_TILT_DEG, TILT_MIN_DEG, TILT_MAX_DEG, TILT_DEFAULT_DEG),
    (
        STORE_TARGET_HEIGHT_MM,
        TARGET_HEIGHT_MIN_MM,
        TARGET_HEIGHT_MAX_MM,
        TARGET_HEIGHT_DEFAULT_MM,
    ),
)
MOUNT_NUMBER_KEYS = tuple(key for key, *_ in _MOUNT_NUMBERS)


def _stored_number(entry: Any, key: str) -> int | None:
    """Return a mount setting the service could have stored, else None."""
    value = entry.get(key) if isinstance(entry, dict) else None
    _key, low, high, default = next(row for row in _MOUNT_NUMBERS if row[0] == key)
    # True is an int, but no setting.
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    if not low <= value <= high:
        return None
    return None if value == default else value


def mount_number(entry: Any, key: str) -> int:
    """Return a mount setting in use: the stored value or its default."""
    value = _stored_number(entry, key)
    if value is not None:
        return value
    return next(row[3] for row in _MOUNT_NUMBERS if row[0] == key)


def ceiling_height_mm(entry: Any) -> int:
    """Return the entry's ceiling height in mm, or the default."""
    return mount_number(entry, STORE_CEILING_HEIGHT_MM)


def mount_height_mm(entry: Any) -> int:
    """Return the entry's high mount height in mm, or the default."""
    return mount_number(entry, STORE_MOUNT_HEIGHT_MM)


def tilt_deg(entry: Any) -> int:
    """Return the entry's high mount tilt in degrees, or the default."""
    return mount_number(entry, STORE_TILT_DEG)


def target_height_mm(entry: Any) -> int:
    """Return the entry's person height in mm, or the default."""
    return mount_number(entry, STORE_TARGET_HEIGHT_MM)


def stored_mount_settings(entry: Any) -> dict[str, int]:
    """Return the mount settings stored in an entry, defaults left out."""
    return {
        key: value
        for key in MOUNT_NUMBER_KEYS
        if (value := _stored_number(entry, key)) is not None
    }


def resolve_device_id(hass: HomeAssistant, location: str, entities: Any) -> str | None:
    """Device id for a v1 location: by tracked entity first, then by name."""
    # A tracked coordinate entity points at its device directly, so it stays
    # correct even if the user renamed the device before upgrading. The name
    # match is the fallback for locations that never had entities attached.
    registry = er.async_get(hass)
    if isinstance(entities, list):
        for pair in entities:
            if not isinstance(pair, dict):
                continue
            for entity_id in (pair.get("x"), pair.get("y")):
                entry = (
                    registry.async_get(entity_id)
                    if isinstance(entity_id, str)
                    else None
                )
                if entry and entry.device_id:
                    return entry.device_id
    # TODO(REVIEW_REPORT.md X25): devices whose names slugify  # noqa: FIX002, TD003
    # alike resolve by registry order with no log; at least warn and name the
    # candidates (refusing to home the location is a product decision).
    # Only ESPHome devices are matched: every Apollo radar is one, and a router
    # integration that tracks the radar by MAC can have its own device with
    # the same name. Reading the registry through its config entries also
    # avoids `registry.devices` as a mapping, which Home Assistant deprecates.
    wanted = slugify(location)
    device_registry = dr.async_get(hass)
    for esphome_entry in hass.config_entries.async_entries("esphome"):
        for device in dr.async_entries_for_config_entry(
            device_registry, esphome_entry.entry_id
        ):
            name = device.name_by_user or device.name or ""
            if slugify(name) == wanted:
                return device.id
    return None


def _record_location(target: dict[str, Any], location: str) -> None:
    """Remember a location name that merged onto this entry, first one as label."""
    # A rename left the old name behind as a second location on the same
    # device. Pre-2.0 unique ids were built from whichever name was current at
    # the time, so keeping only the first would strand the other name's
    # entities on their old unique ids and its `location` automations too.
    label = target.setdefault(STORE_LABEL, location)
    if location == label:
        return
    aliases = target.setdefault(STORE_ALIASES, [])
    if location not in aliases:
        aliases.append(location)


def _merge_location(
    target: dict[str, Any],
    raw: dict[str, Any],
    location: str,
    zone_sources: dict[str, str],
) -> None:
    """
    Fold one v1 location into a device entry, first writer wins.

    Two v1 locations can resolve to the same device: renaming a device mid-life
    left the old name behind as a second entry. A plain dict update would let
    the second entry silently wipe the first one's zones, and this migration
    runs once with no undo, so every zone id is kept and only true id-level
    conflicts are dropped (loudly). Empty placeholders do not count as writers:
    real data replaces one.
    """
    zones = target.setdefault(STORE_ZONES, {})
    incoming = raw.get(STORE_ZONES)
    if isinstance(incoming, dict):
        for raw_key, zone_def in incoming.items():
            zone_key = str(raw_key)
            if zones.get(zone_key):
                if zone_def:
                    _LOGGER.warning(
                        "Apollo mmWave: zone %s is defined by both '%s' and '%s',"
                        " which migrated to the same device; keeping the"
                        " definition from '%s'.",
                        zone_key,
                        zone_sources.get(zone_key, location),
                        location,
                        zone_sources.get(zone_key, location),
                    )
                continue
            zones[zone_key] = zone_def
            zone_sources[zone_key] = location
    # TODO(REVIEW_REPORT.md X26): v1 entities and rotation  # noqa: FIX002, TD003
    # are copied unvalidated. For parity add type checks only: str ids and
    # round(float()) rotation, without the [-180, 180] clamp (a tuning bound).
    entities = raw.get(STORE_ENTITIES)
    # v1 seeded `entities: []` on every location, so it had no way to say
    # "explicitly none" and an empty v1 list can only mean "never configured".
    # Carrying it over as an explicit empty would switch off the LD2450 fallback
    # for every existing user at once and leave their presence sensors dead, so
    # only a non-empty list migrates; otherwise the key stays absent.
    if isinstance(entities, list) and entities and target.get(STORE_ENTITIES) is None:
        target[STORE_ENTITIES] = entities
    rotation = raw.get(ATTR_ROTATION_DEG)
    # 0 degrees is a configured value, distinct from absent, so this gates on
    # presence rather than truthiness like the rest of the integration does.
    if rotation is not None and target.get(ATTR_ROTATION_DEG) is None:
        target[ATTR_ROTATION_DEG] = rotation
    _record_location(target, location)


class _MigratingStore(Store[dict[str, Any]]):
    """Store subclass that rekeys v1 (display name) data to device ids."""

    async def _async_migrate_func(
        self,
        old_major_version: int,
        old_minor_version: int,  # noqa: ARG002 - signature fixed by Store
        old_data: dict[str, Any],
    ) -> dict[str, Any]:
        # Store raises UnsupportedStorageVersionError for a major above
        # STORAGE_VERSION before calling this, since no `max_readable_version`
        # is passed, so a newer file fails setup instead of being read. A major
        # above 1 here is therefore the current one with a different minor
        # version, which has nothing to rekey.
        if old_major_version > 1:
            return old_data
        # Store hands over the file's `data` field verbatim, so a hand edit or a
        # partial restore can leave something other than an object here. There
        # is nothing to rekey in that case, so start empty rather than crash.
        if not isinstance(old_data, dict):
            _LOGGER.error(
                "Apollo mmWave: zone store version 1 payload is not an object;"
                " starting empty"
            )
            return {STORE_DEVICES: {}, STORE_ORPHANS: {}}
        devices: dict[str, Any] = {}
        orphans: dict[str, Any] = {}
        # Which location contributed each zone id, per device, so a collision
        # warning can name both sides of it.
        sources: dict[str, dict[str, str]] = {}
        locations = old_data.get("locations")
        if not isinstance(locations, dict):
            locations = {}
        for location, raw in locations.items():
            if not isinstance(raw, dict):
                continue
            device_id = resolve_device_id(self.hass, location, raw.get(STORE_ENTITIES))
            if device_id:
                _merge_location(
                    devices.setdefault(device_id, {}),
                    raw,
                    location,
                    sources.setdefault(device_id, {}),
                )
            else:
                # Orphans are still keyed by location, so they cannot collide.
                _merge_location(orphans.setdefault(location, {}), raw, location, {})
                _LOGGER.warning(
                    "Apollo mmWave: zone location '%s' matches no Home Assistant"
                    " device; its zones were kept but are not shown until you"
                    " re-draw them on the device's card.",
                    location,
                )
        return {STORE_DEVICES: devices, STORE_ORPHANS: orphans}


def _parse_zones(zones: Any, device_id: str | None) -> dict[int, dict[str, Any]]:
    """Zones of one stored entry keyed by int id, reporting each one dropped."""
    if zones is None:
        return {}
    if not isinstance(zones, dict):
        _LOGGER.warning(
            "Apollo mmWave: dropped every zone of '%s' from %s; its zones value"
            " is a %s, not an object.",
            device_id,
            STORAGE_KEY,
            type(zones).__name__,
        )
        return {}
    parsed: dict[int, dict[str, Any]] = {}
    # JSON object keys are strings; zone ids are ints in memory.
    for zone_key, zone_def in zones.items():
        try:
            zone_id = int(zone_key)
        except TypeError, ValueError:
            _LOGGER.warning(
                "Apollo mmWave: dropped zone '%s' of '%s' from %s; its key"
                " is not a zone number.",
                zone_key,
                device_id,
                STORAGE_KEY,
            )
            continue
        if isinstance(zone_def, dict):
            parsed[zone_id] = zone_def
        else:
            _LOGGER.warning(
                "Apollo mmWave: dropped zone %s of '%s' from %s; its"
                " definition is not an object.",
                zone_key,
                device_id,
                STORAGE_KEY,
            )
    return parsed


def _parse_entry(raw: Any, device_id: str | None = None) -> dict[str, Any] | None:
    """
    Normalise one stored device entry, or None if it is not a mapping.

    ``device_id`` (the entry's key, an orphan's location name included) only
    names the entry in the warning for each zone that has to be dropped.
    """
    if not isinstance(raw, dict):
        return None
    entry = _empty_device()
    entry[STORE_ZONES] = _parse_zones(raw.get(STORE_ZONES), device_id)
    entities = raw.get(STORE_ENTITIES)
    if isinstance(entities, list):
        entry[STORE_ENTITIES] = entities
    rotation = raw.get(ATTR_ROTATION_DEG)
    if rotation is not None:
        entry[ATTR_ROTATION_DEG] = rotation
    label = raw.get(STORE_LABEL)
    if isinstance(label, str):
        entry[STORE_LABEL] = label
    aliases = raw.get(STORE_ALIASES)
    if isinstance(aliases, list):
        names = [alias for alias in aliases if isinstance(alias, str)]
        if names:
            entry[STORE_ALIASES] = names
    # Absent stays absent (millimeters). A value the service could never have
    # written is dropped rather than carried, so it reads as millimeters too.
    units = raw.get(STORE_INPUT_UNITS)
    if isinstance(units, str) and units in INPUT_UNIT_FACTORS:
        entry[STORE_INPUT_UNITS] = units
    # Absent stays absent, so the card follows Home Assistant's unit system.
    # Anything the service could not have saved reads the same way.
    display_units = raw.get(STORE_DISPLAY_UNITS)
    if isinstance(display_units, str) and display_units in DISPLAY_UNITS:
        entry[STORE_DISPLAY_UNITS] = display_units
    # Absent means off, and only the True the service stores turns a flag on.
    # A hand-edited "true" or 1 is dropped rather than guessed at, so nothing
    # starts keeping positions that no administrator turned on.
    for flag in (STORE_MIRROR_X, STORE_MOVEMENT_HISTORY):
        if raw.get(flag) is True:
            entry[flag] = True
    # Keep only values the service could write.
    mount = device_mount(raw)
    if mount is not None:
        entry[STORE_MOUNT] = mount
    entry.update(stored_mount_settings(raw))
    if raw.get(STORE_FLIP_ROOM_SIDE) is True:
        entry[STORE_FLIP_ROOM_SIDE] = True
    return entry


def _section(data: dict[str, Any], key: str) -> dict[str, Any]:
    """
    Return the ``devices`` or ``orphans`` mapping of a payload, or {}.

    Absent or null reads as empty. Any other value that is not an object is
    reported and read as empty too, rather than failing setup with a
    traceback; the next save then writes the section out empty.
    """
    section = data.get(key)
    if section is None:
        return {}
    if not isinstance(section, dict):
        _LOGGER.error(
            "Apollo mmWave: zone store '%s' is a %s, not an object; ignoring it",
            key,
            type(section).__name__,
        )
        return {}
    return section


class ZoneStore:
    """All zone state for the integration, persisted to disk."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Create the store; call ``async_load`` before first use."""
        self._store: Store[dict[str, Any]] = _MigratingStore(
            hass, STORAGE_VERSION, STORAGE_KEY
        )
        self.devices: dict[str, dict[str, Any]] = {}
        self.orphans: dict[str, dict[str, Any]] = {}

    async def async_load(self) -> bool:
        """Load from disk. Returns False when there is no usable store file."""
        data = await self._store.async_load()
        if data is None:
            return False
        if not isinstance(data, dict):
            # Same outcome as a missing file: setup runs the legacy migration
            # and saves over this one, instead of failing with a traceback.
            _LOGGER.error(
                "Apollo mmWave: zone store payload is a %s, not an object; ignoring it",
                type(data).__name__,
            )
            return False
        self.devices = {}
        self.orphans = {}
        # The next save writes out only what was kept, which makes every drop
        # permanent, so each one is reported by its key.
        for device_id, raw in _section(data, STORE_DEVICES).items():
            entry = _parse_entry(raw, device_id)
            if entry is None:
                _LOGGER.warning(
                    "Apollo mmWave: dropped the entry for device '%s' from %s;"
                    " it is not an object.",
                    device_id,
                    STORAGE_KEY,
                )
                continue
            self.devices[device_id] = entry
        for location, raw in _section(data, STORE_ORPHANS).items():
            entry = _parse_entry(raw, location)
            if entry is None:
                _LOGGER.warning(
                    "Apollo mmWave: dropped the unmatched location '%s' from %s;"
                    " it is not an object.",
                    location,
                    STORAGE_KEY,
                )
                continue
            self.orphans[location] = entry
        return True

    def device(self, device_id: str) -> dict[str, Any]:
        """Return the mutable data dict for a device, creating it if new."""
        return self.devices.setdefault(device_id, _empty_device())

    def zone(self, device_id: str, zone_id: int) -> dict[str, Any] | None:
        """Return a zone definition or None, without creating the device."""
        # Read through `devices`, not `device()`: that one is a setdefault, and
        # asking for a zone must not write down an entry for an unknown device.
        zones = (self.devices.get(device_id) or {}).get(STORE_ZONES) or {}
        zone_def = zones.get(zone_id)
        return zone_def if isinstance(zone_def, dict) else None

    def async_delay_save(self) -> None:
        """Schedule a debounced write-out of the current data."""
        self._store.async_delay_save(self._data_to_save, SAVE_DELAY_SECONDS)

    async def async_save(self) -> None:
        """Write the current data out immediately (used by tests/teardown)."""
        await self._store.async_save(self._data_to_save())

    async def async_remove(self) -> None:
        """Delete the store file (config entry removed)."""
        await self._store.async_remove()

    def _data_to_save(self) -> dict[str, Any]:
        return {STORE_DEVICES: self.devices, STORE_ORPHANS: self.orphans}
