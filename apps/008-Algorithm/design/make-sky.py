# 產生寫實風星空 logo：python3 design/make-sky.py
import math, random

COLORS = ['#ffffff'] * 5 + ['#cfe0ff', '#b7ccff', '#fff1d6', '#ffd9b0']

def stars(rnd, n, band=None):
    out = []
    for _ in range(n):
        if band and rnd.random() < .6:  # 集中在銀河帶上
            t = rnd.uniform(-10, 74)
            off = rnd.gauss(0, band[1])
            x, y = t + off * .6, band[0] - t * .8 + off
        else:
            x, y = rnd.uniform(0, 64), rnd.uniform(0, 64)
        # 冪次分布：絕大多數是極細的暗星，少數明亮
        k = rnd.random() ** 7
        r = .05 + .55 * k
        o = min(1, rnd.uniform(.25, .7) + k)
        out.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r:.3f}" fill="{rnd.choice(COLORS)}" opacity="{o:.2f}"/>')
    return ''.join(out)

def bright(x, y, size, tint, spikes=True):
    s = f'<circle cx="{x}" cy="{y}" r="{size * 4}" fill="url(#glow-{tint})"/>'
    if spikes:  # 兩端漸細的星芒
        L, w = size * 7, size * .16
        s += f'<path d="M{x} {y-L}L{x+w} {y}L{x} {y+L}L{x-w} {y}ZM{x-L} {y}L{x} {y-w}L{x+L} {y}L{x} {y+w}Z" fill="#fff" opacity=".55"/>'
    return s + f'<circle cx="{x}" cy="{y}" r="{size * .55}" fill="#fff"/>'

def cloud(cx, cy, rx, ry, color, o, rot=-39):
    return f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{color}" opacity="{o}" transform="rotate({rot} {cx} {cy})" filter="url(#soft)"/>'

def svg(sky, body):
    stops = ''.join(f'<stop offset="{p}" stop-color="{c}"/>' for p, c in sky)
    glows = ''.join(
        f'<radialGradient id="glow-{k}"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".18" stop-color="{c}" stop-opacity=".5"/><stop offset="1" stop-color="{c}" stop-opacity="0"/></radialGradient>'
        for k, c in [('blue', '#8fb4ff'), ('warm', '#ffcf9a'), ('pink', '#ff9fd0')])
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="512"><defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient>{glows}
<filter id="soft" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3.2"/></filter>
<filter id="dust" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="5" seed="4"/>
<feColorMatrix values="0 0 0 0 .8  0 0 0 0 .78  0 0 0 0 1  0 0 0 2.6 -1.25"/></filter>
<filter id="bandblur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>
<mask id="band" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><ellipse cx="32" cy="32" rx="46" ry="9" fill="#fff" transform="rotate(-39 32 32)" filter="url(#bandblur)"/></mask>
<clipPath id="c"><rect width="64" height="64" rx="16"/></clipPath></defs>
<g clip-path="url(#c)"><rect width="64" height="64" fill="url(#sky)"/>{body}</g></svg>
'''

dust = '<g mask="url(#band)"><rect width="64" height="64" filter="url(#dust)" opacity=".65"/></g>'

rnd = random.Random(3)
milky = (cloud(32, 32, 40, 8, '#6d7cff', .38) + cloud(38, 27, 20, 5, '#c59bff', .42) + cloud(24, 39, 16, 4, '#ffc8a8', .3) + dust
         + cloud(33, 32, 24, 1.3, '#05061a', .55) + stars(rnd, 900, (58, 6))
         + bright(15, 17, 1.3, 'blue') + bright(49, 44, .9, 'warm') + bright(44, 10, .55, 'blue', False))

rnd = random.Random(12)
nebula = (cloud(20, 22, 22, 14, '#7b3fe4', .5) + cloud(46, 40, 22, 13, '#e0559b', .38) + cloud(34, 30, 14, 8, '#4cc3ff', .3) + dust
          + stars(rnd, 650, (58, 9)) + bright(41, 20, 1.5, 'pink') + bright(18, 45, 1, 'blue') + bright(52, 51, .5, 'warm', False))

rnd = random.Random(27)
night = (cloud(36, 24, 36, 6, '#8ea2ff', .34) + cloud(42, 20, 16, 4, '#ffd2e0', .28) + cloud(32, 60, 40, 9, '#ff9a7a', .45, 0)
         + stars(rnd, 600, (54, 6)) + bright(17, 14, 1.1, 'warm')
         + '<linearGradient id="meteor" gradientUnits="userSpaceOnUse" x1="57" y1="8" x2="39" y2="20"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>'
         + '<path d="M57 8L39.2 20.4L38.8 19.6Z" fill="url(#meteor)"/><circle cx="39" cy="20" r="1.6" fill="url(#glow-blue)"/>'
         + '<path d="M0 52C8 49 13 44 19 46C26 49 30 55 39 52C47 49 53 45 64 50V64H0Z" fill="#070818"/>')

# 散射：星光穿過薄霧向外暈開
rnd = random.Random(33)
def halo(x, y, r, tint, o):
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="url(#glow-{tint})" opacity="{o}"/>'
def rays(rnd, cx, cy, n, lo, hi, w, o):
    out = ''
    for _ in range(n):
        a, L = rnd.uniform(0, 6.283), rnd.uniform(lo, hi)
        dx, dy = math.cos(a), math.sin(a)
        out += f'<path d="M{cx-dy*w:.2f} {cy+dx*w:.2f}L{cx+dx*L:.2f} {cy+dy*L:.2f}L{cx+dy*w:.2f} {cy-dx*w:.2f}Z" fill="#e6ecff" opacity="{rnd.uniform(.3, 1)*o:.2f}"/>'
    return out
scatter = (cloud(32, 32, 34, 12, '#6d7cff', .3) + dust + halo(27, 27, 30, 'blue', .75) + halo(48, 45, 17, 'pink', .65)
           + halo(16, 49, 12, 'warm', .6) + rays(rnd, 27, 27, 44, 8, 30, .22, .3) + stars(rnd, 700, (58, 8))
           + halo(27, 27, 11, 'blue', 1) + bright(27, 27, 1.6, 'blue') + bright(48, 45, 1, 'pink') + bright(16, 49, .7, 'warm'))

# 放射：星點從中心向外飛散，越遠越拉長
rnd = random.Random(51)
burst = cloud(32, 32, 16, 16, '#8b6cff', .5) + cloud(32, 32, 30, 12, '#3f7bff', .22) + halo(32, 32, 24, 'blue', .8)
for _ in range(620):
    a, d = rnd.uniform(0, 6.283), 2 + 44 * rnd.random() ** 1.5
    k = rnd.random() ** 5
    x, y = 32 + d * math.cos(a), 32 + d * math.sin(a)
    tail = d * rnd.uniform(.02, .12)
    burst += (f'<line x1="{x - tail*math.cos(a):.2f}" y1="{y - tail*math.sin(a):.2f}" x2="{x:.2f}" y2="{y:.2f}" stroke="{rnd.choice(COLORS)}" '
              f'stroke-width="{.08 + .7*k:.2f}" stroke-linecap="round" opacity="{min(1, rnd.uniform(.3, .75) + k):.2f}"/>')
burst += bright(32, 32, 1.5, 'blue')

for name, sky, body in [
    ('scatter', [(0, '#04061a'), (1, '#17174a')], scatter),
    ('burst', [(0, '#060720'), (1, '#0d0f33')], burst),
    ('milkyway', [(0, '#03040f'), (.6, '#0d1138'), (1, '#1b1b4a')], milky),
    ('nebula', [(0, '#0a0620'), (1, '#1d0f3d')], nebula),
    ('night', [(0, '#050a24'), (.6, '#1c2562'), (1, '#5b3b75')], night),
]:
    open(f'design/logo-sky-{name}.svg', 'w').write(svg(sky, body))

page = open('design/logos.html').read()
head = page[:page.index('<div class="cards">')]
def card(title, desc, src):
    img = lambda s: f'<img src="{src}" width="{s}" height="{s}" alt="">'
    return f'<section class="panel"><h3>{title}</h3><p>{desc}</p><div class="sizes">{img(220)}{img(32)}{img(16)}</div></section>'
cards = [card('K. 星光散射', '星光穿過薄霧，一圈圈向外暈開', 'logo-sky-scatter.svg'),
         card('L. 放射星塵', '星點從中心往四周飛散', 'logo-sky-burst.svg'),
         card('H. 銀河', '斜斜一道銀河，雲氣和暗帶', 'logo-sky-milkyway.svg'),
         card('I. 星雲', '紫、粉、藍的柔光，最夢幻', 'logo-sky-nebula.svg'),
         card('J. 流星夜', '暮色、遠山和一顆流星', 'logo-sky-night.svg'),
         card('1. 節點 A（保留）', '目前網站上這個', 'logo-1.svg')]
style = '<style>.cards{grid-template-columns:repeat(auto-fill,minmax(320px,1fr))!important}</style>'
open('design/logos-sky.html', 'w').write(head.replace('</head>', style + '</head>') + '<div class="cards">\n' + '\n'.join(cards) + '\n</div></main>\n</body>\n</html>\n')
