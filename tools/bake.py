"""Build all five textures from scratch. Pass a directory to compare a new bake."""

import argparse
from pathlib import Path

from PIL import Image

import fields
from bands import Atmosphere
from clouds import make_map


def bake(target):
    target.mkdir(parents=True, exist_ok=True)
    fields.ROOT = target
    print("1/4  Elevation and fissures", flush=True)
    fields.terrain()
    print("2/4  Star field and dust", flush=True)
    fields.sky()
    print("3/4  Ocean planet weather", flush=True)
    Image.fromarray(make_map()).save(target / "clouds.webp", quality=91, method=5)
    print("4/4  Gas giant belts", flush=True)
    Atmosphere(False).render().save(target / "bands.webp", quality=91, method=5)
    print("Textures saved to", target.resolve())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", nargs="?", type=Path, default=fields.ROOT)
    bake(parser.parse_args().target)
