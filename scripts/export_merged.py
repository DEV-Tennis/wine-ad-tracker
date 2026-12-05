#!/usr/bin/env python3
"""Replays every imports/*.json in filename order (same rules as the old single-file app's mergeImport)
and writes merged.json: parents, brands, ads (with AI grade + creative file list). Run from the tracker folder:
  python3 export_merged.py /path/to/Meta\ Ad\ Library\ Project  merged.json"""
import json, glob, os, re, sys
root, out = sys.argv[1], sys.argv[2]
lc = lambda s: str(s or '').strip().lower()
parents, brands, ads, taxonomy = {}, {}, {}, []
UPD = ['tags','notes','seen_dates','status','paid_status','ad_types','start_date','end_date','landing_page_type','variants','offer','wine_sku','library_id','platforms','format','ai_grade']
def parent(n):
    if not n: return None
    parents.setdefault(lc(n), {'name': n}); return parents[lc(n)]['name']
def brand(n, p=None):
    if lc(n) not in brands: brands[lc(n)] = {'name': n, 'parent': parent(p), 'meta_page_name': n}
    return brands[lc(n)]
def dates(l): return sorted({d for d in l if d})
for f in sorted(glob.glob(os.path.join(root, 'imports', '*.json'))):
    d = json.load(open(f))
    if not isinstance(d.get('ads'), list): continue
    for pc in d.get('parent_companies', []): parent(pc['name'])
    for b in d.get('brands', []):
        x = brand(b['name'], b.get('parent_company'))
        for k in ('meta_page_id','region','website','notes','address','instagram','facebook','tiktok'):
            if b.get(k) and not x.get(k): x[k] = b[k]
        if not x.get('parent') and b.get('parent_company'): x['parent'] = parent(b['parent_company'])
        if b.get('reparent') and b.get('parent_company'): x['parent'] = parent(b['parent_company'])  # explicit parent change (e.g. ownership change)
    for a in d['ads']:
        b = brand(a['brand'], a.get('parent_company'))
        ex = ads.get(a.get('id')) or (next((x for x in ads.values() if x.get('library_id') == a['library_id']), None) if a.get('library_id') else None)  # live lookup, like the old app
        if not ex and a.get('_update'): continue
        if ex and a.get('_update'):
            for k in UPD:
                if k in a: ex[k] = a[k]
            continue
        if ex:
            ex['seen_dates'] = dates(list(ex.get('seen_dates', [])) + list(a.get('seen_dates', []))); continue
        rec = {k: a.get(k) for k in ['id','source','paid_status','library_id','status','start_date','end_date','platforms','format','ad_types','tags','headline','body','cta','landing_url','landing_page_type','variants','offer','wine_sku','creative_url','notes','ai_grade']}
        rec.update(brand=b['name'], seen_dates=dates(a.get('seen_dates', [])), source=a.get('source') or 'meta_ad_library',
                   paid_status=a.get('paid_status') or 'Paid', status=a.get('status') or 'Active')
        ads[rec['id']] = rec
    if d.get('tag_map'):
        for a in ads.values():
            o = []
            for t in a.get('tags') or []:
                for x in d['tag_map'].get(t, [t]):
                    if x not in o: o.append(x)
            a['tags'] = o
        taxonomy = d.get('tag_taxonomy', taxonomy)
# creative files on disk: creatives/<library_id>[-n].(jpg|png)
files = {}
cdir = os.path.join(root, 'creatives')
for fn in sorted(os.listdir(cdir)) if os.path.isdir(cdir) else []:
    m = re.match(r'(\d+)(?:-\d+)?\.(jpg|png)$', fn)
    if m: files.setdefault(m.group(1), []).append('creatives/' + fn)
for a in ads.values():
    a['ad_types'] = ['tasting' if t == 'tasting_room' else t for t in (a.get('ad_types') or [])]
    fl = files.get(a.get('library_id') or '', [])
    if not fl:  # older screenshot-based ads: path is recorded in the notes
        fl = [p for p in re.findall(r'screenshots/[^\s,;)]+?\.(?:jpg|png)', a.get('notes') or '') if os.path.exists(os.path.join(root, p))]
    a['creative_files'] = fl
json.dump({'tag_taxonomy': taxonomy, 'parents': list(parents.values()), 'brands': list(brands.values()), 'ads': list(ads.values())}, open(out, 'w'), ensure_ascii=False)
print(len(parents), 'parents', len(brands), 'brands', len(ads), 'ads', sum(1 for a in ads.values() if a['creative_files']), 'with creatives', sum(1 for a in ads.values() if a.get('ai_grade')), 'graded', len(taxonomy), 'taxonomy tags')
