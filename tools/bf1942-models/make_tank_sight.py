import re, math, sys
# Writes the Sherman sight reticles (features/tank-sight): the owner's drawing
# with its range rows moved to each round's drop. Run: python3 make_tank_sight.py
SRC='/Users/espen/Claude/sherman-sight.svg'
OUT='/Users/espen/Claude/ww2-game/bfstats/tools/bf1942-models/viewer-4x/ui/assets/sights/'
def drop(speed,k,R,g=9.81):
    x=y=0.0; vx=speed; vy=0.0; h=1/480; t=0
    while x<R and t<30:
        s=math.hypot(vx,vy); vx-=k*s*vx*h; vy-=(k*s*vy+g)*h; x+=vx*h; y+=vy*h; t+=h
    return -y
UPD=924.92/12  # units per degree
# The bore cross: the owner's drawing has it 3.8 degrees up (247.7), so the eye
# looked low for every shot; moved to the glass's centre (2026-12-07, the owner:
# "I'd rather want that in the middle instead of feeling like I'm aiming super
# far down"). Everything under it moves down with it; rows past the glass go.
DRAWN_CROSS=247.7
CROSS=540.0
SHIFT=CROSS-DRAWN_CROSS
def rows(speed,k):
    return {R: CROSS+math.degrees(math.atan(drop(speed,k,R)/R))*UPD for R in (400,800,1200,1600,2000,2400,2800,3200,4200)}
def make(speed,k,name,title):
    src=open(SRC).read()
    r=rows(speed,k)
    # A row past the circle's bottom (a slow gun's long ranges) is left out.
    inside = lambda y: y < 540+462.46-30
    old_rows=[296.0,344.31,392.62,440.92,500.13,559.33,634.06,716.64]
    new_rows=[r[R] for R in (400,800,1200,1600,2000,2400,2800,3200)]
    r42=r[4200]
    lines=re.findall(r'<line class="cls-1" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/>', src)
    ticks={}
    for x1,y1,x2,y2 in lines:
        if y1==y2 and float(y1) in old_rows: ticks.setdefault(float(y1),[]).append((float(x1),float(x2)))
    out=['    <circle class="cls-1" cx="540" cy="540" r="462.46"/>',
         f'    <line class="cls-1" x1="540" y1="{213.06+SHIFT:.2f}" x2="540" y2="{min(279.22+SHIFT,new_rows[0]-8):.2f}"/>',
         f'    <line class="cls-1" x1="506.07" y1="{CROSS:.2f}" x2="575.1" y2="{CROSS:.2f}"/>']
    for o,n in zip(old_rows,new_rows):
        if not inside(n): continue
        for x1,x2 in ticks[o]: out.append(f'    <line class="cls-1" x1="{x1}" y1="{n:.2f}" x2="{x2}" y2="{n:.2f}"/>')
    show42 = r42 < 540+462.46-30
    if show42:
        for x1,x2 in ticks[559.33]: out.append(f'    <line class="cls-1" x1="{x1}" y1="{r42:.2f}" x2="{x2}" y2="{r42:.2f}"/>')
    stops=[y for y in new_rows if inside(y)]+([r42] if show42 else [])
    for a,b in zip(stops,stops[1:]):
        if b-a>10: out.append(f'    <line class="cls-1" x1="540" y1="{a+4:.2f}" x2="540" y2="{b-4:.2f}"/>')
    y=stops[-1]+24
    while y+40<=963.08:
        out.append(f'    <line class="cls-1" x1="540" y1="{y:.2f}" x2="540" y2="{min(y+65,963.08):.2f}"/>'); y+=90
    lab={'8':(800,[298.53,767.54]),'16':(1600,[285.03,761.4]),'24':(2400,[380.41,670.41]),'32':(3200,[380.24,670.41])}
    if show42: lab['42']=(4200,[380.24,670.41])
    texts=[]
    for t,(R,xs) in lab.items():
        if not inside(r[R]): continue
        for x in xs: texts.append(f'    <text class="cls-6" transform="translate({x} {r[R]+9:.2f})"><tspan x="0" y="0">{t}</tspan></text>')
    texts.append(f'    <text class="cls-6" transform="translate(522 {985:.2f})"><tspan x="0" y="0">{title}</tspan></text>')
    head=src[:src.index('<g>')]
    open(OUT+name,'w').write(head+'<g>\n'+'\n'.join(out)+'\n  </g>\n  <g>\n'+'\n'.join(texts)+'\n  </g>\n</svg>\n')
    return {R: round(v,2) for R,v in r.items()}
# Every gun with the real-flight law (viewer-4x/ballistics.js TANK_GUNS): the
# Sherman's own two, and the same drawing for the rest until the owner draws
# theirs (2026-11-24), the rows moved to each gun's own shells.
GUNS = {
    'sherman': ((619, 1.2e-4), (463, 1.5e-4)),
    'panzeriv': ((740, 1.1e-4), (485, 1.5e-4)),
    'tiger': ((773, 0.9e-4), (820, 1.2e-4)),
    't34': ((662, 1.3e-4), (680, 1.5e-4)),
    't34-85': ((792, 1.0e-4), (793, 1.3e-4)),
    'chi-ha': ((349, 2.0e-4), (349, 2.2e-4)),
    'm10': ((792, 1.0e-4), (853, 1.3e-4)),
    'pak40': ((790, 1.0e-4), (550, 1.5e-4)),
}
for key, (ap, he) in GUNS.items():
    a = 'sherman-m70f.svg' if key == 'sherman' else f'{key}-ap.svg'
    h = 'sherman-m70f-he.svg' if key == 'sherman' else f'{key}-he.svg'
    print(key, 'AP', make(*ap, a, 'AP'))
    print(key, 'HE', make(*he, h, 'HE'))
