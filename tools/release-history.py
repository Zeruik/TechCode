"""Build bilingual major-version archives from public GitHub releases."""
from pathlib import Path
import json, re, sys, urllib.request
from html import escape

root = Path(__file__).resolve().parents[1]
docs = root / 'docs/releases'
site = Path(sys.argv[1])
if (site / 'CNAME').read_text().strip() != 'zeruik.top':
    raise ValueError('Expected the TechCode Pages checkout')
origin = 'https://github.com/Zeruik/TechCode/releases/tag/'
notes = {}
for line in (docs / 'notes.txt').read_text(encoding='utf-8-sig').splitlines():
    v, *fields = line.split('|')
    if v in notes or len(fields) != 4 or not all(fields):
        raise ValueError(line)
    notes[v] = fields
channels = {}
for page in range(1, 101):
    with urllib.request.urlopen(f'https://api.github.com/repos/Zeruik/TechCode/releases?per_page=100&page={page}', timeout=30) as response:
        batch = json.load(response)
    for r in batch:
        tag = r['tag_name']
        match = re.fullmatch(r'(mobile-)?v(\d+\.\d+\.\d+)', tag)
        if not match or r['draft'] or not r['published_at']:
            continue
        v = match[2]
        channels.setdefault(v, {})[tag] = r['published_at'][:10]
    if len(batch) < 100:
        break
else:
    raise ValueError('Release pagination incomplete')
if channels.keys() != notes.keys():
    raise ValueError(('Missing summary or release', notes.keys() ^ channels.keys()))
versions = sorted(notes, key=lambda v: tuple(map(int, v.split('.'))), reverse=True)
majors = list(dict.fromkeys(v.split('.')[0] for v in versions))
outputs = {}
for major in majors:
    group = [v for v in versions if v.startswith(major+'.')]
    for en in (False, True):
        def tr(zh, english):
            return english if en else zh
        def filename(m, english=en):
            return 'releases-'+m+('.en' if english else '')+'.html'
        title = tr('更新记录', 'Release history')
        home = tr('index.html', 'en.html')
        nav = ' '.join(f'<a href="{filename(m)}"'+(' aria-current="page"' if m==major else '')+f'>{m}.x</a>' for m in majors)
        md = [f'# TechCode {major}.x · {title}', '', ' · '.join(f'[{m}.x]({m}.x{tr("",".en")}.md)' for m in majors)+f' · [{tr("官网","Website")}](https://zeruik.top/{filename(major)}) · [{tr("English","中文")}]({major}.x{tr(".en","")}.md)', '']
        html = [f"""<!doctype html><html lang="{tr('zh-CN','en')}"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'self';base-uri 'none'">
<title>TechCode {major}.x · {title}</title><link rel="stylesheet" href="history.css">
<header><a href="{home}"><b>TechCode</b></a><a href="{filename(major,not en)}">{tr('English','中文')}</a><a href="{home}#download">{tr('下载最新版','Download latest')} ↗</a></header>
<main><div class="hero"><p>{title}　/　{len(group)} {tr('个版本','versions')}</p><h1>TechCode <em>{major}.x</em></h1></div>
<nav aria-label="{tr('主版本','Major version')}">{nav}</nav>"""]
        for v in group:
            name, text = notes[v][2*en:2*en+2]
            links, refs = [], []
            for tag, date in sorted(channels[v].items(),reverse=True):
                label = tr('安卓预览','Android preview') if tag.startswith('mobile-') else tr('桌面','Desktop')
                links.append(f'<a href="{origin}{tag}">{label} ↗</a> <time>{date}</time>')
                refs.append(f'[{label}]({origin}{tag}) {date}')
            html.append(f'<article id="v{v}"><a class="version" href="#v{v}">v{v}</a><div><h2>{escape(name)}</h2><p>{escape(text)}</p><footer>'+''.join(f'<span>{l}</span>' for l in links)+'</footer></div></article>')
            md.extend([f'## {v} · {name}', '', text, '', ' · '.join(refs), ''])
        outputs[site / filename(major)] = '\n'.join(html+['</main></html>',''])
        outputs[docs / (major+'.x'+tr('', '.en')+'.md')] = '\n'.join(md)
# Refuse to silently discard previously published channels or versions.
for file in [*docs.glob('*.x*.md'), *site.glob('releases-*.html')]:
    if file not in outputs:
        raise ValueError(file)
    for tag in re.findall(re.escape(origin)+r'((?:mobile-)?v\d+\.\d+\.\d+)',file.read_text(encoding='utf8')):
        if tag not in {t for group in channels.values() for t in group}:
            raise ValueError(tag)
for file, data in outputs.items():
    file.write_text(data, encoding='utf8', newline='\n')
print(len(versions), 'versions,', sum(map(len,channels.values())), 'releases')
