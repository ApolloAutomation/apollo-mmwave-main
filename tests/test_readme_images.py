"""
The README's images stay as the published releases showed them.

HACS and the Marketplace show the README of the release, and that README
loads its images from main (raw.githubusercontent.com/.../main/docs/images/).
A file re-rendered in place on main therefore shows readers of an older
release features their version does not have, so a new render gets a new
name and the README of the next release links that name instead.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
README = REPO_ROOT / "README.md"
IMAGES_DIR = REPO_ROOT / "docs" / "images"
IMAGE_URL = re.compile(
    r"https://raw\.githubusercontent\.com/ApolloAutomation/apollo-mmwave-main/"
    r"([^/)\s]+)/docs/images/([^)\s]+)"
)

# Every image the README of a published release (2.2.6, 2.2.7, 2.3.0, 2.4.0,
# 2.4.1, 2.4.2, 2.5.0 and 2.7.0) links, with the SHA-256 of the file as those
# releases were tagged.
# The pull request that makes a release adds the images its README links that
# are not here yet.
PUBLISHED_IMAGES = {
    "apollo-mmwave-calibrate.gif": (
        "f64abc2629ceefd56ec0979757ebc842a58c112155b0f685cb893e008ba4d31a"
    ),
    "apollo-mmwave-gate-energy.gif": (
        "3a684039108cbd5288012d3279faf83cf6f3e9c7b2f6468423e17d8e51217201"
    ),
    "apollo-mmwave-zone-map.png": (
        "1604951e49fa7bd69d0fe8dbd49d48fa1329d64c3426df65c378449bacef306a"
    ),
    # 2.4.0
    "apollo-mmwave-gate-energy-2.4.0.gif": (
        "d876b6086a657ab13bd02345fc6d71e7091e16e68c7fa72ae368f96170e2420f"
    ),
    "apollo-mmwave-radar-setup.png": (
        "f2ce3d022bf4bcff1d9f11ab98581de141e8e06b90b33a09fcaf6905ccb8987c"
    ),
    "apollo-mmwave-slider-lock.gif": (
        "08a098efea9a9260eb232f39b7e1fb2449c5d7c100c5367f7b319efbf25e17dc"
    ),
    "apollo-mmwave-zone-map-expand-2.4.0.gif": (
        "f76fedcc3c141034e1c3187abcb6d5727b99272c699e19709e873055c60ee9ba"
    ),
    "apollo-mmwave-zone-map-live-2.4.0.gif": (
        "0783cbaf13cfd0fbd3f7f1d4929a7b0bd2002b00ee5dda0c6f9246f2be3f122b"
    ),
    "apollo-mmwave-zone-map-zones-2.4.0.png": (
        "d281837e4ef329de72d6966b87027b7741bc142c3e288d52e2d79eb249b799fe"
    ),
    # 2.4.1
    "apollo-mmwave-zone-map-expand-2.4.1.gif": (
        "177ab338581dad8a43eae8c483e6bfe97e66e9d22b89fdb0654acbeeed9490b4"
    ),
    "apollo-mmwave-zone-map-redraw-2.4.1.gif": (
        "686b895230f19ef12155d4114ea32b3974a7d8dfbeea19baf0b2a14c2cef5b5d"
    ),
    "apollo-mmwave-zone-map-zones-2.4.1.png": (
        "d286a555c9de79fcb2848940d845e91a9457ac9feb77d13d650cbf4d38874151"
    ),
    # 2.4.2
    "apollo-mmwave-zone-map-expand-2.4.2.gif": (
        "f3e05a80bdf5459ed483f92675c6f15755d2624b6f01fd77a39914a4c40158de"
    ),
    "apollo-mmwave-zone-map-live-2.4.2.gif": (
        "d40ef2c875d102b6a7fd06ad726198a365cac0773536040ef254719e2102b318"
    ),
    "apollo-mmwave-zone-map-redraw-2.4.2.gif": (
        "191cc9050c400925280c8811ccce65a4038a224f370f0261494f24252501a1f3"
    ),
    "apollo-mmwave-zone-map-zones-2.4.2.png": (
        "a54015d3add458436f416ccc3f1cc56c94efc4042855801375b7c2db01d68b5c"
    ),
    "apollo-mmwave-zone-map-live-2.4.2b.gif": (
        "837b6415cb2d05ce370aca6914ad1321d87ff904308867225d4e7425069d3ee5"
    ),
    # 2.5.0
    "apollo-mmwave-ld2460-ceiling-2.5.0.gif": (
        "2a6dfb19ce3c187226fe48dd840dc545c3c14e1f425362766e22e56a27f65390"
    ),
    "apollo-mmwave-zone-map-ceiling-2.5.0.gif": (
        "24ee1ec401088dd24e6cf63e020f46c03a5fb245cf3abe82d3026e4ecfe6d144"
    ),
    "apollo-mmwave-zone-map-mounts-2.5.0.png": (
        "c940db82450310128aa9937c9012b64c76c0767266ffd8c17013c619cbfa90b3"
    ),
    # 2.7.0
    "apollo-mmwave-zone-map-ceiling-2.7.0.png": (
        "d7263ff649bcf6438fbc55c361fcf3fec8469cef9eff4be93fff3821f6ed9b55"
    ),
}

# 2.4.2 gave the map's mode menu the Shapes icon in place of ✎.
SHAPES_BUTTON_RELEASE = (2, 4, 2)
# A letter after the release marks a later render, such as 2.4.2b.
ZONE_MAP_IMAGE = re.compile(
    r"apollo-mmwave-zone-map-[a-z-]+-(\d+)\.(\d+)\.(\d+)[a-z]?\."
)


@pytest.mark.parametrize(("name", "digest"), sorted(PUBLISHED_IMAGES.items()))
def test_published_readme_images_are_unchanged(name: str, digest: str) -> None:
    """A file a published README shows keeps the content it was released with."""
    path = IMAGES_DIR / name
    assert path.is_file(), f"{name} is gone, and a published README links it"
    assert hashlib.sha256(path.read_bytes()).hexdigest() == digest, (
        f"{name} changed since its release: put the new render under a new name"
    )


def test_readme_images_load_from_main_and_exist() -> None:
    """Each image the README links is on main under docs/images."""
    links = IMAGE_URL.findall(README.read_text(encoding="utf-8"))
    assert links, "README.md links no images under docs/images"
    for ref, name in links:
        assert ref == "main", f"{name} loads from {ref}, not main"
        assert (IMAGES_DIR / name).is_file(), f"README.md links missing {name}"


def test_readme_zone_map_images_show_the_shapes_button() -> None:
    """The README's zone map images are renders from 2.4.2 on."""
    names = [name for _, name in IMAGE_URL.findall(README.read_text(encoding="utf-8"))]
    zone_map = [name for name in names if name.startswith("apollo-mmwave-zone-map")]
    assert zone_map, "README.md links no zone map images"
    for name in zone_map:
        match = ZONE_MAP_IMAGE.fullmatch(name.rsplit(".", 1)[0] + ".")
        assert match, f"{name} has no release in its name"
        release = tuple(int(part) for part in match.groups())
        assert release >= SHAPES_BUTTON_RELEASE, (
            f"{name} shows ✎ as the mode menu: link a 2.4.2 or later render"
        )
