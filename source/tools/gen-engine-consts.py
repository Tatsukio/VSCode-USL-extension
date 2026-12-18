# python tools/gen-engine-consts.py <ParaWorld_Engine_Constants.xlsx> <MIRAGE folder> -> data/engine_constants.json
# The constants and values come from the exes' binding tables (the xlsx of the "Compiled Engine classes constants" thread);
# the descriptions from tools/engine_const_groups.py (one per class and name prefix); uses / example from the MIRAGE scripts.
import openpyxl, re, json, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine_const_groups import G
xlsx, root = sys.argv[1], sys.argv[2]
rows = list(openpyxl.load_workbook(xlsx)['Constants'].iter_rows(values_only=True))[1:]
uses = collections.defaultdict(list)
for r, d, f in os.walk(root):
    for n in f:
        if not n.endswith('.usl'): continue
        p = os.path.join(r, n); rel = p.replace('\\', '/').split('/MIRAGE/', 1)[-1]
        for i, l in enumerate(open(p, encoding='latin-1')):
            for m in re.finditer(r'\b([A-Z][A-Za-z0-9]*(?:\.[A-Z][A-Za-z0-9]*)?)\.([A-Za-z_][A-Za-z0-9_]*)\b', l):
                uses[(m.group(1), m.group(2))].append(f'{rel}:{i + 1}')
out = {}
for line, cls, br in rows:
    m = re.match(r'export const int\s+(\w+)\s*=\s*(-?\w+);', line); name, val = m.group(1), int(m.group(2))
    best = max(((p, doc) for (c, p), doc in G.items() if c == cls and name.startswith(p)), key=lambda x: len(x[0]))
    u = uses.get((cls, name)) or uses.get((cls.split('.')[-1], name)) or []
    out.setdefault(cls, {})[name] = {'value': val, 'branch': br, 'doc': best[1], 'uses': len(u), 'example': u[0] if u else ''}
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'engine_constants.json')
json.dump({'source': 'PWClient.exe / PWServer.exe binding tables (int constants of the native classes)', 'classes': out}, open(dst, 'w'), indent=0)
print(sum(len(v) for v in out.values()), 'constants')
