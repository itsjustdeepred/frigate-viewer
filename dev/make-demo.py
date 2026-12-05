#!/usr/bin/env python3
"""Builds dev/demo/: the pictures of the made-up Frigate that dev/fake-frigate.mjs serves for the screenshots.

The photos are public domain (CC0) pictures from Wikimedia Commons, downloaded once and cut to size: a still for each
camera and a thumbnail for each event. Nothing here comes from a real camera.   python3 dev/make-demo.py
"""
import io, json, os, sys, time, urllib.parse, urllib.request
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'demo')
UA = {'User-Agent': 'frigate-viewer-demo/0.1 (https://github.com/itsjustdeepred/frigate-viewer)'}

# the photos, by a short name: their title on Wikimedia Commons (all CC0)
PHOTOS = {
    'driveway': 'File:Holiday house Écrin de la roche, Goé, Limbourg, 2025.jpg',
    'street': 'File:Bemmel - Parksingel (a street in the residential area of Klaverkamp).jpg',
    'garden': 'File:Beautiful Trees In A Backyard.jpg',
    'porch': 'File:Porch - Arlington, MA - 20201025 105117.jpg',
    'courtyard': 'File:Backyard in Niebrów residential in Tomaszów Mazowiecki.jpg',
    'garage': 'File:Garage with red door, Gas Street, Camborne, Cornwall - August 2024.jpg',
    'side': 'File:View of driveway and house and tree in hill near San Jose California.JPG',
    'lane': 'File:Hillesheim (Rheinhessen), Continuous Sidewalk.jpg',
    'road': 'File:Wörrstadt, Pariser Straße - Am Neutor.jpg',
    'walker': 'File:2023, Amsterdam photo - A woman is walking the dog on the brick sidewalk in front of the building facade of theather Carré. An impression of Dutch early Autumn and architecture. Street photography by Fons Heijnsbroek - free photo, CCO.tif',
    'postman': 'File:Postman.JPG',
    'beagle': 'File:Beagle dog in the tropical garden of Bali island. Back view. (29078653097).jpg',
    'cat1': 'File:Cat coming, with green bike, Ehrenbach.jpg',
    'cat2': 'File:Falca, Madeira, cat in secluded garden.jpg',
}
# the cameras: name, the photo, and the part of it the camera sees (left, top, width, as fractions; 16:9)
CAMS = [
    ('driveway', 'driveway', (0.0, 0.10, 1.0)), ('street', 'street', (0.0, 0.12, 1.0)), ('back_garden', 'garden', (0.0, 0.1, 1.0)),
    ('front_porch', 'porch', (0.0, 0.25, 1.0)), ('courtyard', 'courtyard', (0.0, 0.0, 1.0)), ('garage', 'garage', (0.0, 0.2, 1.0)),
    ('side_path', 'side', (0.0, 0.2, 1.0)), ('lane', 'lane', (0.0, 0.1, 1.0)), ('road', 'road', (0.0, 0.15, 1.0)),
]
# the event thumbnails: a name, the photo, the part of it (left, top, width)
THUMBS = {
    'walker': ('walker', (0.60, 0.36, 0.40)), 'postman': ('postman', (0.12, 0.10, 0.56)), 'beagle': ('beagle', (0.28, 0.52, 0.46)),
    'cat1': ('cat1', (0.22, 0.02, 0.62)), 'cat2': ('cat2', (0.22, 0.30, 0.55)), 'car_courtyard': ('courtyard', (0.45, 0.30, 0.55)),
    'car_street': ('street', (0.48, 0.42, 0.52)), 'car_driveway': ('driveway', (0.40, 0.40, 0.45)), 'car_road': ('road', (0.05, 0.25, 0.50)),
    'car_lane': ('lane', (0.58, 0.12, 0.42)), 'garage_door': ('garage', (0.15, 0.30, 0.70)), 'porch_door': ('porch', (0.25, 0.40, 0.55)),
}


def fetch():
    os.makedirs(os.path.join(OUT, 'src'), exist_ok=True)
    want = {k: t for k, t in PHOTOS.items() if not os.path.exists(os.path.join(OUT, 'src', k + '.jpg'))}
    if not want:
        return
    q = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({'action': 'query', 'titles': '|'.join(want.values()),
        'prop': 'imageinfo', 'iiprop': 'url|extmetadata', 'iiurlwidth': 1600, 'format': 'json'})
    pages = json.loads(urllib.request.urlopen(urllib.request.Request(q, headers=UA)).read())['query']['pages']
    by_title = {p['title']: p for p in pages.values()}
    for k, t in want.items():
        p = by_title.get(t)
        if not p or 'imageinfo' not in p:
            sys.exit('not on Commons: ' + t)
        ii = p['imageinfo'][0]
        lic = ii.get('extmetadata', {}).get('LicenseShortName', {}).get('value', '')
        if lic != 'CC0':
            sys.exit('not CC0 (%s): %s' % (lic, t))
        data = urllib.request.urlopen(urllib.request.Request(ii['thumburl'], headers=UA)).read()
        Image.open(io.BytesIO(data)).convert('RGB').save(os.path.join(OUT, 'src', k + '.jpg'), quality=92)
        print('got', k)
        time.sleep(1)


def cut(photo, box, size):
    im = Image.open(os.path.join(OUT, 'src', photo + '.jpg')).convert('RGB')
    W, H = im.size
    x, y, w = box
    pw = int(W * w)
    ph = int(pw * 9 / 16)
    if ph > H:
        ph = H; pw = int(ph * 16 / 9)
    px = min(max(0, int(W * x)), W - pw)
    py = min(max(0, int(H * y)), H - ph)
    return im.crop((px, py, px + pw, py + ph)).resize(size, Image.LANCZOS)


def main():
    fetch()
    for d in ('cams', 'thumbs'):
        os.makedirs(os.path.join(OUT, d), exist_ok=True)
    for name, photo, box in CAMS:
        cut(photo, box, (1280, 720)).save(os.path.join(OUT, 'cams', name + '.jpg'), quality=88)
    for name, (photo, box) in THUMBS.items():
        cut(photo, box, (640, 360)).save(os.path.join(OUT, 'thumbs', name + '.jpg'), quality=88)
    json.dump({k: 'https://commons.wikimedia.org/wiki/' + urllib.parse.quote(t.replace(' ', '_'), safe=':') for k, t in PHOTOS.items()},
              open(os.path.join(OUT, 'credits.json'), 'w'), indent=1)
    print('dev/demo ready')


main()
