import random, sys, pathlib

OUT = pathlib.Path(sys.argv[1])
BG = ('<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26272D"/>'
      '<stop offset="1" stop-color="#0E0F12"/></linearGradient></defs>'
      '<rect x="100" y="100" width="824" height="824" rx="185" fill="url(#bg)"/>'
      '<rect x="101.5" y="101.5" width="821" height="821" rx="183.5" fill="none" stroke="#FFFFFF" stroke-opacity=".08" stroke-width="3"/>')

# F = full cell, a = outer corner cut (missing TR), b = outer corner cut (missing BR),
# c = hole corner fill (keep TL,TR,BR), d = hole corner fill (keep TR,BR,BL)
APP_GRID = [
    "FFFFFFFa",
    "FFFFFFFF",
    "FF...cFF",
    "FF...dFF",
    "FFFFFFFF",
    "FFFFFFFb",
    "FF......",
    "FF......",
    "FF......",
    "FF......",
]
BAR_GRID = [
    "FFFFa",
    "F..cF",
    "F..dF",
    "FFFFb",
    "F....",
    "F....",
    "F....",
]

def corners(x, y, s):
    return {"TL": (x, y), "TR": (x + s, y), "BR": (x + s, y + s), "BL": (x, y + s)}

def shrink(pts, k):
    cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
    return [(cx + (px - cx) * k, cy + (py - cy) * k) for px, py in pts]

def poly(pts, fill, op=1):
    d = " ".join(f"{px:.2f},{py:.2f}" for px, py in pts)
    o = "" if op == 1 else f' fill-opacity="{op:.2f}"'
    return f'<polygon points="{d}" fill="{fill}"{o} stroke-linejoin="round"/>'

def quarter(x, y, s, corner, fill, op, g):
    # quarter circle centred on `corner` of the cell, radius s - g
    r = s - g
    cx, cy = corners(x, y, s)[corner]
    sx = 1 if corner in ("TL", "BL") else -1
    sy = 1 if corner in ("TL", "TR") else -1
    p1 = (cx + sx * r, cy); p2 = (cx, cy + sy * r)
    sweep = 1 if sx * sy > 0 else 0
    o = "" if op == 1 else f' fill-opacity="{op:.2f}"'
    return (f'<path d="M{cx:.2f} {cy:.2f} L{p1[0]:.2f} {p1[1]:.2f} A{r:.2f} {r:.2f} 0 0 {sweep} '
            f'{p2[0]:.2f} {p2[1]:.2f} Z" fill="{fill}"{o}/>')

def lerp(c1, c2, t):
    a = [int(c1[i:i + 2], 16) for i in (1, 3, 5)]; b = [int(c2[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(a[i] + (b[i] - a[i]) * t):02X}" for i in range(3))

def gradient(stops, t):
    t = max(0, min(1, t)); n = len(stops) - 1
    i = min(int(t * n), n - 1)
    return lerp(stops[i], stops[i + 1], t * n - i)

def build(grid, x0, y0, s, k, style, seed, mono_fill):
    rnd = random.Random(seed)
    rows, cols = len(grid), len(grid[0])
    out = []
    for r, line in enumerate(grid):
        for c, ch in enumerate(line):
            if ch == ".":
                continue
            x, y = x0 + c * s, y0 + r * s
            C = corners(x, y, s)
            t = (c / (cols - 1) * 0.45 + r / (rows - 1) * 0.55)

            def color():
                if style == "mono":
                    return mono_fill, rnd.choice([1, .86, .72, .58, .93])
                if style == "grad":
                    col = gradient(["#7DD3FC", "#4F8CFF", "#8B5CF6"], t + rnd.uniform(-.08, .08))
                    return col, rnd.choice([1, .9, .78])
                if mono_fill != "#fff":   # mixed, template version
                    return mono_fill, rnd.choice([1, .8, .6])
                col = gradient(["#FFFFFF", "#9CC0FF", "#4F8CFF"], t + rnd.uniform(-.1, .1))
                return col, 1

            if ch in "abcd":
                keep = {"a": ("TL", "BL", "BR"), "b": ("TL", "TR", "BL"),
                        "c": ("TL", "TR", "BR"), "d": ("TR", "BR", "BL")}[ch]
                f, o = color()
                if style == "mix" and ch in "ab":
                    corner = "BL" if ch == "a" else "TL"
                    out.append(quarter(x, y, s, corner, f, o, s * (1 - k) * 0.6))
                else:
                    out.append(poly(shrink([C[p] for p in keep], k), f, o))
                continue

            kind = "tri2"
            if style == "mix":
                kind = rnd.choice(["tri2", "tri2", "sq", "tri4", "qc"])
            if kind == "sq":
                f, o = color(); out.append(poly(shrink([C["TL"], C["TR"], C["BR"], C["BL"]], k), f, o))
            elif kind == "tri4":
                m = (x + s / 2, y + s / 2)
                for a, b in (("TL", "TR"), ("TR", "BR"), ("BR", "BL"), ("BL", "TL")):
                    f, o = color(); out.append(poly(shrink([C[a], C[b], m], k * 0.92), f, o))
            elif kind == "qc":
                f, o = color()
                out.append(quarter(x, y, s, rnd.choice(["TL", "TR", "BR", "BL"]), f, o, s * (1 - k) * 0.6))
                # fill the rest of the cell faintly so the stroke stays solid
                f2, _ = color(); out.append(poly(shrink([C["TL"], C["TR"], C["BR"], C["BL"]], k), f2, .22))
            else:
                if (r + c) % 2 == 0:
                    t1, t2 = ("TL", "TR", "BR"), ("TL", "BR", "BL")
                else:
                    t1, t2 = ("TL", "TR", "BL"), ("TR", "BR", "BL")
                for tri in (t1, t2):
                    f, o = color(); out.append(poly(shrink([C[p] for p in tri], k), f, o))
    return "".join(out)

def write(name, app_body, bar_body):
    (OUT / f"{name}-app.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{BG}{app_body}</svg>')
    (OUT / f"{name}-menubar.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">{bar_body}</svg>')

# app: 8 x 10 cells of 56 -> 448 x 560, centred
AX, AY, AS = 288, 232, 56
# menubar: 5 x 7 cells of 4.2 -> 21 x 29.4, centred
BX, BY, BS = 7.5, 3.3, 4.2

write("tri-p-mono",
      build(APP_GRID, AX, AY, AS, 0.84, "mono", 3, "#fff"),
      build(BAR_GRID, BX, BY, BS, 0.80, "mono", 3, "#000"))
write("tri-p-gradient",
      build(APP_GRID, AX, AY, AS, 0.84, "grad", 5, "#fff"),
      build(BAR_GRID, BX, BY, BS, 0.80, "mono", 5, "#000"))
write("tri-p-mixed",
      build(APP_GRID, AX, AY, AS, 0.84, "mix", 11, "#fff"),
      build(BAR_GRID, BX, BY, BS, 0.80, "mix", 11, "#000"))
print("ok")
