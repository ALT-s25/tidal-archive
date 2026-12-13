"""Generate the equirectangular cloud atlas for Tidal Archive.

Dependencies: numpy, opencv-python, Pillow. Run `python bands.py` for the
4096 x 2048 albedo, or `python bands.py --draft` to test at half resolution.
Coordinates in the flow model use pixels at the full-resolution equator.
No illumination is baked into the map.
"""

import argparse
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


WIDTH, HEIGHT = 4096, 2048
SEED = 36713
ROOT = Path(__file__).resolve().parent

# Cloud-top colors and local eddy intensity from north to south. Narrow ridges
# at transitions make pale, fast-moving jet streams between colored belts.
BELTS = """
0.000 72737a .2
0.064 92918d .44
0.112 b3a795 .61
0.148 a79174 .50
0.164 867e76 .61
0.179 c7b79e .53
0.194 a48b70 .80
0.206 b68c63 .91
0.221 cda980 .80
0.226 e0c8a6 .35
0.229 b28d67 .32
0.242 d5b288 .44
0.247 e8cfa5 .61
0.263 8b715e .85
0.269 b98b61 .90
0.286 97644a .92
0.299 b88a5e .75
0.307 d2b084 .52
0.314 fde2ac .33
0.319 d4b187 .41
0.324 e9c492 .61
0.339 f3ddba .67
0.345 c2b5a3 .85
0.349 8b8c8d .97
0.355 a7a099 1.0
0.367 e3c5a0 .93
0.379 fbe6bf .56
0.384 eaca98 .40
0.389 c49f73 .56
0.393 996c46 .76
0.406 ce8a55 1.0
0.419 a46843 1.1
0.427 7d5240 1.1
0.438 c18b61 .99
0.446 a77654 .96
0.450 e2bb85 .74
0.454 f5d6a5 .65
0.465 f9e7c4 .47
0.475 ebcda1 .30
0.478 ffeabe .22
0.484 f2cb8e .18
0.491 ffdfa1 .18
0.495 ecc38a .23
0.506 fbedc5 .41
0.515 f5ddbb .53
0.523 dac6a3 .52
0.529 af9c89 .77
0.534 81808a .90
0.541 bfa088 .96
0.548 966047 1.0
0.559 ac6640 1.1
0.576 d29762 1.0
0.583 b0774e .9
0.593 d2a177 .8
0.601 f4dbb3 .56
0.614 edd0a2 .65
0.621 dcb284 .65
0.628 f3d6a0 .52
0.636 ecc283 .43
0.641 b1865f .51
0.649 c99d6e .66
0.658 b57e51 .84
0.663 d2a978 .71
0.678 95694f .93
0.688 8d7468 .99
0.701 b89a7c .85
0.708 dac5a3 .60
0.717 e9cb9d .51
0.722 b7946d .40
0.732 cca67c .61
0.741 d29d69 .77
0.747 9c6749 .67
0.769 b99169 .56
0.793 c7ad8f .59
0.804 b79c80 .80
0.817 8b7970 .92
0.829 a08a78 .88
0.842 9d876d .72
0.849 cab08e .64
0.868 af9d87 .55
0.897 a08875 .44
0.946 78787f .45
1.000 5f676e .22
"""


def rgb(color):
    return np.frombuffer(bytes.fromhex(color), dtype=np.uint8).astype(np.float32)


def palette():
    stops = [line.split() for line in BELTS.strip().splitlines()]
    lat = np.array([float(row[0]) for row in stops])
    colors = np.stack([rgb(row[1]) for row in stops])
    strength = np.array([float(row[2]) for row in stops])
    return lat, colors, strength


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def remap(field, x, y, method=cv2.INTER_LINEAR):
    return cv2.remap(field, x, y, interpolation=method, borderMode=cv2.BORDER_WRAP)


class Atmosphere:
    def __init__(self, draft):
        self.rng = np.random.default_rng(SEED)
        self.step = 2 if draft else 1
        self.height, self.width = HEIGHT // self.step, WIDTH // self.step
        u = (np.arange(self.width, dtype=np.float32) + .5) * self.step
        v = (np.arange(self.height, dtype=np.float32) + .5) * self.step
        self.x, self.y = np.meshgrid(u, v)
        self.lat, self.colors, strength = palette()
        self.activity = np.interp(v / HEIGHT, self.lat, strength).astype(np.float32)[:, None]
        self.mixture = np.zeros((self.height, self.width, 4), np.float32)

    def noise(self, sx, sy, x=None, y=None):
        """Random bicubic potential on a longitude-periodic lattice."""
        nx, ny = max(2, round(WIDTH / sx)), max(2, round(HEIGHT / sy))
        lattice = self.rng.standard_normal((ny, nx), dtype=np.float32)
        if x is None:
            x, y = self.x, self.y
        return remap(lattice, x * (nx / WIDTH), y * (ny / HEIGHT), cv2.INTER_CUBIC)

    def advect(self, x, y, radius, aspect, strength, steps):
        """Backtrace through a divergence-free eddy field with midpoint steps.

        Curl of a smooth scalar stream function moves material along contours.
        A slow zonal drift interrupts closed orbits, stretching them into wisps.
        """
        field = self.noise(radius * aspect, radius)
        sigma = max(1., radius * .157 / self.step)
        edge = round(sigma * 4)
        field = cv2.GaussianBlur(
            np.pad(field, ((0, 0), (edge, edge)), mode='wrap'), (0, 0), sigma
        )[:, edge:-edge]
        scale = strength * radius**2 / (steps * self.step)
        dx = cv2.Sobel(field, cv2.CV_32F, 0, 1, scale=scale * aspect / 8)
        dy = cv2.Sobel(field, cv2.CV_32F, 1, 0, scale=-scale * aspect / 8)
        # Differentiate across the longitude seam, never against a mirror.
        dy[:, 0] = (field[:, -1] - field[:, 1]) * (scale * aspect * .5)
        dy[:, -1] = (field[:, -2] - field[:, 0]) * (scale * aspect * .5)
        dx += self.noise(480, radius * 1.5) * (strength * radius * .95 / steps)
        dx *= self.activity
        dy *= self.activity
        for _ in range(steps):
            px, py = x / self.step - .5, y / self.step - .5
            mx = px + (.5 / self.step) * remap(dx, px, py)
            my = py + (.5 / self.step) * remap(dy, px, py)
            x += remap(dx, mx, my)
            y += remap(dy, mx, my)

    def vortex(self, x, y, center, rx, ry, sign, main=False):
        """Trace an elliptic anticyclone with a sheltered, differentially rotating eye."""
        cx, cy = map(float, center)
        margin = 2.7
        i = np.arange(int((cx - rx*margin) / self.step),
                      int((cx + rx*margin) / self.step)) % self.width
        j = np.arange(int((cy - ry*margin) / self.step),
                      int((cy + ry*margin) / self.step))
        region = np.ix_(j, i)
        a = ((x[region] - cx + WIDTH / 2) % WIDTH - WIDTH / 2) / rx
        b = (y[region] - cy) / ry
        # Smaller fluctuations are suppressed inside a coherent storm. Tilt
        # the long axis and retain a little shear so no two spots are alike.
        u = ((self.x[region] - cx + WIDTH / 2) % WIDTH - WIDTH / 2) / rx
        v = (self.y[region] - cy) / ry
        cohesion = .84 if main else self.rng.uniform(.59, .94)
        radius = np.hypot(u, v)
        mix = smooth((2.33 - radius) / .99) * cohesion
        # The unwarped footprint limits interactions when adjacent wakes touch.
        # Without this, a neighboring plume can fold into the patch boundary.
        footprint = smooth((2.57 - radius) / .85)
        a += (u - a) * mix
        b += (v - b) * mix
        b += mix * u * (.082 if main else -.115 * sign)
        r = np.sqrt(a * a + b * b)
        if main:
            # A slightly lopsided eye and a more agitated outer boundary.
            r += .011 * self.noise(61, 44, a * rx, b * ry)
            r += .004 * self.noise(27, 18, a * rx, b * ry)
        turn = (8.6 if main else self.rng.uniform(3.2, 7.1)) * sign / (1 + (r * 1.15) ** 4)
        turn *= smooth((2.18 - r) * 1.8) * footprint
        p = a * np.cos(turn) - b * np.sin(turn)
        q = b * np.cos(turn) + a * np.sin(turn)
        x[region] += (p - ((x[region] - cx + WIDTH/2) % WIDTH - WIDTH/2) / rx) * rx
        y[region] = cy + q * ry
        plume = self.noise(33, 9, p * rx, q * ry)
        vein = self.noise(20, 4, p * rx, q * ry)
        if main:
            # Burnished core, wind collar, thin ammonia-cloud streamers.
            knots = [0., .21, .46, .62, .74, .80, .86, .94, 1., 1.08, 1.21, 1.35]
            hexes = ['9d5232', 'b96a3a', 'cf803d', 'e3964a', 'e8a869', 'b76b38',
                     'a25c38', 'ca8450', 'f5d6a4', 'fff0c0', 'dfb88d', 'ba916c']
            phase = r + .031 * p + .05 * q + .009 * plume + .006 * vein
            alpha = smooth((1.39 - r) * 3.8) * .98
        else:
            knots = [0., .6, .83, 1., 1.26]
            hexes = (['ffeac5', 'f1d4a1', 'caae91', '866951', 'ae8363']
                     if sign > 0 else ['7b6b5d', '8d6852', 'bb9d7d', 'efd5a0', 'e3c9a5'])
            phase = r + .07 * plume + .04 * vein
            alpha = smooth((1.3 - r) * 2.1) * self.rng.uniform(.21, .78)
        alpha *= footprint
        gradient = np.stack([rgb(c) for c in hexes])
        layer = self.mixture[region]
        for k in range(3):
            color = np.interp(phase, knots, gradient[:, k]) + 6 * plume + 4 * vein
            layer[:, :, k] = layer[:, :, k] * (1 - alpha) + color * alpha
        layer[:, :, 3] += (1 - layer[:, :, 3]) * alpha
        self.mixture[region] = layer

    def storms(self, x, y):
        main = np.array([WIDTH * .48, HEIGHT * .57])
        self.vortex(x, y, main, 197, 97, 1, True)
        # Short trains of oval storms running along shearing belt interfaces.
        for latitude, count, scale in [
            (.207, 7, .71), (.289, 8, .72), (.35, 6, .89), (.419, 7, 1.02),
            (.445, 4, .65), (.54, 6, .76), (.59, 9, .81), (.624, 9, .77),
            (.67, 7, 1.04), (.739, 8, .8), (.812, 5, .73)
        ]:
            for k in range(count):
                cx = (k + self.rng.uniform(.12, .88)) * WIDTH / count
                cy = (latitude + self.rng.uniform(-.017, .017)) * HEIGHT
                if abs(cx - main[0]) < 365 and abs(cy - main[1]) < 170:
                    continue
                r = scale * (17 + 48 * self.rng.random()**2.25)
                self.vortex(x, y, (cx, cy), r, r * self.rng.uniform(.36, .73),
                            1 if self.rng.random() < .71 else -1)

    def render(self):
        x, y = self.x.copy(), self.y.copy()
        self.advect(x, y, 4.5, 4.5, .174, 3)
        self.advect(x, y, 11, 3.5, .22, 4)
        self.advect(x, y, 25, 3.9, .168, 5)
        haze = self.noise(251, 2.7, x, y) * 2.8 + self.noise(155, 6.3, x, y) * 4.2
        haze += 1.8 * self.noise(157, 1.8, self.x, self.y)
        self.storms(x, y)
        self.advect(x, y, 45, 4.7, .135, 5)
        y += self.activity * (self.noise(217, 65, x, y)*5 + self.noise(410, 123, x, y)*6)
        x += self.noise(715, 39, x, y) * 62

        # Filament noise is sampled along the traced cloud streamlines. Faint
        # granulation added afterwards restores the finest convective details.
        streaks = (self.noise(293, 12, x, y) * 7 + self.noise(145, 5, x, y) * 5
                   + self.noise(69, 2.4, x, y) * 4 + self.noise(29, 1.2, x, y) * 3)
        cloud = self.noise(161, 22, x, y) * .78 + self.noise(47, 9, x, y) * .38
        cloud += self.noise(18, 4, x, y) * .28
        flecks = smooth((cloud - .62) * .94) * self.activity
        detail = streaks + cloud * 9 + haze
        detail *= 1 - .52 * self.mixture[:, :, 3]
        detail += self.noise(7, 2.6) * 2.32 + self.noise(2.8, 1.4) * 2.1
        # Slightly translucent white clouds fly above the deeper, darker belts.
        wisps = self.noise(105, 6.5, x, y) + .39 * self.noise(29, 2.2, x, y)
        flecks += .53 * smooth((wisps - 1.09) * 1.34)
        flecks *= 1 - .64 * self.mixture[:, :, 3]
        pole = smooth(np.minimum(self.y, HEIGHT - self.y) / 201)
        out = np.empty((self.height, self.width, 3), np.uint8)
        for k in range(3):
            channel = np.interp(y / HEIGHT, self.lat, self.colors[:, k]).astype(np.float32)
            channel *= 1 - self.mixture[:, :, 3]
            channel += self.mixture[:, :, k] + detail
            channel += (np.array([256, 241, 215], np.float32)[k] - channel) * flecks * .47
            mean = channel.mean(axis=1, keepdims=True)
            channel = mean + pole * (channel - mean)
            out[:, :, k] = np.clip(channel, 0, 255).astype(np.uint8)
        return Image.fromarray(out)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--draft', action='store_true')
    args = parser.parse_args()
    start = time.perf_counter()
    result = Atmosphere(args.draft).render()
    result.save(ROOT / ('bands-draft.png' if args.draft else 'bands.png'))
    result.resize((1600, 800), Image.Resampling.LANCZOS).save(ROOT / 'bands-preview.jpg', quality=95)
    print(f'Exported {result.size} in {time.perf_counter()-start:.2f}s.')
