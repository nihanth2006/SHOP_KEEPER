"""Builds assets/products/pickles/<slug>-front.webp and -back.webp from the four extracted image ZIPs.

scripts/newPickleImageSources.json names the source picture of every file; a side-by-side picture is cut into equal
panels. Pixels are only cropped, never resized, and saved as high-quality WebP (a tenth of the PNG size).

usage: python3 -I scripts/newImportPickleImages.py <folder holding p1..p4, the extracted ZIPs>
"""
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'products', 'pickles')

os.makedirs(OUT, exist_ok=True)
for slug, sides in json.load(open(os.path.join(HERE, 'newPickleImageSources.json'))).items():
    for side, (name, panel, panels) in sides.items():
        im = Image.open(os.path.join(sys.argv[1], name)).convert('RGB')
        width = im.width / panels
        im = im.crop((round(panel * width), 0, round((panel + 1) * width), im.height))
        im.save(os.path.join(OUT, f'{slug}-{side}.webp'), quality=90, method=6)
