# 產生 alula 的 logo：五格相連的鋁擠型截面，每格中心孔換成一個字母。用法：python3 scripts/logo.py
INK, PAPER = '#1b242c', '#ffffff'
M, H = 80, 120
SLOT = [(-10,0),(-10,6),(-18,6),(-18,9),(-9,17),(9,17),(18,9),(18,6),(10,6),(10,0)]
SCALE = 1.22  # 字母放大倍率（縮到頁首大小仍可讀）

# 小圖示的槽口：橫式槽口放大約 1.35 倍（開口 26／內腔 48／唇厚 8／槽深 23）
ICON_SLOT = [(-13,0),(-13,8),(-24,8),(-24,12),(-12,23),(12,23),(24,12),(24,8),(13,8),(13,0)]

def section(n, E, SLOT=SLOT):
    w, pts = n*M+2*E, [(0,0)]
    for i in range(n):                       # 上緣
        pts += [(E+i*M+M/2+u, v) for u,v in SLOT]
    pts += [(w,0)]
    pts += [(w-v, H/2+u) for u,v in SLOT]    # 右端
    pts += [(w,H)]
    for i in reversed(range(n)):             # 下緣
        pts += [(E+i*M+M/2-u, H-v) for u,v in SLOT]
    pts += [(0,H)]
    pts += [(v, H/2-u) for u,v in SLOT]      # 左端
    return 'M' + ' L'.join(f'{x:g} {y:g}' for x,y in pts) + ' Z'

def letter(ch, cx):
    if ch == 'a': return f'M{cx+16} 68 A17 17 0 1 0 {cx-18} 68 A17 17 0 1 0 {cx+16} 68 M{cx+16} 50 V86'
    if ch == 'u': return f'M{cx-16} 50 V69 A16 16 0 0 0 {cx+16} 69 M{cx+16} 50 V86'
    return f'M{cx-4} 33 V76 Q{cx-4} 86 {cx+7} 85'

def svg(word, label, E, depth=0):
    n = len(word)
    w = n*M+2*E
    dx, dy = depth, depth*.6          # 擠出方向：右上
    icon = n == 1
    # 小圖示：以字母外框中心 (x-1, 68) 對準截面中心；橫式：沿用共同基線
    place = lambda x: (f'translate(60 60) scale(.9) translate({1-x} -68)' if icon
                       else f'translate({x} 60) scale({SCALE}) translate({-x} -59.5)')
    glyphs = '\n'.join(f'    <path transform="{place(x)}" d="{letter(c, x)}"/>'
                       for i,c in enumerate(word) for x in [E+i*M+M//2])
    def layer(t, colour):             # t：0 是正面，100 是背面
        return f'  <use href="#s" transform="translate({t*dx/100:g} {-t*dy/100:g})" fill="{colour}" stroke="{colour}"/>\n'
    side = ''
    if depth:
        side = layer(100, '#c9ced4') + ''.join(layer(t, '#9aa3ad') for t in range(98, 0, -2))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 {-dy-3:g} {w+dx+6:g} {H+dy+6:g}" role="img" aria-label="{label}">\n'
            f'  <defs><path id="s" stroke-width="6" stroke-linejoin="round" d="{section(n, E, ICON_SLOT if icon else SLOT)}"/></defs>\n'
            f'{side}{layer(0, INK)}'
            f'  <g fill="none" stroke="{PAPER}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round">\n{glyphs}\n  </g>\n</svg>\n')

# 描邊向外 3，viewBox 已留白；E 是兩端多留的料，讓端面槽口不碰到字母
for name, word, E, depth in (('logo', 'alula', 22, 35), ('favicon', 'a', 20, 18)):
    open(f'public/{name}.svg', 'w').write(svg(word, 'alula', E, depth))
