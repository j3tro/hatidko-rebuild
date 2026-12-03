"""Fetch representative, freely licensed photos from Wikimedia Commons.

Usage (from tests/HTML_UI_REFERENCE):
    python -I tools/fetch_photos.py

Writes JPEG thumbnails into assets/img/ and the attribution manifest into
assets/img/photos.json (also mirrored to app/data/photos.js for the UI).
Only files whose Commons licence is CC0, Public Domain, CC BY or CC BY-SA
are accepted. Re-running skips slots that already have a file.
"""
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "assets" / "img"
UA = "HatidKoPrototypePhotoFetcher/1.0 (offline UI prototype)"
API = "https://commons.wikimedia.org/w/api.php"
OK_LICENSE = re.compile(r"^(cc0|public domain|pd|cc by(-sa)?( \d\.\d)?)", re.I)

# slot id -> list of Commons search queries (first acceptable hit wins)
SLOTS = {
    # food categories (2 per category)
    "food-filipino-1": ["chicken adobo", "adobo philippines"],
    "food-filipino-2": ["sinigang", "kare-kare"],
    "food-grill-1": ["inihaw na liempo", "pork barbecue philippines"],
    "food-grill-2": ["chicken inasal", "grilled pork skewers"],
    "food-noodles-1": ["pancit canton", "pancit bihon"],
    "food-noodles-2": ["batchoy", "ramen bowl"],
    "food-burgers-1": ["cheeseburger", "hamburger with fries"],
    "food-burgers-2": ["club sandwich", "sandwich plate"],
    "food-pizza-1": ["pepperoni pizza", "pizza margherita"],
    "food-pizza-2": ["spaghetti filipino style", "spaghetti bolognese"],
    "food-bakery-1": ["pandesal", "pan de sal bread"],
    "food-bakery-2": ["bibingka", "puto kakanin"],
    "food-desserts-1": ["halo-halo dessert philippines", "halo-halo shaved ice"],
    "food-desserts-2": ["leche flan", "ube cake"],
    "food-drinks-1": ["bubble tea", "milk tea pearls"],
    "food-drinks-2": ["iced coffee glass", "cappuccino cup"],
    "food-asian-1": ["sushi platter", "maki sushi"],
    "food-asian-2": ["bibimbap", "korean fried chicken"],
    "food-silog-1": ["tapsilog", "longsilog"],
    "food-silog-2": ["garlic fried rice egg", "sinangag"],
    # non-food categories (2 per category)
    "item-gadgets-1": ["smartphone on table", "mobile phone"],
    "item-gadgets-2": ["headphones", "power bank"],
    "item-kitchen-1": ["cookware pots pans", "frying pan"],
    "item-kitchen-2": ["kitchen utensils", "rice cooker"],
    "item-fashion-1": ["t-shirts folded", "clothing store shirts"],
    "item-fashion-2": ["sneakers pair", "backpack"],
    "item-beauty-1": ["intitle:\"nail polish\" bottles", "intitle:\"makeup brushes\"", "intitle:lipsticks"],
    "item-beauty-2": ["shampoo bottles", "soap bars"],
    "item-school-1": ["school supplies", "notebooks pens"],
    "item-school-2": ["stationery desk", "colored pencils"],
    "item-sports-1": ["intitle:\"tennis balls\"", "intitle:\"soccer ball\"", "intitle:volleyball ball"],
    "item-sports-2": ["dumbbells", "yoga mat"],
    "item-pets-1": ["dog food bowl", "pet food"],
    "item-pets-2": ["cat toy", "dog leash"],
    "item-hardware-1": ["hand tools", "hammer screwdriver"],
    "item-hardware-2": ["paint cans", "cordless drill"],
    "item-baby-1": ["baby bottle", "baby toys"],
    "item-baby-2": ["toy blocks", "stuffed toy"],
    "item-decor-1": ["intitle:\"desk lamp\"", "intitle:\"table lamp\""],
    "item-decor-2": ["cushions on sofa", "living room interior", "houseplant pot"],
    # storefronts / stalls
    "store-1": ["sari-sari store", "sari sari store philippines"],
    "store-2": ["carinderia", "eatery philippines"],
    "store-3": ["philippine market stall", "palengke"],
    "store-4": ["bakery philippines", "bakery storefront"],
    "store-5": ["street food stall philippines", "food stall"],
    "store-6": ["hardware store", "shop front"],
}


def fetch(url, as_json=False, tries=5):
    """GET with polite exponential backoff on HTTP 429 / transient errors."""
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r) if as_json else r.read()
        except urllib.error.HTTPError as exc:
            if exc.code != 429 or attempt == tries - 1:
                raise
            time.sleep(5 * (2 ** attempt))


def api(params):
    params = {**params, "format": "json", "formatversion": "2"}
    return fetch(API + "?" + urllib.parse.urlencode(params), as_json=True)


def strip_tags(value):
    return html.unescape(re.sub(r"<[^>]+>", "", value or "")).strip()


def candidates(query):
    data = api({
        "action": "query", "generator": "search", "gsrnamespace": 6,
        "gsrsearch": f"{query} filetype:bitmap", "gsrlimit": 12,
        "prop": "imageinfo", "iiprop": "url|mime|extmetadata|size",
        "iiurlwidth": 640,
    })
    pages = sorted(data.get("query", {}).get("pages", []), key=lambda p: p.get("index", 0))
    for page in pages:
        info = (page.get("imageinfo") or [{}])[0]
        meta = info.get("extmetadata", {})
        lic = strip_tags(meta.get("LicenseShortName", {}).get("value"))
        if info.get("mime") != "image/jpeg" or not OK_LICENSE.match(lic):
            continue
        if info.get("width", 0) < 500:
            continue
        yield {
            "title": page["title"],
            "thumb": info.get("thumburl") or info["url"],
            "source": info.get("descriptionurl"),
            "author": strip_tags(meta.get("Artist", {}).get("value")) or "Unknown",
            "license": lic,
            "licenseUrl": strip_tags(meta.get("LicenseUrl", {}).get("value")),
        }


def main():
    IMG.mkdir(parents=True, exist_ok=True)
    manifest_path = IMG / "photos.json"
    manifest = json.loads(manifest_path.read_text("utf-8")) if manifest_path.exists() else {}
    used = {m["source"] for m in manifest.values()}
    for slot, queries in SLOTS.items():
        file = IMG / f"{slot}.jpg"
        if slot in manifest and file.exists():
            continue
        chosen = None
        for q in queries:
            try:
                for c in candidates(q):
                    if c["source"] not in used:
                        chosen = c
                        break
            except Exception as exc:  # network hiccup: try next query
                print(f"  ! {slot} '{q}': {exc}", file=sys.stderr)
            if chosen:
                break
            time.sleep(1.5)
        if not chosen:
            print(f"MISS {slot}")
            continue
        file.write_bytes(fetch(chosen["thumb"]))
        used.add(chosen["source"])
        manifest[slot] = {"file": f"assets/img/{slot}.jpg", **{k: v for k, v in chosen.items() if k != "thumb"}}
        print(f"OK   {slot}: {chosen['title']} [{chosen['license']}]")
        time.sleep(1.5)
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), "utf-8")
    js = ROOT / "app" / "data" / "photos.js"
    js.parent.mkdir(parents=True, exist_ok=True)
    js.write_text("// Generated by tools/fetch_photos.py. Do not edit by hand.\nexport const PHOTOS = "
                  + json.dumps(manifest, indent=2, ensure_ascii=False) + ";\n", "utf-8")
    print(f"{len(manifest)} photos recorded")


if __name__ == "__main__":
    main()
