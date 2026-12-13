"""Generate a seamless 2:1 cloud opacity map on a unit sphere.

Install the dependencies with `python -m pip install numpy opencv-python pillow`
and run `python clouds.py` to write clouds.png alongside this file.

The coordinates are equirectangular, north up. Load the grayscale density
as linear data, repeat horizontally and clamp vertically. Both the lighting
and the cloud shadows belong in the planet shader.
"""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent
SEED = 714223

# Longitude, latitude, storm radius in degrees, winding, tropical core.
# Storms in the two hemispheres rotate in opposite directions.
VORTICES = [
    (24, 21, 14.7, 7.9, 1.0),
    (86, -27, 10, 8.43, .84),
    (-78, -19, 9, 9.6, .91),
    (-130, 33, 12, 8, .38),
    (151, 15, 6, 11, .74),
    (-23, 42, 19, 6, .1),
    (-52, -47, 13, 7, 0),
    (-149, -37, 21, 6, 0),
    (-66, 62, 14, 5, 0),
    (8, -39, 15, 7, 0),
    (56, 56, 13, 8, 0),
    (144, -54, 16, 8, 0),
    (124, 48, 16, 6, 0),
    (35, -61, 12, 7, 0),
]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(p):
    x, y, z = p
    r = 1 / np.sqrt(x*x + y*y + z*z)
    return x*r, y*r, z*r


def sphere(w):
    # Texel centres. Neither pole nor the longitude seam is sampled twice.
    u = (np.arange(w, dtype=np.float32) + .5) * (2*np.pi/w) - np.pi
    v = (w*.25 - np.arange(w//2, dtype=np.float32) - .5) * (2*np.pi/w)
    return (np.cos(v)[:, None]*np.cos(u),
            np.cos(v)[:, None]*np.sin(u),
            np.broadcast_to(np.sin(v)[:, None], (len(v), w)).copy())


def noise(p, scale, seed):
    """Blend three decorrelated cubic noise planes in Cartesian space.

    Weight by the local surface normal, so no octaves stretch near a pole.
    The sum of the squared weights is one, preserving contrast on diagonals.
    """
    rng = np.random.default_rng(SEED + seed)
    x, y, z = p
    i, j, k = (v*scale + 256 for v in p)

    def sample(a, b):
        src = rng.standard_normal((512, 512), dtype=np.float32)
        return cv2.remap(src, a, b, cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)

    return (x * sample(j, k) + y * sample(k, i) + z * sample(i, j)) * 1.16


def warp(p, scale, amount, seed):
    return unit(tuple(v + amount * noise(p, scale, seed+i) for i, v in enumerate(p)))


def weather(p):
    """Transport the sampling positions through local vortices on the sphere.

    Stretching the irregular noise produces the spiral arms. A rotation
    about each storm axis works across the antimeridian and near the poles.
    """
    p = tuple(v.copy() for v in p)
    cyclone, eye, cap = np.zeros((3, *p[0].shape), dtype=np.float32)
    drift = .061 * noise(p, 5.6, 91) + .018 * noise(p, 23, 92)
    for lon, lat, width, speed, strength in VORTICES:
        a, b, radius = np.radians([lon, lat, width]).astype(np.float32)
        axis = np.cos(a)*np.cos(b), np.sin(a)*np.cos(b), np.sin(b)
        dot = p[0]*axis[0] + p[1]*axis[1] + p[2]*axis[2]
        mask = dot > np.cos(radius*2.55)
        d = dot[mask]
        r = np.sqrt(np.maximum(0, 2 - 2*d)) / radius
        # The core has a stronger radial pressure gradient. At larger radii,
        # distort the circulation to get irregular, rain-bearing outflow arms.
        corrected = r + drift[mask] * smooth(.18, 1.24, r)
        turn = np.exp(-(1.69 + .51*strength)*corrected)
        angle = np.sign(b)*speed*(1+.125*strength)*turn*smooth(2.21, 1.32, r)
        s = np.sin(angle)
        c = np.cos(angle)
        # Rodrigues' rotation formula, evaluated just inside this weather system.
        x, y, z = (v[mask] for v in p)
        px, py, pz = axis
        q = (1-c)*d
        p[0][mask] = x*c + s*(py*z - pz*y) + q*px
        p[1][mask] = y*c + s*(pz*x - px*z) + q*py
        p[2][mask] = z*c + s*(px*y - py*x) + q*pz
        if strength > 0:
            cyclone[mask] += strength * smooth(1.53, .23, r)
            cap[mask] += strength * smooth(.46, .108, r)
            eye[mask] += strength * smooth(.078, .035, r)
    return p, cyclone, eye, cap


def soften(image, sigma):
    # Diffuse sub-pixel filaments. Longitudes wrap around the two edges, and
    # latitudes crossing a pole come back down the opposite meridian.
    r = int(np.ceil(3*sigma))
    top = np.roll(image[:r][::-1], image.shape[1]//2, axis=1)
    bot = np.roll(image[-r:][::-1], image.shape[1]//2, axis=1)
    a = np.vstack([top, image, bot])
    a = np.pad(a, ((0, 0), (r, r)), mode="wrap")
    k = 2*r + 1
    return cv2.GaussianBlur(a, (k, k), sigma)[r:-r, r:-r]


def make_map(width=4096):
    """Return an 8-bit opacity field with north at row zero."""
    if width < 2 or width % 2:
        raise ValueError("Expected a positive even texture width")
    surface = sphere(width)
    # Small detrainment eddies roughen the edges even in heavily sheared areas.
    p = warp(surface, 180, .00061, 10)
    p = warp(p, 68, .00165, 20)
    p = warp(p, 22, .0032, 30)
    p, spiral, eye, cap = weather(p)
    flow = warp(p, 49, .00317, 32)
    x, y, z = flow
    # A meandering jet stream stretches mid-latitude fronts eastwards.
    jet = z + .052*noise(p, 3.3, 42)
    a = .195*np.sin(8.7*jet + .28) + .053*np.cos(28*jet)
    p = x*np.cos(a) - y*np.sin(a), y*np.cos(a) + x*np.sin(a), z
    del x, y, z, a, jet
    # A thin layer of wind-streaked cirrus above the main cloud decks.
    cirrus = noise(p, 10.7, 97) + .64*noise(p, 24, 96)
    cirrus += .53*noise(p, 58, 98) + .4*noise(p, 121, 99)
    p = warp(p, 5.37, .053, 50)
    p = warp(p, 14.1, .018, 60)
    # Large moisture gradients, frontal cloud decks and fine-grained cumulus.
    climate = .32*noise(surface, 4.3, 71)
    mass = .38*noise(p, 6.35, 72) + .32*noise(p, 13.5, 73)
    mass += .191*noise(p, 26, 74) + .111*noise(p, 56, 75) + .082*noise(p, 117, 76)
    mass += .23*noise(flow, 19, 66) + .16*noise(flow, 47, 67)
    del p, flow
    mass += .19*noise(surface, 21, 68)
    small = .6*noise(surface, 69, 81) + .48*noise(surface, 133, 82)
    small += .38*noise(surface, 240, 83) + .31*noise(surface, 454, 84)
    mass += climate + .27*small
    del climate, surface
    # Densify the cyclone core before compositing the high-altitude layer.
    mass = mass*(1-.26*spiral) + spiral*.81
    mass = mass*(1-.58*cap) + cap*1.76
    opacity = smooth(.125, 1.72, mass)**.89
    high = .58*smooth(1.12, 3.53, cirrus + .85*mass + spiral)
    opacity += (1-opacity)*high
    opacity = .61*opacity + .39*soften(opacity, width/2070)
    opacity *= .77 + .23*smooth(-1.5, 1.5, small)
    opacity *= 1-smooth(.07, .97, eye)
    return np.uint8(np.clip(opacity*279 - 2, 0, 255))


if __name__ == "__main__":
    Image.fromarray(make_map()).save(ROOT / "clouds.png")
