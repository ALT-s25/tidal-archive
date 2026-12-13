"""Bake spherical relief, faults, and a deep-sky dust plate. The renderer does all lighting."""
from pathlib import Path
import numpy as np
import cv2
from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / "assets"
RNG = np.random.default_rng(671922)


def noise(w, h, freq, ratio=1.0):
    """Periodic bicubic value noise, one random sample per cell."""
    nx, ny = int(freq), max(2, int(round(freq * h / w * ratio)))
    grid = RNG.standard_normal((ny, nx), dtype=np.float32)
    grid = np.pad(grid, 2, mode="wrap")
    padded = cv2.resize(grid, (0, 0), fx=w / nx, fy=h / ny, interpolation=cv2.INTER_CUBIC)
    i, j = round(2 * w / nx), round(2 * h / ny)
    return padded[j:j+h, i:i+w].copy()


def remap(field, x, y):
    return cv2.remap(field, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


def fbm(w, h, low, high, gain=.6, ratio=1):
    field = np.zeros((h, w), np.float32)
    for octave in range(low, high):
        field += noise(w, h, 2**octave, ratio) * gain**(octave-low)
    return field


def save(name, values, **options):
    pixels = np.uint8(np.clip(values, 0, 1) * 255 + .5)
    Image.fromarray(pixels).save(ROOT / name, **options)


def terrain():
    w, h = 4096, 2048
    y, x = np.indices((h, w), np.float32)
    a = x + 106 * fbm(w, h, 3, 11, .54)
    b = y + 76 * fbm(w, h, 3, 11, .51)
    plates = remap(fbm(w, h, 3, 9, .627), a, b)
    ridges = np.zeros_like(x)
    for k in range(5, 12):
        fold = remap(noise(w, h, 2**k), a, b)
        ridges += (1 - np.abs(fold)) * .62**(k-5)
    crags = fbm(w, h, 7, 13, .73)
    relief = .448 + .112*plates + .055*(ridges-.69) + .027*crags
    save("relief.webp", relief, quality=91, method=5)
    # Fine bands of parallel fractures, interrupted by pockets of open magma.
    a = x + 115*fbm(w, h, 3, 12, .48)
    b = y + 85*fbm(w, h, 3, 12, .5)
    veins = np.abs(remap(fbm(w, h, 3, 7), a, b))
    tributary = np.abs(remap(fbm(w, h, 5, 9), b*2, a*.5))
    fissures = np.exp(-veins*12) + .65*np.exp(-tributary*23)
    heat = .8*fbm(w, h, 3, 10, .59) + .3*crags
    fissures *= np.clip(1+heat, .04, 1.7)
    fissures += np.maximum(0, (heat-.93)*.63)
    save("faults.webp", fissures, quality=97, method=5)


def sky():
    w, h = 3072, 1728
    y, x = np.indices((h, w), np.float32)
    a = x + 72*fbm(w, h, 3, 11, .54)
    b = y + 105*fbm(w, h, 3, 11, .52)
    detail = remap(fbm(w, h, 4, 12, .71), a, b)
    lanes = remap(fbm(w, h, 3, 12, .68), a, b)
    u, v = x/w, y/h
    track = v - .91 + u*.71 + .08*np.sin(u*8)
    mask = np.exp(-np.square(track/.21))
    dust = np.exp(-np.abs(lanes+.23*detail)*2.2)
    sdf = np.abs(track + .048*lanes + .023*detail)
    city = np.exp(-sdf*6.2) * (.66+.21*detail)
    cloud = np.clip(city+.19*(mask*detail) - .1*dust, 0, 2)
    cloud *= np.clip((u-.14)*1.75, .05, 1)
    cloud += .05*np.maximum(detail+.5, 0)
    dark = np.exp(-np.abs(track+lanes*.069)*18)
    cloud *= 1-.63*dark
    density = .035 + .48*cloud
    for n, sigma, power in [(110000, .44, .14), (15500, .68, .33), (1400, 1., .83)]:
        ys, xs = RNG.integers(0,h,n), RNG.integers(0,w,n)
        star = np.zeros_like(x)
        star[ys,xs] = RNG.random(n)**2 * (1.3*mask[ys,xs]+.4)*power
        density += cv2.GaussianBlur(star, (9,9), sigma) * (sigma*3)
    save("dust.webp", density, quality=95, method=5)


if __name__ == "__main__":
    terrain()
    sky()

