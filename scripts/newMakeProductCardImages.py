"""Builds the display copies of the front photographs used on cards. The photographs themselves are only read.

Every copy is a wide canvas with the jar at one apparent size, centred, standing on one baseline, so a
card can fill its frame by height: only background is ever cut off at the sides.

usage: python3 -I scripts/newMakeProductCardImages.py [folder of earlier catalogue pictures, for products with no photo]
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

PHOTOS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'products', 'pickles')
OUT = os.path.join(PHOTOS, 'cards')
ASPECT = 1.6          # width / height; no product card is wider than this
BASELINE = 0.945      # where every jar stands
AREA = 0.722          # sqrt(jar width * jar height), as a share of the canvas height

# Jar bounds measured on the photographs, in percent: left, right, top, bottom. One entry per kind of framing.
SQUARE = (12.2, 87.0, 1.3, 97.5)
PANEL = (6.0, 95.0, 2.0, 98.0)          # the tall halves cut from side-by-side pictures
BOUNDS = {
    'amla-heritage': (17.5, 82.0, 3.5, 95.0),
    'andhra-avakaya': (18.0, 82.0, 3.5, 95.0),
    'andhra-tomato': (13.8, 86.0, 2.0, 98.0),
    'beetroot': (13.8, 86.0, 2.0, 98.0),
}
def extend(img, cw, ch, x, y):
    """Puts img at (x, y) on a cw x ch canvas, over a smooth backdrop of its own edge colours."""
    a = np.asarray(img)
    left, top = max(x, 0), max(y, 0)
    a = a[max(-y, 0):max(-y, 0) + ch - top, max(-x, 0):max(-x, 0) + cw - left]
    h, w = a.shape[:2]
    # One colour per row from each outer edge (never the middle, where the jar is), blended across the canvas.
    strip = max(2, w // 25)
    sides = []
    for part in (a[:, :strip], a[:, -strip:]):
        rows = np.median(part, axis=1)
        rows = np.concatenate([np.repeat(rows[:1], top, 0), rows, np.repeat(rows[-1:], ch - top - h, 0)])
        col = Image.fromarray(rows[:, None, :].astype('uint8')).resize((64, ch))
        sides.append(np.asarray(col.filter(ImageFilter.GaussianBlur(ch / 14)), dtype=float)[:, 32])
    t = np.clip((np.arange(cw) - left) / max(w, 1), 0, 1)[None, :, None]
    back = Image.fromarray((sides[0][:, None, :] * (1 - t) + sides[1][:, None, :] * t).astype('uint8'))
    feather = max(2, ch // 14)
    alpha = np.ones((h, w))
    ramp = np.linspace(0, 1, feather) ** 1.5
    if left > 0:
        alpha[:, :feather] *= ramp
    if left + w < cw:
        alpha[:, -feather:] *= ramp[::-1]
    if top > 0:
        edge = max(2, top)
        alpha[:edge, :] *= np.linspace(0, 1, edge)[:, None]
    if top + h < ch:
        edge = max(2, ch - top - h)
        alpha[-edge:, :] *= np.linspace(1, 0, edge)[:, None]
    back.paste(Image.fromarray(a), (left, top), Image.fromarray((alpha * 255).astype('uint8')))
    return back


def framed(path, slug, ch=480):
    im = Image.open(path).convert('RGB')
    bounds = BOUNDS.get(slug, SQUARE if im.width > 0.9 * im.height else PANEL)
    l, r, t, b = (v / 100 for v in bounds)
    jw, jh = (r - l) * im.width, (b - t) * im.height
    height = AREA / (jw / jh) ** 0.5 * ch
    scale = height / jh
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    cw = round(ch * ASPECT)
    return extend(im, cw, ch, round(cw / 2 - (l + r) / 2 * im.width), round(BASELINE * ch - b * im.height))


def catalogue(path, ch=240):
    """The small catalogue pictures were cut from one sheet at slightly different heights; line them up on the lid."""
    a = np.asarray(Image.open(path).convert('RGB'))
    light = (a[:, 30:66] @ np.array([0.3, 0.6, 0.1]) > 115).sum(1)
    lid = next((y for y in range(3, 80) if (light[y:y + 3] > 22).all()), 11)
    white = (a[:, 30:66] @ np.array([0.3, 0.6, 0.1]) > 190).mean(1) > 0.6
    last = next((y for y in range(a.shape[0] - 3, 100, -1) if not white[y]), a.shape[0] - 3)  # sheet gap below
    src = np.arange(144) + lid - 8  # lid at the same row in every copy
    rows = a[np.clip(src, 0, last)][:, 4:92].copy()
    rows[src < max(lid, 3)] = np.median(a[14:30, 5:14].reshape(-1, 3), axis=0)  # above the lid: wall colour only
    im = Image.fromarray(rows)
    im = im.resize((round(im.width * ch / im.height), ch), Image.LANCZOS)
    cw = round(ch * ASPECT)
    return extend(im, cw, ch, (cw - im.width) // 2, 0)


def main(earlier=None):
    os.makedirs(OUT, exist_ok=True)
    for f in sorted(os.listdir(PHOTOS)):
        if f.endswith('-front.webp'):
            slug = f[:-len('-front.webp')]
            framed(os.path.join(PHOTOS, f), slug).save(os.path.join(OUT, slug + '.webp'), quality=82, method=6)
    for slug in ('gongura-prawn', 'radish', 'red-chilli') if earlier else ():
        catalogue(os.path.join(earlier, slug + '.png')).save(os.path.join(OUT, slug + '.webp'), quality=82, method=6)


if __name__ == '__main__':
    main(*sys.argv[1:2])
