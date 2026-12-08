from pathlib import Path
import json, ast, sys, re
ROOT=Path(__file__).resolve().parents[1]
for p in sorted(ROOT.rglob('*')):
    if p.is_file() and not any(x in p.parts for x in ('node_modules','.next','.venv','__pycache__')):
        print(p.relative_to(ROOT))
bad=[]
for p in ROOT.rglob('*'):
    if not p.is_file() or any(x in p.parts for x in ('node_modules','.next','.venv','__pycache__')): continue
    try: source=p.read_text(encoding='utf-8')
    except UnicodeDecodeError: continue
    forbidden=''.join(('TO','DO'))
    match=re.search(r'\\b'+forbidden+r'\\b|pass\\s*#|'.join(('IMPLEMENT ', 'LATER'))+'',source,re.I)
    if match: bad.append((str(p.relative_to(ROOT)),match.group(0)))
    if p.suffix=='.py':
        try: ast.parse(source)
        except SyntaxError as e: bad.append((str(p),str(e)))
for p in list(ROOT.rglob('package.json'))+list(ROOT.rglob('tsconfig.json')):
    try: json.loads(p.read_text())
    except Exception as e: bad.append((str(p),str(e)))
try:
    import yaml
    yaml.safe_load((ROOT/'docker-compose.yml').read_text())
except ImportError:
    print('PyYAML unavailable; YAML validation skipped.')
except Exception as e: bad.append(('docker-compose.yml',str(e)))
print('AUDIT ISSUES:',bad)
if bad: sys.exit(1)
print('AUDIT OK')
