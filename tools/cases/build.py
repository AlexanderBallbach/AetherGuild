#!/usr/bin/env python3
"""Turns the case catalog into cases/cases.json, the file behind Known cases on the Atlas.

    python3 tools/cases/build.py catalog.json places.json cases/cases.json

catalog.json  the researchers' list. Each record keeps what was reported, documented and explained apart.
places.json   { "start": {name, lat, lng, zoom}, "places": { case id: ruling } }. A person rules on every place by hand:
                0        a public place: the pin goes where it is
                12       shown only to within about 12 km (homes, burial grounds, or a place known only roughly)
                null     listed without a pin (statewide, sacred, or no single spot)
                "off"    left out
                { "km": 5, "place": "St. Paul", "lat": .., "lng": .. }   the same, with other words or another spot
A case without a ruling is left out and named at the end, so nothing gets a pin by accident.
              "unlinked": [part of an address, ...] keeps a source's title but not its link, for pages that print witnesses' names.
A record's own "publish" field wins over the ruling: "no" leaves it out, and "blur" refuses an exact pin.
The researchers' working notes (open_question, why_changed, publish_why) are never written.

Neither input belongs in this repository, which is public. Only the finished cases.json does.
"""
import datetime, json, math, sys

STATUS = {'unresolved', 'contested', 'insufficient_data', 'folklore', 'explained', 'probably_explained', 'hoax_confirmed'}


def blur(lat, lng, km):
    """Moves a point to the middle of a grid square. The real spot stays within [km], and nobody can work back to it."""
    step = km * 1.4 / 111.32
    lat = (math.floor(lat / step) + .5) * step
    wide = step / max(.05, math.cos(math.radians(lat)))
    return round(lat, 4), round((math.floor(lng / wide) + .5) * wide, 4)


def source(s, unlinked):
    url = str(s.get('url') or '')
    linked = url.startswith(('http://', 'https://')) and not any(part in url for part in unlinked)
    return {'title': s.get('title') or 'Untitled source', 'url': url if linked else '', 'type': s.get('type', '')}


def build(catalog, rules):
    out, unruled, bad = [], [], []
    for r in catalog:
        if r['id'] not in rules['places']:
            unruled.append(r['id'])
            continue
        rule = rules['places'][r['id']]
        if rule == 'off' or r.get('publish') == 'no':
            continue
        more = rule if isinstance(rule, dict) else {'km': rule}
        km, lat, lng = more.get('km'), more.get('lat', r['lat']), more.get('lng', r['lon'])
        if r.get('publish') == 'blur' and km == 0:
            bad.append(r['id'] + ': may only be shown as an area')
            continue
        if km is not None and (isinstance(km, bool) or not isinstance(km, (int, float)) or km < 0 or lat is None or lng is None):
            bad.append(r['id'] + ': needs a number of km and a spot')
            continue
        if r['status'] not in STATUS:
            bad.append(r['id'] + ': unknown status ' + str(r['status']))
            continue
        if km is None:
            lat = lng = None
        elif km:
            lat, lng = blur(lat, lng, km)
        out.append({
            'id': r['id'], 'title': r['title'], 'category': r['category'], 'status': r['status'], 'evidence': r['evidence'],
            'lat': lat, 'lng': lng, 'km': km or 0, 'place': more.get('place', r['place']), 'from': r['date_start'], 'to': r['date_end'],
            'who': r['witnesses'], 'reported': r['reported'], 'documented': r['documented'], 'explained': r['explained'],
            'checked': 2 if str(r.get('recheck', '')).startswith('rechecked') else int(r.get('checked') == 'read'),
            'sources': [source(s, rules.get('unlinked', [])) for s in r['sources']],
        })
    return out, unruled, bad


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    catalog, rules = (json.load(open(p, encoding='utf-8')) for p in sys.argv[1:3])
    cases, unruled, bad = build(catalog, rules)
    if bad:
        sys.exit('Nothing written.\n' + '\n'.join(bad))
    gone = sorted(set(rules['places']) - {r['id'] for r in catalog})
    with open(sys.argv[3], 'w', encoding='utf-8') as f:
        json.dump({'built': datetime.date.today().isoformat(), 'start': rules.get('start'), 'cases': cases}, f, ensure_ascii=False, separators=(',', ':'))
    print(len(cases), 'cases,', sum(c['lat'] is not None for c in cases), 'with a pin,', sum(c['km'] > 0 for c in cases), 'of them blurred')
    print(len(unruled), 'left out for want of a ruling:', ' '.join(unruled[:40]) + (' ...' if len(unruled) > 40 else ''))
    if gone:
        print('Rulings for cases no longer in the catalog:', ' '.join(gone))
