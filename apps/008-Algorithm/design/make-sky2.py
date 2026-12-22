# K（散射）、H（銀河）、L（放射）的延伸款：python3 design/make-sky2.py
import math, random, runpy
base = runpy.run_path('design/make-sky.py')
svg, stars, bright, cloud, dust, halo, rays, COLORS = (base[k] for k in ['svg', 'stars', 'bright', 'cloud', 'dust', 'halo', 'rays', 'COLORS'])

def flying(rnd, cx, cy, n, reach, swirl=0.0, arc=(0, 6.283)):
    out = ''
    for _ in range(n):
        a, d, k = rnd.uniform(*arc), 2 + reach * rnd.random() ** 1.5, rnd.random() ** 5
        t = d * rnd.uniform(.03, .14)
        a0, a1 = a + swirl * (d - t) / 20, a + swirl * d / 20  # swirl 讓軌跡轉成漩渦
        out += (f'<line x1="{cx+(d-t)*math.cos(a0):.2f}" y1="{cy+(d-t)*math.sin(a0):.2f}" x2="{cx+d*math.cos(a1):.2f}" y2="{cy+d*math.sin(a1):.2f}" '
                f'stroke="{rnd.choice(COLORS)}" stroke-width="{.08+.7*k:.2f}" stroke-linecap="round" opacity="{min(1, rnd.uniform(.3,.75)+k):.2f}"/>')
    return out

def trails(rnd, cx, cy, n):  # 長曝光星軌
    out = ''
    for _ in range(n):
        r, a, k = rnd.uniform(3, 52), rnd.uniform(0, 6.283), rnd.random() ** 4
        b = a + rnd.uniform(.15, .8)
        out += (f'<path d="M{cx+r*math.cos(a):.2f} {cy+r*math.sin(a):.2f}A{r:.2f} {r:.2f} 0 0 1 {cx+r*math.cos(b):.2f} {cy+r*math.sin(b):.2f}" fill="none" '
                f'stroke="{rnd.choice(COLORS)}" stroke-width="{.12+.55*k:.2f}" stroke-linecap="round" opacity="{min(1, rnd.uniform(.3,.7)+k):.2f}"/>')
    return out

R = random.Random
designs = []
def add(code, name, desc, sky, body):
    open(f'design/logo-sky-{code}.svg', 'w').write(svg(sky, body))
    designs.append((f'{code.upper()}. {name}', desc, f'logo-sky-{code}.svg'))

r = R(61)
add('m', '銀河亮星', 'H 加 K：銀河中心一顆散射的亮星', [(0,'#03040f'),(1,'#1b1b4a')],
    cloud(32,32,40,8,'#6d7cff',.4)+cloud(36,28,20,5,'#c59bff',.45)+dust+stars(r,800,(58,6))+halo(33,31,26,'blue',.8)+rays(r,33,31,36,7,28,.2,.35)+bright(33,31,1.7,'blue'))
r = R(62)
add('n', '金色散射', 'K 的暖色版，像黃昏的第一顆星', [(0,'#0b0a24'),(.6,'#2a1b45'),(1,'#6b3f55')],
    cloud(34,34,32,12,'#ff9a7a',.28)+dust+halo(36,26,32,'warm',.8)+halo(16,46,15,'pink',.55)+rays(r,36,26,46,8,32,.22,.32)+stars(r,650,(58,9))+bright(36,26,1.8,'warm')+bright(16,46,.8,'pink'))
r = R(63)
add('o', '極光銀河', 'H 換成青綠色，跟網站的點綴色呼應', [(0,'#02080f'),(1,'#0c2a38')],
    cloud(32,32,40,9,'#2dd4bf',.36)+cloud(40,26,20,5,'#7cf7c8',.3)+cloud(22,42,18,5,'#8b5cf6',.45)+dust+cloud(33,32,24,1.3,'#02060d',.5)+stars(r,850,(58,6))+bright(15,15,1.3,'blue')+bright(50,46,.9,'warm'))
r = R(64)
add('p', '漩渦星塵', 'L 轉起來，像被吸進銀河中心', [(0,'#070720'),(1,'#15103d')],
    cloud(32,32,18,18,'#a06bff',.5)+halo(32,32,24,'blue',.8)+flying(r,32,32,700,44,1.3)+bright(32,32,1.5,'blue'))
r = R(65)
add('q', '流星雨', 'L 改成從右上角灑下來', [(0,'#050a24'),(1,'#2a2260')],
    cloud(46,18,26,14,'#6d7cff',.45)+dust+stars(r,400,(54,7))+halo(54,8,26,'blue',.85)+flying(r,54,8,260,70,0,(1.6,3.15))+bright(54,8,1.5,'blue'))
r = R(66)
add('r', '星軌', '長時間曝光，星星繞著中心畫圈', [(0,'#040720'),(1,'#1c1c52')],
    cloud(30,30,22,22,'#5566dd',.3)+halo(30,28,14,'blue',.8)+trails(r,30,28,330)+bright(30,28,1,'blue'))
r = R(67)
A = [(17,47),(32,16),(47,47)]
add('s', '星空 A', '三顆散射亮星連成 A，接回原本的 logo', [(0,'#05061c'),(1,'#241a5c')],
    cloud(32,34,34,11,'#8b5cf6',.3)+dust+stars(r,600,(58,9))
    +'<path d="M17 47L32 16L47 47M24.3 32H39.7" transform="translate(0 0)" fill="none" stroke="#cfe0ff" stroke-width=".7" opacity=".55"/>'
    +''.join(halo(x,y,13,t,.85)+bright(x,y,s,t) for (x,y),t,s in zip(A,['blue','blue','pink'],[1.2,1.6,1.2])))

def card(name, desc, src):
    img = lambda s: f'<img src="{src}" width="{s}" height="{s}" alt="">'
    return f'<section class="panel"><h3>{name}</h3><p>{desc}</p><div class="sizes">{img(220)}{img(32)}{img(16)}</div></section>'
kept = [('K. 星光散射', '你喜歡的', 'logo-sky-scatter.svg'), ('H. 銀河', '你喜歡的', 'logo-sky-milkyway.svg'), ('L. 放射星塵', '你覺得特別的', 'logo-sky-burst.svg')]
page = open('design/logos-sky.html').read()
head = page[:page.index('<div class="cards">')]
open('design/logos-sky2.html', 'w').write(head + '<div class="cards">\n' + '\n'.join(card(*d) for d in designs + kept) + '\n</div></main>\n</body>\n</html>\n')
