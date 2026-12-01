"""Exit-aware hold: the pure rules, with plain numbers for time and position."""

from __future__ import annotations

import dataclasses
import itertools
import math
from typing import TYPE_CHECKING

import pytest

from custom_components.apollo_mmwave import mounts
from custom_components.apollo_mmwave.hold import (
    HOLD_FIRST_SEEN_S,
    LD2460_TOP_COVERAGE,
    SIDE_COVERAGE,
    Coverage,
    Footprint,
    HoldTracker,
    Occupant,
    Reading,
    coverage_edge_distance_mm,
    edge_distance_mm,
    folded_edge_distance_mm,
    half_vanished,
)
from custom_components.apollo_mmwave.trackers import ceiling_radius_mm

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator

# Zone 1 of the entity tests: 2 m wide, from the radar out to 2 m.
RECT = {"x_min": -1000, "x_max": 1000, "y_min": 0, "y_max": 2000}
ELLIPSE = {"cx": 0, "cy": 1000, "rx": 1000, "ry": 500}
TRIANGLE = {"points": [{"x": -1000, "y": 0}, {"x": 1000, "y": 0}, {"x": 0, "y": 2000}]}
# An L: a 2 m by 0.5 m bar along the radar, and a 0.5 m by 2 m bar up its
# left side. (500, 500) is the inner, reflex corner.
L_SHAPE = {
    "points": [
        {"x": 0, "y": 0},
        {"x": 2000, "y": 0},
        {"x": 2000, "y": 500},
        {"x": 500, "y": 500},
        {"x": 500, "y": 2000},
        {"x": 0, "y": 2000},
    ]
}
# Readings 0.35 s apart, X and Y together: a radar reporting far more often
# than the R PRO-1's LD2450, which writes each axis about once a second.
STEP_S = 0.35
# Toward RECT's right edge, 150 mm a step, ending 50 mm from it at 2.45 s:
# long enough for two steps of rule 2's 0.9 s.
WALK_TO_RIGHT_EDGE = [(-100 + 150 * step, 1000) for step in range(8)]


def _reading(slot: int, x: float, y: float) -> Reading:
    """Return a reading with no rotation, so the raw and map frames agree."""
    return Reading(slot, (x, y), (x, y))


def _polar(distance: float, degrees: float) -> tuple[float, float]:
    """Return the raw point at a distance and an angle right of straight ahead."""
    return (
        distance * math.sin(math.radians(degrees)),
        distance * math.cos(math.radians(degrees)),
    )


def _walked(points: list[tuple[float, float]], step_s: float = STEP_S) -> Occupant:
    """Return slot 0's occupant after readings at points, step_s apart from 0."""
    person = Occupant.first(_reading(0, *points[0]), 0.0)
    for index, point in enumerate(points[1:], start=1):
        person.update(_reading(0, *point), index * step_s)
    return person


# The R PRO-1's LD2450 writes each axis about once a second, Y about 0.45 s
# after X, so the next X lands about 0.62 s after a Y.
X_TO_Y_S = 0.45
Y_TO_X_S = 0.62


def _x_then_y(
    position: Callable[[float], tuple[float, float]], until_s: float
) -> list[tuple[float, float, float, str]]:
    """
    Return (t, x, y, axis written) as presence reads a target, until until_s.

    Both axes at time 0, then X and Y in turn, each written at its own time with
    the target's position then.
    """
    t, (x, y) = 0.0, position(0.0)
    readings = [(t, x, y, "xy")]
    while True:
        t += Y_TO_X_S
        if t > until_s:
            return readings
        x = position(t)[0]
        readings.append((t, x, y, "x"))
        t += X_TO_Y_S
        if t > until_s:
            return readings
        y = position(t)[1]
        readings.append((t, x, y, "y"))


def _followed(
    readings: list[tuple[float, float, float, str]],
) -> Iterator[tuple[float, str, Occupant]]:
    """Feed slot 0's readings to one person, yielding them after each write."""
    t, x, y, _axis = readings[0]
    person = Occupant.first(_reading(0, x, y), t)
    for t, x, y, axis in readings[1:]:
        person.update(_reading(0, x, y), t)
        yield t, axis, person


def _occupied(points: list[tuple[float, float]]) -> HoldTracker:
    """Return a tracker that found people inside at time 0, slots in order."""
    tracker = HoldTracker()
    inside = [_reading(slot, *point) for slot, point in enumerate(points)]
    assert tracker.step(0.0, inside, [], "rect", RECT)
    return tracker


def _walked_in(points: list[tuple[float, float]]) -> HoldTracker:
    """Return a tracker that followed slot 0 inside, STEP_S apart from 0."""
    tracker = HoldTracker()
    for index, point in enumerate(points):
        assert tracker.step(index * STEP_S, [_reading(0, *point)], [], "rect", RECT)
    return tracker


@pytest.mark.parametrize(
    ("point", "expected"),
    [
        ((0, 1000), 1000),
        ((900, 1000), 100),
        ((-950, 1000), 50),
        ((0, 120), 120),
        ((300, 1990), 10),
        ((1000, 1000), 0),
    ],
    ids=["middle", "right", "left", "near", "far", "on-the-edge"],
)
def test_rect_edge_distance(point, expected) -> None:
    """A rectangle's edge is as near as the nearest of its four sides."""
    assert edge_distance_mm("rect", RECT, *point) == pytest.approx(expected)


def test_rect_bounds_stored_as_text_are_measured() -> None:
    """Bounds the point test reads have edges the hold can measure."""
    # Hand-edited or migrated data can hold numbers as strings, which the
    # point test in targets.py takes.
    as_text = {key: str(value) for key, value in RECT.items()}

    assert edge_distance_mm("rect", as_text, 900, 1000) == pytest.approx(100)


def test_ellipse_edge_distance_is_radial() -> None:
    """Measured along the ray from the center, which errs toward holding."""
    # On the axes that is the true distance to the rim.
    assert edge_distance_mm("ellipse", ELLIPSE, 600, 1000) == pytest.approx(400)
    assert edge_distance_mm("ellipse", ELLIPSE, 0, 1300) == pytest.approx(200)
    assert edge_distance_mm("ellipse", ELLIPSE, 1000, 1000) == pytest.approx(0)
    # The center is as far from the rim as the shorter radius.
    assert edge_distance_mm("ellipse", ELLIPSE, 0, 1000) == pytest.approx(500)

    # Off the axes it is the distance to where the ray from the center through
    # the point crosses the rim, which is farther than the nearest rim point.
    point = (600, 1300)
    scale = math.hypot(600 / 1000, 300 / 500)
    crossing = (600 / scale, 1000 + 300 / scale)
    radial = math.dist(point, crossing)
    nearest = min(
        math.dist(point, (1000 * math.cos(angle), 1000 + 500 * math.sin(angle)))
        for angle in (step * math.tau / 7200 for step in range(7200))
    )

    assert edge_distance_mm("ellipse", ELLIPSE, *point) == pytest.approx(radial)
    assert nearest < radial - 10


def test_polygon_edge_distance() -> None:
    """A polygon's edge is the nearest point of any of its sides."""
    assert edge_distance_mm("polygon", TRIANGLE, 0, 400) == pytest.approx(400)
    # Nearest to the slanted sides, from (1000, 0) and (-1000, 0) to (0, 2000).
    slanted = 500_000 / math.hypot(1000, 2000)
    assert edge_distance_mm("polygon", TRIANGLE, 0, 1500) == pytest.approx(slanted)

    # Beside a reflex corner the nearest point of the two sides that meet
    # there is the corner itself, not the foot of a perpendicular on a side's
    # extension, which would be 50 mm away.
    assert edge_distance_mm("polygon", L_SHAPE, 450, 450) == pytest.approx(
        math.hypot(50, 50)
    )
    assert edge_distance_mm("polygon", L_SHAPE, 1500, 300) == pytest.approx(200)


@pytest.mark.parametrize(
    ("shape", "data"),
    [
        ("rect", {**RECT, "x_max": -1000}),
        ("rect", {**RECT, "y_min": None}),
        ("rect", {**RECT, "x_min": "abc"}),
        ("rect", {**RECT, "x_min": float("-inf")}),
        ("rect", None),
        ("ellipse", {**ELLIPSE, "rx": 0}),
        ("ellipse", {**ELLIPSE, "cx": "nan"}),
        ("polygon", {"points": TRIANGLE["points"][:2]}),
        ("polygon", {"points": [*TRIANGLE["points"][:2], [0, 2000]]}),
        ("polygon", {"points": [*TRIANGLE["points"][:2], {"x": 0, "y": "far"}]}),
        ("polygon", {"points": "triangle"}),
        ("none", RECT),
        ("blob", RECT),
        (["rect"], RECT),
    ],
    ids=[
        "rect-inverted",
        "rect-missing-bound",
        "rect-non-numeric",
        "rect-infinite",
        "rect-no-data",
        "ellipse-flat",
        "ellipse-nan",
        "polygon-two-points",
        "polygon-list-point",
        "polygon-non-numeric",
        "polygon-not-a-list",
        "none",
        "unknown-shape",
        "list-shape",
    ],
)
def test_unusable_geometry_has_no_edge(shape, data) -> None:
    """Nobody walks out of a shape that cannot be measured: rule 2 holds."""
    assert edge_distance_mm(shape, data, 0, 1000) == math.inf


@pytest.mark.parametrize(
    ("point", "expected"),
    [
        ((0, 1000), 1000 * math.sin(math.radians(60))),
        ((0, 5800), 200),
        (_polar(3000, 55), 3000 * math.sin(math.radians(5))),
        (_polar(3000, -55), 3000 * math.sin(math.radians(5))),
        ((0, 6000), 0),
        ((0, 6500), 0),
        (_polar(2000, 75), 0),
        (_polar(2000, -75), 0),
        ((300, -200), 0),
    ],
    ids=[
        "near-the-radar",
        "range",
        "angle-right",
        "angle-left",
        "at-the-range",
        "past-the-range",
        "past-the-right-side",
        "past-the-left-side",
        "behind",
    ],
)
def test_coverage_edge_distance(point, expected) -> None:
    """The view ends 6 m out and 60 degrees either side of straight ahead."""
    assert coverage_edge_distance_mm(*point) == pytest.approx(expected, abs=1e-6)


def test_motion_needs_fresh_evidence() -> None:
    """Motion counts only while the readings that show it are recent."""
    walker = _walked([(0, 1000 + 150 * step) for step in range(8)])  # last at 2.45 s
    assert walker.moving_at(2.45)
    assert walker.moving_at(4.0)
    # 1.65 s after the last reading the person may as well have sat down:
    # Home Assistant reports nothing while a reading does not change.
    assert not walker.moving_at(4.1)

    # Fresh readings of someone standing still are no motion either.
    stander = _walked([(0, 1000)] * 8)
    assert not stander.moving_at(2.45)

    # Reports too far apart for two steps of motion in 3.5 s read as still,
    # which holds the zone.
    sparse = _walked([(0, 1000), (0, 1800), (0, 2600)], step_s=2.0)
    assert not sparse.moving_at(4.0)


def test_motion_is_two_steps_in_a_row_or_one_brisk_one() -> None:
    """The LD2450's jump before it loses someone still is one step, and no walk."""
    # Reports a second apart, jittering 10 mm.
    seated = [(10 * (step % 2), 1000) for step in range(6)]

    # 467 mm in the last second, as the radar jumped before a loss.
    jumped = _walked([*seated, (345, 1315)], step_s=1.0)
    assert not jumped.moving_at(6.0)
    # 0.9 m in a second is walking, seen for one report or not.
    strode = _walked([*seated, (900, 1000)], step_s=1.0)
    assert strode.moving_at(6.0)
    # 0.3 m a second, two seconds in a row: walking slowly.
    walked = _walked([*seated[:5], (300, 1000), (600, 1000)], step_s=1.0)
    assert walked.moving_at(6.0)
    # The same with the second report skipped, as Home Assistant skips a
    # value written twice: the two steps take 3.14 s.
    skipped = Occupant.first(_reading(0, *seated[0]), 0.0)
    for t, point in [(1.0, seated[1]), (2.0, seated[2]), (3.0, (300, 1000))]:
        skipped.update(_reading(0, *point), t)
    skipped.update(_reading(0, 900, 1000), 5.14)
    assert skipped.moving_at(5.14)


def test_jitter_over_the_measured_range_is_not_motion() -> None:
    """A still target the LD2450 moves up to 186 mm from report to report."""
    # X over about 15 cm and Y over about 10 cm, as a still object read all
    # night, from one end to the other at every report.
    wobbling = _walked(
        [(300 + 77 * (-1) ** step, 2000 + 52 * (-1) ** step) for step in range(8)],
        step_s=1.07,
    )
    assert not wobbling.moving_at(7.49)


def test_motion_is_measured_from_the_persons_own_reports() -> None:
    """Another target's write reads someone again unchanged: no report of them."""
    walker = _walked([(0, 1000 + 1000 * step) for step in range(4)], step_s=1.0)
    for t in (3.3, 3.6, 3.9, 4.2):
        walker.update(_reading(0, 0, 4000), t)

    assert walker.seen_t == 3.0
    assert walker.moving_at(4.2)
    assert not walker.moving_at(4.7)


def test_exit_margin_grows_with_speed_and_the_age_of_the_last_report() -> None:
    """300 mm, plus their speed for the time since that report and 0.75 s more."""
    walker = _walked([(0, 1000 + 1000 * step) for step in range(3)], step_s=1.0)
    assert walker.exit_margin_mm(2.0) == pytest.approx(300 + 1000 * 0.75)
    assert walker.exit_margin_mm(2.25) == pytest.approx(300 + 1000 * 1.0)
    # At most 1.5 m.
    assert walker.exit_margin_mm(2.5) == 1500
    # Read again unchanged, they are no nearer the edge.
    walker.update(_reading(0, 0, 3000), 2.2)
    assert walker.exit_margin_mm(2.25) == pytest.approx(300 + 1000 * 1.0)

    # With no report a step before the last, 300 mm.
    assert _walked([(0, 1000)] * 3, step_s=1.0).exit_margin_mm(2.5) == 300


def test_jitter_at_one_reading_a_second_is_not_motion() -> None:
    """A still person's reading changes about once a second; jitter is not motion."""
    writes = itertools.count()

    def position(_t: float) -> tuple[float, float]:
        # Up to 40 mm either way on each axis, new at every write.
        index = next(writes)
        return 300 + 40 * math.sin(2.4 * index), 2000 + 40 * math.sin(1.7 * index + 1)

    for t, _axis, person in _followed(_x_then_y(position, 30.0)):
        if t - person.first_seen >= HOLD_FIRST_SEEN_S:
            assert not person.moving_at(t), t


def test_motion_with_x_then_y_half_a_second_later_counts() -> None:
    """Walking at 1.2 m/s reads as moving after a Y write, not only after an X."""

    def position(t: float) -> tuple[float, float]:
        return -1000 + 720 * t, 1000 + 960 * t

    after_y = [
        person.moving_at(t)
        for t, axis, person in _followed(_x_then_y(position, 6.0))
        if axis == "y" and t >= 2.5
    ]

    assert after_y
    assert all(after_y)


def test_motion_straight_away_from_the_radar_counts_after_an_x_write() -> None:
    """Each step spans a whole report, not the X that moved 0.1 m since the Y."""

    def position(t: float) -> tuple[float, float]:
        return 100 * t, 1000 + 1200 * t

    after_x = [
        person.moving_at(t)
        for t, axis, person in _followed(_x_then_y(position, 6.0))
        if axis == "x" and t >= 2.5
    ]

    assert after_x
    assert all(after_x)


def test_first_seen_counts_as_moving() -> None:
    """For its first 1.2 s inside, a target counts as moving, even standing still."""
    blip = Occupant.first(_reading(0, 0, 1000), 10.0)
    assert blip.moving_at(10.0)
    assert blip.moving_at(11.1)

    stander = _walked([(0, 1000)] * 4)  # last at 1.05 s
    assert stander.moving_at(1.05)
    stander.update(_reading(0, 0, 1000), 1.4)
    assert not stander.moving_at(1.4)


@pytest.mark.parametrize(
    ("report_age_s", "elapsed_s", "distance", "released"),
    [
        (0.0, 0.0, 590, True),
        (0.0, 0.0, 610, False),
        (0.0, 0.5, 1390, True),
        (0.0, 0.5, 1410, False),
        (0.0, 2.0, 3790, True),
        (0.0, 2.0, 3810, False),
        (0.0, 3.0, 5390, True),
        (0.0, 3.1, 100, False),
        (0.5, 0.0, 1390, True),
        (0.5, 0.0, 1410, False),
        (5.0, 0.0, 2510, True),
        (5.0, 0.0, 2530, False),
    ],
)
def test_reacquire_limit_grows_with_elapsed_time(
    report_age_s, elapsed_s, distance, released
) -> None:
    """600 mm, plus 1.6 mm a millisecond since the zone emptied, for 3 s."""
    # And 1.6 mm a millisecond from the person's last report until it
    # emptied, for up to 1.2 s. The target outside is their own slot.
    tracker = HoldTracker()
    assert tracker.step(10.0 - report_age_s, [_reading(0, 0, 1000)], [], "rect", RECT)
    if elapsed_s:
        assert tracker.step(10.0, [], [], "rect", RECT)
    outside = [_reading(0, distance, 1000)]

    on = tracker.step(10.0 + elapsed_s, [], outside, "rect", RECT)

    assert on is not released
    assert tracker.holding is not released


def test_reach_never_counts_from_after_the_zone_emptied() -> None:
    """A report after the first half of someone else's vanish takes nothing away."""
    tracker = HoldTracker()
    assert _evaluate(tracker, 9.0, [_reading(0, 500, 1000), _reading(1, -500, 1000)])
    # Slot 0's X lands alone at 10 s, slot 1 reports at 10.2 s, and then
    # slot 0's Y lands and slot 1 is lost: the zone emptied at 10 s.
    half = _reading(0, 0, 1000)
    assert _evaluate(tracker, 10.0, [half, _reading(1, -500, 1000)])
    assert _evaluate(tracker, 10.2, [half, _reading(1, -450, 1000)])
    assert _evaluate(tracker, 10.45, [])
    assert tracker.empty_since == 10.0

    # 1.4 m from where slot 1's person was, 0.6 s on: within their 1.56 m
    # reach, so it is theirs, not the other person's, 1.7 m away.
    assert _evaluate(tracker, 10.6, [_reading(2, -450, 2400)])
    assert [person.slot for person in tracker.pending] == [0]


def test_reach_counts_from_the_persons_last_report_not_the_last_evaluation() -> None:
    """Another target's write in between does not make their report any newer."""
    tracker = HoldTracker()
    # Reported 600 mm inside the right edge, then read again unchanged.
    assert tracker.step(10.0, [_reading(0, 400, 1000)], [], "rect", RECT)
    assert tracker.step(10.9, [_reading(0, 400, 1000)], [], "rect", RECT)

    # Their next report, 1.07 s on, is 1.5 m on: within the 2.3 m that 1.07 s
    # since their last report allows, not the 0.9 m of the 0.17 s since the
    # last evaluation.
    assert not tracker.step(11.07, [], [_reading(0, 1900, 1000)], "rect", RECT)


@pytest.mark.parametrize(
    ("slot", "released"),
    [(0, True), (2, True), (1, False)],
    ids=["their-own-slot", "a-slot-read-nothing", "tracked-elsewhere"],
)
def test_a_target_tracked_elsewhere_when_the_zone_emptied_counts_within_600_mm(
    slot, released
) -> None:
    """Only their own slot, or one that read nothing, gets the growing reach."""
    tracker = HoldTracker()
    # Sitting still while slot 1 tracks someone, or something, 2.1 m away,
    # and lost.
    for t in (5.0, 10.0):
        inside = [_reading(0, 900, 1000)]
        assert tracker.step(t, inside, [_reading(1, 3000, 1000)], "rect", RECT)
    assert tracker.step(10.5, [], [_reading(1, 3000, 1000)], "rect", RECT)
    assert tracker.tracked_slots == {1}

    # 2.5 s on, 1.1 m from where they were: within the reach of a target
    # that may be them, but not 600 mm.
    outside = [_reading(slot, 2000, 1000)]
    if slot != 1:
        outside.append(_reading(1, 3000, 1000))
    assert tracker.step(13.0, [], outside, "rect", RECT) is not released

    # Within 600 mm, anyone accounts for them.
    assert not tracker.step(13.3, [], [_reading(1, 1450, 1000)], "rect", RECT)


def test_each_outside_target_accounts_for_one_person() -> None:
    """Two people lost together need two targets outside to release the zone."""
    tracker = _occupied([(0, 1000), (300, 1000)])
    assert tracker.step(10.0, [], [], "rect", RECT)

    # Slot 2 is within reach of both and accounts for the nearer one.
    assert tracker.step(10.5, [], [_reading(2, 100, 2100)], "rect", RECT)
    assert [person.slot for person in tracker.pending] == [1]
    # Seen again, it accounts for nobody else.
    assert tracker.step(11.0, [], [_reading(2, 150, 2150)], "rect", RECT)
    assert [person.slot for person in tracker.pending] == [1]

    outside = [_reading(2, 150, 2200), _reading(0, 1200, 1000)]
    assert not tracker.step(11.5, [], outside, "rect", RECT)
    assert tracker.pending == []


def test_matching_is_nearest_first() -> None:
    """Every (person, target) pair is tried nearest first, not person by person."""
    # One sits at (600, 1000), the other stands at the edge, and both leave
    # the zone in one evaluation: the first is lost, the second steps out
    # 150 mm. That reading is within reach of both and goes to the second.
    tracker = _occupied([(600, 1000), (950, 1000)])

    assert tracker.step(10.0, [], [_reading(1, 1100, 1000)], "rect", RECT)
    assert [person.slot for person in tracker.pending] == [0]

    # Nearest first also accounts for everyone it can. Taken person by
    # person, slot 0 would take the reading 400 mm from it, the one slot 1
    # needs, and leave slot 1 with nothing within 600 mm.
    tracker = _occupied([(0, 1000), (500, 1000)])
    outside = [_reading(2, 400, 1000), _reading(3, -500, 1000)]

    assert not tracker.step(10.0, [], outside, "rect", RECT)


def test_rule_two_is_decided_when_the_zone_empties() -> None:
    """Walking out is judged from the moment the zone emptied, once."""
    # Lost 1 s after the last step near the edge: still fresh, so they walked
    # out and nothing is held.
    tracker = _walked_in(WALK_TO_RIGHT_EDGE)
    assert not tracker.step(3.45, [], [], "rect", RECT)
    assert tracker.deadline(60) is None

    # Lost 2 s after it, the motion is stale when the zone empties, so the
    # zone holds. Later evaluations only look for people outside.
    tracker = _walked_in(WALK_TO_RIGHT_EDGE)
    assert tracker.step(4.45, [], [], "rect", RECT)
    assert tracker.step(4.7, [], [], "rect", RECT)
    assert tracker.deadline(60) == pytest.approx(64.45)

    # The same walk lost while still moving, but far from every edge, holds:
    # 675 mm from the nearest, past the 621 mm that walking 0.43 m/s allows.
    tracker = _walked_in([(x - 625, y) for x, y in WALK_TO_RIGHT_EDGE])
    assert tracker.step(2.45, [], [], "rect", RECT)


# A room seen from the radar on its near wall, 3 m wide and 3.5 m deep, with
# a doorway in its far wall at y = 4000.
ROOM = {"x_min": -1500, "x_max": 1500, "y_min": 500, "y_max": 4000}


def test_their_speed_carries_them_on_only_the_way_they_walked() -> None:
    """An edge behind or beside a walker counts within 300 mm, not 1.5 m."""
    # In through the doorway at 1 m/s toward the radar, a report a second,
    # and lost 0.5 s after the last: 1.1 m from the wall behind them and
    # 1.2 m from the one beside them. Their speed carries them 1.2 m on,
    # which is still 1.2 m from the near wall.
    tracker = HoldTracker()
    for t, y in enumerate((3900, 2900)):
        assert tracker.step(float(t), [_reading(0, 300, y)], [], "rect", ROOM)
    assert tracker.step(1.5, [], [], "rect", ROOM)

    # The same walk the other way, out through that doorway, walked out.
    tracker = HoldTracker()
    for t, y in enumerate((1600, 2600)):
        assert tracker.step(float(t), [_reading(0, 300, y)], [], "rect", ROOM)
    assert not tracker.step(1.5, [], [], "rect", ROOM)


def test_the_way_on_to_the_view_edge_is_in_the_raw_frame() -> None:
    """The view's edge is measured unrotated, and so is the way they walked."""
    # Radar rotation 90 draws raw (x, y) at (y, -x): a walk straight ahead
    # toward the 6 m range runs along +x on the map, 0.6 m from the range
    # at the last report and 2.1 m from the zone's edge ahead.
    zone = {"x_min": 1000, "x_max": 7500, "y_min": -2500, "y_max": 2500}
    tracker = HoldTracker()
    for t, y in enumerate((4400.0, 5400.0)):
        assert tracker.step(
            float(t), [Reading(0, (0.0, y), (y, 0.0))], [], "rect", zone
        )
    assert not tracker.step(1.5, [], [], "rect", zone)


def test_a_jitter_size_step_carries_nobody_on() -> None:
    """Seen for under 1.2 s a target counts as moving, but 200 mm is no way on."""
    # Lost 1 s after a 200 mm step: 500 mm from the far edge, which the
    # 368 mm that step's speed covers would bring to within 300 mm.
    tracker = HoldTracker()
    assert tracker.step(0.0, [_reading(0, 0, 1300)], [], "rect", RECT)
    assert tracker.step(0.95, [_reading(0, 0, 1500)], [], "rect", RECT)
    assert tracker.step(1.95, [], [], "rect", RECT)


def test_a_first_seen_step_that_is_no_walk_carries_nobody_on() -> None:
    """Moving only by the first-seen rule, they walked out only within 300 mm."""
    # Seen inside for 1 s, at one report a second: 600 mm in toward the far
    # edge, then lost 0.5 s later 600 mm from it. That step's 600 mm/s would
    # carry them 750 mm on, past the edge, but they are not walking: someone
    # who walked in to sit down.
    tracker = HoldTracker()
    assert tracker.step(0.0, [_reading(0, 0, 800)], [], "rect", RECT)
    assert tracker.step(1.0, [_reading(0, 0, 1400)], [], "rect", RECT)
    assert tracker.step(1.5, [], [], "rect", RECT)

    # A step at 850 mm/s or more is walking, first seen or not.
    tracker = HoldTracker()
    assert tracker.step(0.0, [_reading(0, 0, 500)], [], "rect", RECT)
    assert tracker.step(1.0, [_reading(0, 0, 1400)], [], "rect", RECT)
    assert not tracker.step(1.5, [], [], "rect", RECT)


def test_a_write_that_waits_for_its_other_axis_is_a_report_from_when_it_landed() -> (
    None
):
    """Their whole reading places them; their latest write is what they reported."""
    tracker = HoldTracker()
    assert tracker.step(0.0, [_reading(0, 0, 1000)], [], "rect", RECT)
    # X alone, 900 mm on at 1.0 s, still waiting for its Y at 1.2 s: the zone
    # tests the whole (0, 1000), and the report is the write, from 1.0 s.
    waiting = Reading(
        0,
        (0, 1000),
        (0, 1000),
        written=((900, 1000), (900, 1000)),
        written_at=1.0,
    )
    assert tracker.step(1.2, [waiting], [], "rect", RECT)
    assert tracker.occupants[0].reports[-1] == (
        1.0,
        (900, 1000),
        (900, 1000),
        (900, 1000),
    )
    assert tracker.occupants[0].last_map == (900, 1000)

    # Lost then: 900 mm/s is walking, 100 mm from the edge. They walked out.
    assert not tracker.step(1.4, [], [], "rect", RECT)


def test_someone_inside_again_ends_the_hold() -> None:
    """The people inside now are the only ones a later emptying accounts for."""
    tracker = _occupied([(0, 1000)])
    assert tracker.step(10.0, [], [], "rect", RECT)
    assert tracker.holding

    assert tracker.step(20.0, [_reading(1, 800, 1000)], [], "rect", RECT)
    assert not tracker.holding
    assert tracker.deadline(60) is None
    # They walk out and are accounted for; the person lost before is gone.
    assert not tracker.step(20.3, [], [_reading(1, 1200, 1000)], "rect", RECT)


@pytest.mark.parametrize(
    ("prev", "raw", "expected"),
    [
        ((500, 1000), (0, 1000), True),
        ((500, 1000), (500, 0), True),
        ((500, 1000), (0, 1200), True),
        ((0, 1000), (0, 1200), False),
        ((500, 0), (700, 0), False),
        (None, (0, 1000), True),
        (None, (500, 1000), False),
        ((500, 1000), (600, 1100), False),
        ((500, 1000), (500, 1000), False),
    ],
    ids=[
        "x-landed-first",
        "y-landed-first",
        "x-zeroed-as-y-moved",
        "x-already-zero",
        "y-already-zero",
        "no-previous-reading",
        "no-previous-reading-off-the-axes",
        "moved",
        "unchanged",
    ],
)
def test_half_vanished_needs_one_coordinate_just_zeroed(prev, raw, expected) -> None:
    """One coordinate is exactly 0, and it was not 0 or unread the reading before."""
    assert half_vanished(prev, raw) is expected


def test_half_vanished_reading_is_carried() -> None:
    """The slot's last good reading stands in for a half-written vanish."""
    tracker = HoldTracker()
    first = _reading(0, 500, 1000)
    other = _reading(1, -300, 800)
    assert tracker.usable([first, other], 10.0) == [first, other]

    # Slot 0's X landed in a turn of its own: (0, 1000) is nobody's position.
    half = _reading(0, 0, 1000)
    carried = dataclasses.replace(first, carried=True)
    assert tracker.usable([half, other], 10.2) == [carried, other]
    # Another slot's write evaluates again before the other half lands, and
    # the half is still nobody's position.
    moved = _reading(1, -350, 800)
    assert tracker.usable([half, moved], 10.4) == [carried, moved]

    # A changed Y means someone is on the x = 0 line after all.
    along = _reading(0, 0, 1100)
    assert tracker.usable([along, moved], 10.6) == [along, moved]


def test_a_half_that_stands_for_a_second_is_someone_on_the_axis() -> None:
    """The same half-vanished reading counts as real once it is a second old."""
    tracker = HoldTracker()
    first = _reading(0, 500, 1000)
    tracker.usable([first], 10.0)
    on_the_line = _reading(0, 0, 1000)
    carried = dataclasses.replace(first, carried=True)

    assert tracker.usable([on_the_line], 10.1) == [carried]
    assert tracker.usable([on_the_line], 11.0) == [carried]
    assert tracker.usable([on_the_line], 11.1) == [on_the_line]


def test_half_an_appearance_is_dropped() -> None:
    """A slot with no good reading has nothing to carry for its first half."""
    tracker = HoldTracker()
    assert tracker.usable([_reading(0, 300, 0)], 10.0) == []
    whole = _reading(0, 300, 2800)
    assert tracker.usable([whole], 10.45) == [whole]


def _evaluate(tracker: HoldTracker, now: float, readings: list[Reading]) -> bool:
    """Run one evaluation of RECT the way presence does, half vanishes and all."""
    inside: list[Reading] = []
    outside: list[Reading] = []
    for reading in tracker.usable(readings, now):
        x, y = reading.map
        within = (
            RECT["x_min"] <= x <= RECT["x_max"] and RECT["y_min"] <= y <= RECT["y_max"]
        )
        (inside if within else outside).append(reading)
    return tracker.step(now, inside, outside, "rect", RECT)


def test_half_a_vanish_moves_nobody_and_the_hold_counts_from_it() -> None:
    """A carried reading keeps the person as they were, and the hold starts at it."""
    tracker = HoldTracker()
    assert _evaluate(tracker, 0.0, [_reading(0, 500, 1000)])

    # X = 0 at 10 s, a turn of its own, and Y = 0 0.45 s later.
    assert _evaluate(tracker, 10.0, [_reading(0, 0, 1000)])
    person = tracker.occupants[0]
    assert (person.last_map, person.last_t) == ((500, 1000), 0.0)
    assert not tracker.holding
    assert _evaluate(tracker, 10.45, [])
    assert tracker.holding
    assert tracker.deadline(60) == pytest.approx(70.0)


def test_a_real_reading_after_a_half_ends_the_carry() -> None:
    """Someone on the x = 0 line after all is lost when they are lost."""
    tracker = HoldTracker()
    assert _evaluate(tracker, 0.0, [_reading(0, 500, 1000)])
    assert _evaluate(tracker, 10.0, [_reading(0, 0, 1000)])
    assert _evaluate(tracker, 10.45, [_reading(0, 0, 1050)])
    assert tracker.occupants[0].last_map == (0, 1050)

    assert _evaluate(tracker, 20.0, [])
    assert tracker.deadline(60) == pytest.approx(80.0)


def test_reset_forgets_everyone() -> None:
    """A dropped hold leaves nothing to account for and no reading to compare."""
    tracker = _occupied([(0, 1000)])
    assert tracker.step(10.0, [], [], "rect", RECT)
    tracker.usable([_reading(0, 500, 1000)], 10.0)

    tracker.reset()

    assert not tracker.holding
    assert tracker.deadline(60) is None
    assert not tracker.step(10.5, [], [], "rect", RECT)
    # No good reading is left to carry for half of a vanish, and none to
    # judge the next reading by: (500, 0) is half of an appearance.
    assert tracker.usable([_reading(0, 500, 0)], 10.5) == []


@pytest.mark.parametrize(
    ("point", "expected"),
    [
        ((0, 1000), 3000),
        ((0, -1000), 3000),
        ((-3000, 0), 1000),
        ((2000, -2000), 4000 - math.hypot(2000, 2000)),
        ((0, 4000), 0),
        ((3000, -3000), 0),
    ],
)
def test_a_ceiling_ld2460_sees_a_circle(point, expected) -> None:
    """Top mount: the view's edge is 4 m from the radar, behind it too."""
    assert coverage_edge_distance_mm(*point, LD2460_TOP_COVERAGE) == pytest.approx(
        expected, abs=1e-6
    )


@pytest.mark.parametrize(
    "point", [(0, 1000), _polar(2000, 75), (0, 6500), (300, -200), _polar(3000, 30)]
)
def test_the_side_coverage_is_the_ld2450_view(point) -> None:
    """The default view, and an LD2460 on a wall, measure as 2.4.2 did."""
    assert coverage_edge_distance_mm(*point, SIDE_COVERAGE) == (
        coverage_edge_distance_mm(*point)
    )


def test_an_ld2460_tracker_keeps_a_reading_on_an_axis_line() -> None:
    """No half-vanish filter: the LD2460 never empties a slot as 0/0."""
    tracker = HoldTracker(zero_axis_vanish=False)
    first = _reading(0, 300, 1000)
    on_axis = _reading(0, 0, 1000)
    assert tracker.usable([first], 10.0) == [first]
    assert tracker.usable([on_axis], 10.2) == [on_axis]
    assert tracker.flag_expiry() is None
    # The LD2450's tracker carries the old reading in its place.
    ld2450 = HoldTracker()
    ld2450.usable([first], 10.0)
    assert ld2450.usable([on_axis], 10.2) == [dataclasses.replace(first, carried=True)]


def test_a_ceiling_ld2460_has_no_cone_edge_to_walk_out_of() -> None:
    """Rule 2 measures the view's edge by the coverage passed in."""
    # Toward the wall view's right edge, far from the zone's and a ceiling's.
    walk = [(-200 + 150 * step, 600) for step in range(8)]
    zone = {"x_min": -3000, "x_max": 3000, "y_min": -3000, "y_max": 3000}

    def held(coverage) -> bool:
        tracker = HoldTracker(zero_axis_vanish=False)
        for index, point in enumerate(walk):
            tracker.step(index * STEP_S, [_reading(0, *point)], [], "rect", zone)
        return tracker.step(len(walk) * STEP_S, [], [], "rect", zone, coverage=coverage)

    assert held(SIDE_COVERAGE) is False
    assert held(LD2460_TOP_COVERAGE) is True


@pytest.mark.parametrize(("height_mm", "held"), [(2000, False), (2700, True)])
def test_a_low_ceiling_brings_the_circles_edge_in(height_mm, held) -> None:
    """At 2 m the edge is 3464 mm out, so leaving from 3.3 m is leaving."""
    # Just seen counts as moving, from that spot.
    zone = {"x_min": -6000, "x_max": 6000, "y_min": -6000, "y_max": 6000}
    coverage = Coverage(ceiling_radius_mm(height_mm), 180.0)
    tracker = HoldTracker(zero_axis_vanish=False)
    tracker.step(0.0, [_reading(0, 0, 3300)], [], "rect", zone)
    assert tracker.step(STEP_S, [], [], "rect", zone, coverage=coverage) is held


def _floor_reading(slot: int, floor: tuple[float, float], dz: float) -> Reading:
    """Return a High LD2450 reading: raw y is sqrt(Y^2 + dz^2)."""
    raw = (floor[0], math.hypot(floor[1], dz))
    return Reading(slot, raw, floor, floor=floor)


def test_a_high_mount_releases_someone_walking_under_its_view() -> None:
    """The footprint's near edge, measured on the floor, is an exit."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "high"})
    footprint = mounts.coverage_for(geom)
    # Toward the radar: near edge 560 mm, last seen 750.
    walk = [(0, 1800 - 150 * step) for step in range(8)]
    zone = {"x_min": -3000, "x_max": 3000, "y_min": -3000, "y_max": 5000}

    def held(coverage, *, floor: bool) -> bool:
        tracker = HoldTracker()
        for index, point in enumerate(walk):
            reading = _floor_reading(0, point, 1200)
            if not floor:
                reading = dataclasses.replace(reading, floor=None)
            tracker.step(index * STEP_S, [reading], [], "rect", zone)
        return tracker.step(len(walk) * STEP_S, [], [], "rect", zone, coverage=coverage)

    assert held(footprint, floor=True) is False
    # Raw y keeps them a meter inside the view.
    assert held(footprint, floor=False) is True
    # As a wall mount, raw in the cone, they hold.
    assert held(SIDE_COVERAGE, floor=False) is True


@pytest.mark.parametrize(("point", "held"), [((2900, 600), False), ((1500, 600), True)])
def test_a_ceiling_strip_ends_along_the_wall(point, held) -> None:
    """2.7 m up, the strip reaches 2.94 m either way along the wall."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "ceiling"})
    zone = {"x_min": -6000, "x_max": 6000, "y_min": -6000, "y_max": 6000}
    tracker = HoldTracker()
    # Just seen counts as moving, from that spot.
    tracker.step(0.0, [_floor_reading(0, point, 1700)], [], "rect", zone)
    coverage = mounts.coverage_for(geom)
    assert tracker.step(STEP_S, [], [], "rect", zone, coverage=coverage) is held


@pytest.mark.parametrize("flip", [False, True])
def test_someone_under_a_ceiling_ld2450_is_held(flip) -> None:
    """The wall line is no exit: right under the radar is mid view."""
    geom = mounts.mount_geometry(
        "ld2450", None, {"mount": "ceiling", "flip_room_side": flip}
    )
    zone = {"x_min": -6000, "x_max": 6000, "y_min": -6000, "y_max": 6000}
    tracker = HoldTracker()
    # Raw y under dz: floor Y is 0, on the wall line.
    under = (0.0, -0.0 if flip else 0.0)
    tracker.step(0.0, [Reading(0, (0, 1500), under, floor=under)], [], "rect", zone)
    coverage = mounts.coverage_for(geom)
    assert coverage_edge_distance_mm(*under, coverage) == pytest.approx(1190.4, abs=1)
    assert tracker.step(STEP_S, [], [], "rect", zone, coverage=coverage) is True


def test_a_footprint_with_too_few_points_is_no_view() -> None:
    """A degenerate outline measures 0, like a point outside."""
    assert coverage_edge_distance_mm(0, 100, Footprint(0, 0, ((0, 0), (1, 1)))) == 0


def _ceiling_wobble(geom: mounts.MountGeometry) -> list[Reading]:
    """Return a still person under the radar: raw y wobbles 20 mm."""
    readings = []
    for index in range(7):
        raw = (0.0, 1720.0 if index % 2 else 1700.0)
        floor = mounts.floor_point(geom, *raw)
        readings.append(Reading(0, raw, floor, floor=floor))
    return readings


def _held_after(readings: list[Reading], shape: str, zone: dict, coverage) -> bool:
    tracker = HoldTracker()
    for index, reading in enumerate(readings):
        assert tracker.step(float(index), [reading], [], shape, zone)
    return tracker.step(float(len(readings)), [], [], shape, zone, coverage=coverage)


def test_jitter_under_a_ceiling_ld2450_is_no_walk_out() -> None:
    """Floor Y swings 0 to 262 mm on 20 mm of raw jitter: still held."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "ceiling"})
    readings = _ceiling_wobble(geom)
    assert readings[-1].floor == (0.0, 0.0)
    zone = {"x_min": -2000, "x_max": 2000, "y_min": -2000, "y_max": 2500}
    assert _held_after(readings, "rect", zone, mounts.coverage_for(geom)) is True


@pytest.mark.parametrize("flip", [False, True])
def test_jitter_under_a_ceiling_ld2450_holds_its_coverage_zone(flip) -> None:
    """The coverage zone's wall side is no exit for someone sitting there."""
    geom = mounts.mount_geometry(
        "ld2450", None, {"mount": "ceiling", "flip_room_side": flip}
    )
    zone = {
        "points": [
            {"x": round(x), "y": round(y)}
            for x, y in mounts.coverage_zone_outline(geom)
        ]
    }
    readings = _ceiling_wobble(geom)
    assert _held_after(readings, "polygon", zone, mounts.coverage_for(geom)) is True


def test_a_way_on_past_the_wall_line_folds_back_into_view() -> None:
    """A walker heading across the line under the radar stays in view."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "ceiling"})
    coverage = mounts.coverage_for(geom)
    assert coverage_edge_distance_mm(0, -100, coverage) == pytest.approx(
        coverage_edge_distance_mm(0, 100, coverage)
    )
    zone = {"x_min": -3000, "x_max": 3000, "y_min": -3000, "y_max": 3000}
    # Walking toward the line at 600 mm a second.
    walk = [(0, 3000 - 600 * step) for step in range(5)]
    tracker = HoldTracker()
    for index, point in enumerate(walk):
        tracker.step(float(index), [_floor_reading(0, point, 1700)], [], "rect", zone)
    assert tracker.step(5.0, [], [], "rect", zone, coverage=coverage) is True


def test_a_walk_toward_the_line_under_a_ceiling_ld2450_is_held() -> None:
    """Lost heading across the wall line, 50 mm short of it: no exit."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "ceiling"})
    zone = {"x_min": -3000, "x_max": 3000, "y_min": -3000, "y_max": 3000}
    walk = [(100, 1100 - 150 * step) for step in range(8)]
    tracker = HoldTracker()
    for index, point in enumerate(walk):
        reading = _floor_reading(0, point, 1700)
        tracker.step(index * STEP_S, [reading], [], "rect", zone)
    coverage = mounts.coverage_for(geom)
    assert tracker.step(len(walk) * STEP_S, [], [], "rect", zone, coverage=coverage)


# A zone on the far side of a ceiling LD2450 only: Y -1150 to -50.
FAR_SIDE = {"x_min": -1000, "x_max": 1000, "y_min": -1150, "y_max": -50}


def _mirror(x: float, y: float) -> tuple[float, float]:
    """Return a ceiling LD2450's twin of a map point, rotation 0."""
    return x, -y


def test_a_reading_is_at_one_place_or_at_both_sides() -> None:
    """Only a ceiling LD2450's reading carries a twin."""
    assert Reading(0, (0, 2000), (0, 1054)).places == ((0, 1054),)
    both = Reading(0, (0, 2000), (0, 1054), twin=(0, -1054))
    assert both.places == ((0, 1054), (0, -1054))


@pytest.mark.parametrize(
    "case",
    [
        # Only the twin is inside: its edge counts.
        ("rect", FAR_SIDE, (0, 600), 550),
        ("rect", FAR_SIDE, (0, -600), 550),
        ("rect", FAR_SIDE, (950, 600), 50),
        # Both inside: as deep as the deeper one.
        ("rect", {**FAR_SIDE, "y_min": -500, "y_max": 2000}, (0, 100), 600),
        ("rect", {**FAR_SIDE, "y_min": -2000, "y_max": 2000}, (0, 1900), 100),
        # Neither inside: outside, by the signed rect distance.
        ("rect", FAR_SIDE, (0, 1300), -1350),
        ("ellipse", {"cx": 0, "cy": -600, "rx": 800, "ry": 400}, (0, 500), 300),
    ],
)
def test_folded_edge_distance(case) -> None:
    """Either place inside the zone puts the person in it."""
    shape, data, point, expected = case
    twin = _mirror(*point)
    assert folded_edge_distance_mm(shape, data, point, twin) == pytest.approx(expected)
    assert folded_edge_distance_mm(shape, data, twin, point) == pytest.approx(expected)


def test_folded_edge_distance_of_a_polygon() -> None:
    """A polygon's distance has no sign, so inside is tested by its corners."""
    triangle = {
        "points": [
            {"x": -1000, "y": -100},
            {"x": 1000, "y": -100},
            {"x": 0, "y": -2100},
        ]
    }
    # The twin (0, -600) is 500 mm inside the flat side; (0, 600) is 700 out.
    assert folded_edge_distance_mm("polygon", triangle, (0, 600), (0, -600)) == (
        pytest.approx(500)
    )
    assert edge_distance_mm("polygon", triangle, 0, -600) == pytest.approx(500)
    assert edge_distance_mm("polygon", triangle, 0, 600) == pytest.approx(700)
    # Neither inside: the nearer edge.
    assert folded_edge_distance_mm("polygon", triangle, (0, 50), (0, -50)) == (
        pytest.approx(50)
    )
    # A shape that cannot be measured is never walked out of.
    assert folded_edge_distance_mm("polygon", {}, (0, 600), (0, -600)) == math.inf
    assert folded_edge_distance_mm("star", None, (0, 600), (0, -600)) == math.inf


def _ceiling_walk(points: list[tuple[float, float]]) -> HoldTracker:
    """Return a tracker after someone walked `points`, in FAR_SIDE by twin."""
    tracker = HoldTracker()
    for index, point in enumerate(points):
        reading = dataclasses.replace(
            _floor_reading(0, point, 1700), twin=_mirror(*point)
        )
        assert tracker.step(index * STEP_S, [reading], [], "rect", FAR_SIDE)
    return tracker


def test_a_ceiling_walker_deep_in_a_zone_on_the_twins_side_is_held() -> None:
    """Their own side of the map is outside the zone; that is no exit."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "ceiling"})
    coverage = mounts.coverage_for(geom)
    # Along the zone, 550 mm from its long edges, ending at its middle.
    walk = [(-900 + 100 * step, 600) for step in range(8)]
    lost = len(walk) * STEP_S
    tracker = _ceiling_walk(walk)
    assert tracker.step(
        lost, [], [], "rect", FAR_SIDE, coverage=coverage, mirror=_mirror
    )
    # Unfolded, the same walk reads as outside the zone: an exit.
    tracker = _ceiling_walk(walk)
    assert not tracker.step(lost, [], [], "rect", FAR_SIDE, coverage=coverage)


def test_a_ceiling_walker_at_the_edge_of_a_zone_on_the_twins_side_exits() -> None:
    """Lost 50 mm from the zone's end, walking toward it: gone."""
    geom = mounts.mount_geometry("ld2450", None, {"mount": "ceiling"})
    coverage = mounts.coverage_for(geom)
    walk = [(-100 + 150 * step, 600) for step in range(8)]
    tracker = _ceiling_walk(walk)
    assert not tracker.step(
        len(walk) * STEP_S, [], [], "rect", FAR_SIDE, coverage=coverage, mirror=_mirror
    )
