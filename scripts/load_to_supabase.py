#!/usr/bin/env python3
"""Load merged.json (from export_merged.py) into Supabase and upload creatives to the private 'creatives' bucket.
Needs the SERVICE ROLE key (Dashboard > Settings > API Keys). Never put it in the web app or commit it.
  SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_KEY=... python3 load_to_supabase.py merged.json /path/to/tracker-folder [--skip-images]
Safe to re-run: rows upsert by id/name, images skip when already uploaded."""
import json, os, sys, urllib.request, urllib.error, urllib.parse, mimetypes
URL, KEY = os.environ['SUPABASE_URL'].rstrip('/'), os.environ['SUPABASE_SERVICE_KEY']
merged, root = json.load(open(sys.argv[1])), sys.argv[2]
H = {'apikey': KEY, 'Authorization': 'Bearer ' + KEY}
def req(method, path, body=None, headers=None, raw=False):
    h = dict(H, **(headers or {}))
    data = body if raw else (json.dumps(body).encode() if body is not None else None)
    if not raw and body is not None: h['Content-Type'] = 'application/json'
    r = urllib.request.Request(URL + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r) as f: t = f.read(); return json.loads(t) if t else None
    except urllib.error.HTTPError as e: raise SystemExit(f'{method} {path}: {e.code} {e.read().decode()[:400]}')
def upsert(table, rows, conflict):
    for i in range(0, len(rows), 200):
        req('POST', f'/rest/v1/{table}?on_conflict={conflict}', rows[i:i+200],
            {'Prefer': 'resolution=merge-duplicates,return=minimal'})
upsert('parent_companies', [{'name': p['name']} for p in merged['parents']], 'name')
pid = {p['name']: p['id'] for p in req('GET', '/rest/v1/parent_companies?select=id,name&limit=1000')}
upsert('brands', [{'name': b['name'], 'parent_id': pid.get(b.get('parent')), 'meta_page_name': b.get('meta_page_name'),
                   'meta_page_id': b.get('meta_page_id'), 'region': b.get('region'), 'website': b.get('website'), 'notes': b.get('notes')}
                  for b in merged['brands']], 'name')
for b in merged['brands']:  # profile fields: only patch when provided, never wipe admin edits
    extra = {k: b[k] for k in ('address', 'instagram', 'facebook', 'tiktok') if b.get(k)}
    if extra and b['name'] in {x['name'] for x in req('GET', '/rest/v1/brands?select=name&name=eq.' + urllib.parse.quote(b['name']))}:
        req('PATCH', '/rest/v1/brands?name=eq.' + urllib.parse.quote(b['name']), extra, {'Prefer': 'return=minimal'})
bid = {b['name']: b['id'] for b in req('GET', '/rest/v1/brands?select=id,name&limit=1000')}
upsert('tags', [{'name': t, 'sort': i} for i, t in enumerate(merged['tag_taxonomy'])], 'name')
def ad_row(a):
    g = a.get('ai_grade') or {}
    d = lambda x: x or None
    return {'id': a['id'], 'brand_id': bid[a['brand']], 'source': a.get('source'), 'paid_status': a.get('paid_status') or 'Paid',
        'status': a.get('status'), 'library_id': d(a.get('library_id')),
        'library_url': ('https://www.facebook.com/ads/library/?id=' + a['library_id']) if a.get('library_id') else None,
        'seen_dates': a.get('seen_dates') or [], 'start_date': d(a.get('start_date')), 'end_date': d(a.get('end_date')),
        'platforms': a.get('platforms') or [], 'format': d(a.get('format')), 'ad_types': a.get('ad_types') or [], 'tags': a.get('tags') or [],
        'headline': a.get('headline'), 'body': a.get('body'), 'cta': a.get('cta'), 'landing_url': a.get('landing_url'),
        'landing_page_type': d(a.get('landing_page_type')), 'variants': a.get('variants'), 'offer': a.get('offer'), 'wine_sku': a.get('wine_sku'),
        'notes': a.get('notes'), 'creative_paths': [f.replace('\\', '/') for f in a.get('creative_files', [])],
        'ai_hook': g.get('hook'), 'ai_visual': g.get('visual'), 'ai_offer': g.get('offer'), 'ai_brand': g.get('brand'),
        'ai_stars': g.get('stars'), 'ai_reason': g.get('reason'), 'ai_graded_at': g.get('graded_at')}
upsert('ads', [ad_row(a) for a in merged['ads']], 'id')
print('rows loaded:', len(merged['ads']), 'ads')
if '--skip-images' not in sys.argv:
    paths = sorted({p for a in merged['ads'] for p in a.get('creative_files', [])})
    # Remember what was uploaded so refresh runs only send new images (delete the state file to force a full re-upload)
    state_file = os.path.join(root, 'runs', 'uploaded_creatives.json')
    done = set(json.load(open(state_file))) if os.path.exists(state_file) else set()
    todo = [p for p in paths if p not in done]
    print(f'{len(todo)} new images to upload ({len(done)} already uploaded)')
    for n, p in enumerate(todo, 1):
        key = urllib.parse.quote(p)
        ctype = mimetypes.guess_type(p)[0] or 'image/jpeg'
        try:
            with open(os.path.join(root, p), 'rb') as f: body = f.read()
            req('POST', f'/storage/v1/object/creatives/{key}', body, {'Content-Type': ctype, 'x-upsert': 'true'}, raw=True)
            done.add(p)
        except FileNotFoundError: print('missing', p)
        if n % 50 == 0:
            print(f'uploaded {n}/{len(todo)}'); json.dump(sorted(done), open(state_file, 'w'))
    json.dump(sorted(done), open(state_file, 'w'))
print('done')
