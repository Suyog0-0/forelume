"""
Builds src/assets/aircraft.glb: a generic twin-jet with no operator's marks, and the flight deck inside its nose.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/models/aircraft.py -- /tmp/aircraft.glb [preview_dir]
    npx @gltf-transform/cli weld /tmp/aircraft.glb /tmp/w.glb
    npx @gltf-transform/cli quantize /tmp/w.glb src/assets/aircraft.glb --quantize-normal 8 --quantize-color 8   (three reads it without a decoder)

Proportions follow a common single-aisle type (37.6 m long, 35 m span, 3.95 m wide). The windows are cut through one
shell, so what is glass outside is the same glass from the seat. Light from the sky through those windows is baked into
the cabin's vertex colours; there are no textures. Axes: nose +Y, right +X, up +Z, the ground at 0 under the main gear.
"""
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index("--") + 1:]
OUT, PREVIEW = args[0], (args[1] if len(args) > 1 else None)
GEAR = 17.7  # metres from the nose to the main wheels
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def material(name, rgb, rough=0.5, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    return m
MAT = {n: material(n, *a) for n, a in {
    "paint": ((0.80, 0.81, 0.82), 0.32), "belly": ((0.50, 0.52, 0.54), 0.4), "fin": ((0.045, 0.085, 0.15), 0.35), "metal": ((0.62, 0.63, 0.65), 0.28, 0.9),
    "wing": ((0.52, 0.54, 0.56), 0.42, 0.2), "dark": ((0.03, 0.032, 0.036), 0.6), "tyre": ((0.018, 0.018, 0.02), 0.85), "glass": ((0.02, 0.025, 0.03), 0.05), "port": ((0.015, 0.02, 0.028), 0.12),
    "liner": ((0.30, 0.315, 0.33), 0.8), "trim": ((0.10, 0.108, 0.118), 0.7), "panel": ((0.075, 0.083, 0.095), 0.62), "shield": ((0.022, 0.023, 0.026), 0.92),
    "seat": ((0.045, 0.055, 0.075), 0.95), "screen": ((0.004, 0.005, 0.007), 0.16), "key": ((0.55, 0.57, 0.58), 0.5), "knob": ((0.15, 0.16, 0.17), 0.4), "lens": ((0.02, 0.03, 0.04), 0.1),
}.items()}

# ---- The body, as a function -------------------------------------------------------------------
# metres from the nose, half width, top, bottom
ST = [(0, .02, 3.17, 3.13), (.12, .40, 3.50, 2.80), (.45, .79, 3.83, 2.46), (.95, 1.13, 4.12, 2.20), (1.45, 1.36, 4.42, 2.04), (1.95, 1.53, 4.80, 1.92), (2.45, 1.655, 5.14, 1.83),
      (3.0, 1.755, 5.40, 1.76), (3.8, 1.855, 5.61, 1.71), (4.8, 1.93, 5.75, 1.69), (6.2, 1.975, 5.82, 1.68), (9, 1.975, 5.82, 1.68), (18, 1.975, 5.82, 1.68), (25, 1.975, 5.82, 1.70), (28, 1.90, 5.82, 2.05),
      (31, 1.60, 5.76, 2.78), (34, 1.06, 5.52, 3.62), (36.2, .52, 5.14, 4.18), (37.2, .24, 4.88, 4.42), (37.57, .10, 4.75, 4.55)]
def spline(xs, ys):
    n = len(xs); d = [(ys[i+1]-ys[i])/(xs[i+1]-xs[i]) for i in range(n-1)]
    m = [d[0]] + [0 if d[i-1]*d[i] <= 0 else 2*d[i-1]*d[i]/(d[i-1]+d[i]) for i in range(1, n-1)] + [d[-1]]
    def f(x):
        i = max(0, min(n-2, next((k for k in range(n-1) if x <= xs[k+1]), n-2))); h = xs[i+1]-xs[i]; t = min(1, max(0, (x-xs[i])/h))
        return (2*t**3-3*t**2+1)*ys[i] + (t**3-2*t**2+t)*h*m[i] + (3*t**2-2*t**3)*ys[i+1] + (t**3-t**2)*h*m[i+1]
    return f
# The nose is round, so it is interpolated against the square root of the distance from its tip.
q = [math.sqrt(s[0]) for s in ST]; fw, ft, fb = (spline(q, [s[k] for s in ST]) for k in (1, 2, 3))
W, T, B = (lambda s, f=f: f(math.sqrt(max(0, s))) for f in (fw, ft, fb))
def ring(s, a, inset=0.0):
    """Point on the body at station s, angle a from the top, clockwise seen from behind."""
    w, t, b = W(s)-inset, T(s)-inset, B(s)+inset; c, h = (t+b)/2, (t-b)/2
    return Vector((w*math.sin(a), GEAR-s, c+h*math.cos(a)))
def hull_x(s, z, inset=0.0):
    w, t, b = W(s)-inset, T(s)-inset, B(s)+inset; c, h = (t+b)/2, (t-b)/2
    return w*math.sqrt(max(0.0, 1-((z-c)/h)**2))
def hull_normal(p, inside=False):
    def F(x, y, z):
        s = GEAR-y; w, t, b = W(s), T(s), B(s); return (x/w)**2 + ((z-(t+b)/2)/((t-b)/2))**2
    e = 0.01; n = Vector((F(p.x+e, p.y, p.z)-F(p.x-e, p.y, p.z), F(p.x, p.y+e, p.z)-F(p.x, p.y-e, p.z), F(p.x, p.y, p.z+e)-F(p.x, p.y, p.z-e))).normalized()
    return -n if inside else n

def link(me, name, *mats):
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    for m in mats: me.materials.append(MAT[m])
    return o
def mesh(name, verts, faces, *mats, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    for p in me.polygons: p.use_smooth = smooth
    return link(me, name, *mats)
def loft(name, rings, *mats, caps=(True, True), closed=True, smooth=True):
    n = len(rings[0]); v = [p for r in rings for p in r]; f = []
    for i in range(len(rings)-1):
        for k in range(n if closed else n-1):
            a, b = i*n+k, i*n+(k+1) % n; f.append((a, b, b+n, a+n))
    if caps[0]: f.append(tuple(range(n-1, -1, -1)))
    if caps[1]: f.append(tuple((len(rings)-1)*n+k for k in range(n)))
    o = mesh(name, v, f, *mats, smooth=smooth); fix(o); return o
def fix(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
def apply(o):
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    o.select_set(False)
def rounded(pts, r, n=5):
    """A polygon with its corners rounded."""
    out = []
    for i, p in enumerate(pts):
        p = Vector(p); a, b = Vector(pts[i-1]), Vector(pts[(i+1) % len(pts)]); u, v = (a-p).normalized(), (b-p).normalized()
        s, e = p+u*r, p+v*r
        for k in range(n+1): t = k/n; out.append((s*(1-t)**2 + p*2*t*(1-t) + e*t*t))
    return out
def prism(name, outline, place):
    """outline in 2D, place(u, v, k) for k = 0, 1 gives its two ends."""
    n = len(outline); v = [place(p[0], p[1], k) for k in (0, 1) for p in outline]
    f = [(k, (k+1) % n, n+(k+1) % n, n+k) for k in range(n)] + [tuple(range(n-1, -1, -1)), tuple(range(n, 2*n))]
    o = mesh(name, v, f); fix(o); return o

# ---- Windows: the same cutters make the openings and the panes -----------------------------------
def s_at(x, z):
    """The station where the body is x wide at height z: it carries an outline drawn from the front round to the side."""
    a, b = .3, 6.0
    for _ in range(40):
        m = (a+b)/2; a, b = (m, b) if hull_x(m, z) < x else (a, m)
    return a
FRONT = [(.04, 4.36), (.78, 4.27), (.95, 4.50), (.93, 4.88), (.04, 5.04)]
PILLAR = .13
SLIDE = [(s_at(.80, 4.26)+PILLAR+.06, 4.25), (2.98, 4.18), (2.98, 4.985), (s_at(.93, 4.93)+PILLAR+.02, 4.955), (s_at(.95, 4.52)+PILLAR, 4.52)]
AFT = [(3.09, 4.18), (4.02, 4.25), (3.82, 4.82), (3.09, 4.965)]
def cutters(grow=0.0):
    out = []
    for side in (1, -1):
        def scaled(pts):
            c = sum((Vector(p) for p in pts), Vector((0, 0)))/len(pts); return rounded([Vector(p)+(Vector(p)-c).normalized()*grow for p in pts], .07)
        out.append(prism(f"cF{side}", scaled(FRONT), lambda u, v, k: (side*u, GEAR-(0.6 if k else 2.9), v)))
        for nm, pts in (("S", SLIDE), ("A", AFT)): out.append(prism(f"c{nm}{side}", scaled(pts), lambda u, v, k: (side*(2.3 if k else .78), GEAR-u, v)))
    return out

# ---- Nose: a solid shell, openings cut right through, then split into skin, lining and reveals -----
N = 72
def stations(a, b, step): k = max(1, round((b-a)/step)); return [a+(b-a)*i/k for i in range(k+1)]
WALL, CUT = .085, 4.75
nose_s = [0.0, .02, .06, .12, .2, .32, .45, .6, .78] + stations(.95, CUT, .075)
def tube(name, sts, inset, *mats, caps=(False, False)): return loft(name, [[ring(max(s, 1e-4), 2*math.pi*k/N, inset) for k in range(N)] for s in sts], *mats, caps=caps)
def boolean(o, tools, op="DIFFERENCE"):
    for c in tools:
        m = o.modifiers.new("b", "BOOLEAN"); m.object = c; m.operation = op; m.solver = "EXACT"
    apply(o)
outer = [[ring(max(s, 1e-4), 2*math.pi*k/N) for k in range(N)] for s in nose_s]
inner_s = [s for s in nose_s if s > .9]
inner = [[ring(s, 2*math.pi*k/N, WALL) for k in range(N)] for s in inner_s]
v = [p for r in outer for p in r] + [p for r in inner for p in r]; no, ni = len(outer), len(inner); f = []
for i in range(no-1):
    for k in range(N): a, b = i*N+k, i*N+(k+1) % N; f.append((a, b, b+N, a+N))
for i in range(ni-1):
    for k in range(N): a, b = (no+i)*N+k, (no+i)*N+(k+1) % N; f.append((a, a+N, b+N, b))
for k in range(N): a, b = (no-1)*N+k, (no-1)*N+(k+1) % N; c, d = (no+ni-1)*N+k, (no+ni-1)*N+(k+1) % N; f.append((a, b, d, c))
f.append(tuple(range(N-1, -1, -1))); f.append(tuple(no*N+k for k in range(N)))
shell = mesh("shell", v, f, "paint", "liner", "trim", "belly"); fix(shell)
cut = cutters(); boolean(shell, cut)
me = shell.data; normals = [None]*len(me.loops)
def level(p):
    s = GEAR-p.y; w, t, b = W(s), T(s), B(s); return math.sqrt((p.x/w)**2 + ((p.z-(t+b)/2)/((t-b)/2))**2)
for poly in me.polygons:
    c = poly.center; n = hull_normal(c); d = poly.normal.dot(n); out = level(c) > 1-.018/max(.3, W(GEAR-c.y))
    kind = 0 if (d > .8 and out) or GEAR-c.y < .2 else 1 if d < -.75 else 2
    poly.material_index = kind; poly.use_smooth = kind < 2
    for li in poly.loop_indices: normals[li] = hull_normal(me.vertices[me.loops[li].vertex_index].co, kind == 1) if kind < 2 else poly.normal.copy()
me.normals_split_custom_set(normals)
# The skin and the lining part ways, so the world outside and the cabin can be drawn apart.
def split(o, keep, name):
    d = o.copy(); d.data = o.data.copy(); d.name = name; scene.collection.objects.link(d)
    bm = bmesh.new(); bm.from_mesh(d.data); bmesh.ops.delete(bm, geom=[x for x in bm.faces if x.material_index not in keep], context="FACES"); bm.to_mesh(d.data); bm.free(); return d
skin = split(shell, {0}, "nose"); lining = split(shell, {1, 2}, "lining")
bpy.data.objects.remove(shell)

panes = []
for grow, depth, name in ((.012, .030, "glass"),):
    sheet = tube("sheet", stations(.95, 4.4, .12), depth, "glass"); m = sheet.modifiers.new("s", "SOLIDIFY"); m.thickness = .010; apply(sheet)
    for c in cutters(grow):
        o = sheet.copy(); o.data = sheet.data.copy(); scene.collection.objects.link(o); boolean(o, [c], "INTERSECT")
        bm = bmesh.new(); bm.from_mesh(o.data); gone = [x for x in bm.faces if x.normal.dot(hull_normal(x.calc_center_median())) < .7]; bmesh.ops.delete(bm, geom=gone, context="FACES"); bm.to_mesh(o.data); bm.free()
        ns = [hull_normal(o.data.vertices[l.vertex_index].co) for l in o.data.loops]
        for p in o.data.polygons: p.use_smooth = True
        if ns: o.data.normals_split_custom_set(ns)
        panes.append(o); bpy.data.objects.remove(c)
    bpy.data.objects.remove(sheet)
for c in cut: bpy.data.objects.remove(c)

# ---- The rest of the airframe --------------------------------------------------------------------
air = [skin]
air.append(tube("cabin", stations(CUT, 6.2, .5)[0:] + [9, 13, 18, 22, 25] + stations(26, 37, .9) + [37.57], 0, "paint", caps=(False, True)))
def airfoil(chord, thick, n=15):
    """Upper then lower surface, x from 0 (leading) to chord."""
    xs = [.5*(1-math.cos(math.pi*i/n)) for i in range(n+1)]
    y = lambda x: 5*thick*(.2969*math.sqrt(x)-.126*x-.3516*x*x+.2843*x**3-.1036*x**4)
    camber = lambda x: .018*4*x*(1-x)
    return [(x*chord, (camber(x)+y(x))*chord) for x in xs] + [(x*chord, (camber(x)-y(x))*chord) for x in reversed(xs[1:-1])]
def surface(name, secs, mat, sides=(1, -1)):
    """secs: span position, station of the leading edge, chord, height, thickness, cant from upright in degrees"""
    for side in sides:
        rings = []
        for x, le, ch, z, th, cant in secs:
            c = math.radians(cant); rings.append([Vector((side*(x-dz*math.sin(c)), GEAR-le-dx, z+dz*math.cos(c))) for dx, dz in airfoil(ch, th)])
        air.append(loft(f"{name}{side}", rings, mat))
surface("wing", [(.6, 11.2, 7.5, 2.42, .14, 3), (1.9, 11.9, 6.75, 2.55, .145, 4), (6.3, 14.35, 3.95, 2.98, .12, 5), (11.5, 17.1, 2.65, 3.45, .11, 5.5), (16.0, 19.45, 1.6, 3.92, .105, 8),
                 (16.55, 19.8, 1.48, 4.04, .10, 28), (16.95, 20.2, 1.32, 4.32, .095, 58), (17.2, 20.75, 1.1, 4.9, .09, 76), (17.45, 21.7, .62, 6.1, .09, 80)], "wing")
surface("tailplane", [(.3, 31.6, 4.3, 4.92, .11, 5), (6.2, 35.15, 1.5, 5.52, .10, 6)], "wing")
secs = [(5.35, 29.4, 6.9, .10), (6.1, 30.55, 5.45, .105), (11.35, 34.6, 2.15, .10), (11.58, 34.85, 1.8, .09), (11.68, 35.25, 1.15, .06)]
air.append(loft("finblade", [[Vector((dz, GEAR-le-dx, z)) for dx, dz in [(a, b-.018*4*(a/ch)*(1-a/ch)*ch) for a, b in airfoil(ch, th)]] for z, le, ch, th in secs], "fin"))
# Wing to body fairing
air.append(loft("fairing", [[Vector((w*math.sin(a), GEAR-s, 2.55+h*math.cos(a)*(1 if math.cos(a) < 0 else .6))) for a in [2*math.pi*k/28 for k in range(28)]] for s, w, h in
    [(9.4, .5, .72), (10.4, 1.4, 1.0), (11.8, 2.05, 1.14), (14, 2.2, 1.2), (17, 2.15, 1.18), (19.4, 1.75, 1.0), (21.6, .6, .75)]], "belly"))
def lathe(name, profile, at, mat, n=36, axis="y", caps=(False, False)):
    """profile: (distance aft, radius)"""
    return loft(name, [[Vector((at[0]+r*math.sin(a), at[1]-d, at[2]+r*math.cos(a))) for a in [2*math.pi*k/n for k in range(n)]] for d, r in profile], mat, caps=caps)
for side in (1, -1):
    e = (side*5.75, GEAR-10.6, 1.78)
    air += [lathe("cowl", [(.14, .90), (.03, .965), (0, 1.02), (.04, 1.075), (.18, 1.14), (.7, 1.21), (1.6, 1.225), (2.5, 1.14), (3.35, .96), (3.4, .90)], e, "paint"),
            lathe("lip", [(.16, .895), (.03, .962), (-.012, 1.02), (.035, 1.08), (.2, 1.152)], e, "metal"), lathe("duct", [(.14, .90), (.5, .875), (.95, .88)], e, "dark"),
            lathe("core", [(2.6, .74), (3.5, .66), (4.1, .50), (4.12, .45)], e, "metal"), lathe("cone", [(3.7, .36), (4.2, .30), (4.75, .04)], e, "metal", caps=(False, True)), lathe("void", [(3.3, .95), (3.3, .4)], e, "dark")]
    air.append(loft("pylon", [[Vector((e[0]+x*(1 if k else 1), GEAR-s, z)) for s, x in ((a, 0), (a+.5, .17), (b-.8, .17), (b, 0), (b-.8, -.17), (a+.5, -.17))] for k, (a, b, z) in enumerate([(11.0, 15.6, 2.75), (11.9, 17.2, 3.1)])], "paint", smooth=False))
    for x, s, z, l in ((3.0, 17.1, 2.35, 3.0), (7.6, 17.4, 2.86, 2.6), (11.2, 18.6, 3.2, 2.2)):
        air.append(loft("track", [[Vector((side*x+.15*r*math.sin(a), GEAR-(s+l*(u-.35)), z+.24*r*math.cos(a)-.05*u)) for a in [2*math.pi*k/10 for k in range(10)]] for u, r in ((0, .05), (.15, .7), (.45, 1), (.8, .6), (1, .05))], "wing"))
def spin(side):
    e = Vector((side*5.75, GEAR-10.6-.95, 1.78)); parts = [lathe("spinner", [(-.42, .02), (-.3, .13), (-.08, .24), (.05, .27)], e, "dark", 20, caps=(True, False))]
    v, f = [], []
    for k in range(22):
        a = 2*math.pi*k/22
        for r, tw, w in ((.22, .9, .10), (.55, .65, .15), (.88, .35, .17)):
            for u in (-1, 1):
                off = Vector((math.cos(a), 0, -math.sin(a)))*(u*w*math.cos(tw)*.75) + Vector((0, u*w*math.sin(tw), 0)); v.append(e+Vector((math.sin(a), 0, math.cos(a)))*r+off)
        b = k*6; f += [(b, b+1, b+3, b+2), (b+2, b+3, b+5, b+4)]
    parts.append(mesh("blades", v, f, "metal")); parts.append(lathe("back", [(.18, .88), (.181, .02)], e, "dark"))
    return parts, e
# Cabin windows and doors, laid on the skin
v, f = [], []
def tile(s0, s1, z0, z1, side, lift, r):
    base = len(v); pts = rounded([(s0, z0), (s1, z0), (s1, z1), (s0, z1)], r, 3)
    for s, z in pts: v.append(Vector((side*(hull_x(s, z)+lift), GEAR-s, z)))
    f.append(tuple(range(base, base+len(pts))) if side < 0 else tuple(range(base+len(pts)-1, base-1, -1)))
for side in (1, -1):
    for i in range(44):
        s = 7.6+i*.533
        if abs(s-15.9) < 2.0 and i % 8 == 0: continue
        tile(s-.115, s+.115, 4.12, 4.46, side, .010, .1)
    for s in (6.02, 27.62): tile(s-.07, s+.07, 4.36, 4.60, side, .010, .06)
ports = mesh("ports", v, f, "port", smooth=False); air.append(ports)
v, f = [], []
# A thin bright surround to each, which is what the eye picks up from afar.
for side in (1, -1):
    for i in range(44):
        s = 7.6+i*.533
        if abs(s-15.9) < 2.0 and i % 8 == 0: continue
        tile(s-.145, s+.145, 4.09, 4.49, side, .005, .125)
air.append(mesh("surrounds", v, f, "belly", smooth=False))
v, f = [], []
def frame_(s0, s1, z0, z1, side, w=.012):
    for a, b, c, d in ((s0, s1, z0, z0+w), (s0, s1, z1-w, z1), (s0, s0+w, z0, z1), (s1-w, s1, z0, z1)):
        k = 18
        for i in range(k if d-c > .5 else 1):
            lo, hi = c+(d-c)*i/(k if d-c > .5 else 1), c+(d-c)*(i+1)/(k if d-c > .5 else 1); n = len(v)
            for s, z in ((a, lo), (b, lo), (b, hi), (a, hi)): v.append(Vector((side*(hull_x(s, z)+.006), GEAR-s, z)))
            f.append((n, n+1, n+2, n+3) if side < 0 else (n+3, n+2, n+1, n))
for side in (1, -1):
    for s in (5.6, 27.2): frame_(s, s+.85, 3.35, 5.2, side)
    for s in (14.6, 15.6): frame_(s, s+.55, 3.75, 4.75, side)
for a, b in ((7.7, 9.5), (22.4, 24.2)): frame_(a, b, 2.25, 3.35, 1)
air.append(mesh("seams", v, f, "belly", smooth=False))

def cyl(a, b, r, mat, n=14, r2=None):
    a, b = Vector(a), Vector(b); d = (b-a).normalized(); u = d.orthogonal().normalized(); w = d.cross(u)
    return loft("c", [[p+(u*math.sin(t)+w*math.cos(t))*rr for t in [2*math.pi*k/n for k in range(n)]] for p, rr in ((a, r), (b, r if r2 is None else r2))], mat)
def wheel(x, y, z, r, w):
    prof = [(-w/2, r*.55), (-w/2, r*.86), (-w*.36, r*.98), (0, r), (w*.36, r*.98), (w/2, r*.86), (w/2, r*.55)]
    rings = [[Vector((x+d, y+rr*math.sin(a), z+rr*math.cos(a))) for a in [2*math.pi*k/28 for k in range(28)]] for d, rr in prof]
    return [loft("tyre", rings, "tyre", caps=(False, False)), cyl((x-w*.42, y, z), (x+w*.42, y, z), r*.56, "metal", 20), cyl((x-w*.47, y, z), (x+w*.47, y, z), r*.2, "dark", 10)]
def slab(c, size, mat, rot=None, bevel=0.0, seg=2):
    c, h = Vector(c), Vector(size)/2; v = [Vector((sx*h.x, sy*h.y, sz*h.z)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    if rot is not None: v = [rot @ p for p in v]
    o = mesh("slab", [p+c for p in v], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, smooth=False); fix(o)
    if bevel:
        m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = seg; m.limit_method = "NONE"; apply(o)
        for p in o.data.polygons: p.use_smooth = True
        m = o.modifiers.new("n", "WEIGHTED_NORMAL"); m.keep_sharp = False; apply(o)
    return o
# What stands out from the skin: aerials, probes, the tail's exhaust
for s, z, h, up in ((8.8, 5.82, .30, 1), (20.6, 5.82, .30, 1), (9.6, 1.68, .24, -1), (23.2, 1.69, .20, -1)):
    air.append(loft("aerial", [[Vector((w*x, GEAR-s-d0-d, z+up*k)) for x, d in ((0, 0), (1, .10), (0, l), (-1, .10))] for k, w, d0, l in ((-.02, .022, 0, .34), (h*.6, .016, .08, .30), (h, .008, .16, .28))], "belly", smooth=False))
for side in (1, -1):
    for s, z in ((2.35, 2.95), (2.62, 3.25)): air.append(cyl((side*(hull_x(s, z)-.01), GEAR-s, z), (side*(hull_x(s, z)+.09), GEAR-s, z-.01), .012, "metal", 8)); air.append(cyl((side*(hull_x(s, z)+.085), GEAR-s-.03, z-.01), (side*(hull_x(s, z)+.085), GEAR-s+.16, z-.01), .010, "metal", 8, .006))
air.append(lathe("exhaust", [(-.03, .115), (-.03, .07), (-.3, .06)], (0, GEAR-37.57, 4.65), "dark", 16))
ny = GEAR-5.07
gearN = [cyl((0, ny, .42), (0, ny+.12, 2.2), .075, "metal"), cyl((-.3, ny, .38), (.3, ny, .38), .045, "metal"), cyl((0, ny, .95), (0, ny+.75, 2.15), .035, "metal")] + wheel(.23, ny, .38, .38, .2) + wheel(-.23, ny, .38, .38, .2) + \
        [slab((.34, ny+.1, 1.78), (.02, 1.5, .55), "paint"), slab((-.34, ny+.1, 1.78), (.02, 1.5, .55), "paint"), cyl((.1, ny+.16, 1.35), (.1, ny+.24, 1.36), .09, "key"), cyl((-.1, ny+.16, 1.35), (-.1, ny+.24, 1.36), .09, "key")]
def gearM(side):
    x = side*3.8
    return [cyl((x, 0, .6), (x-side*.12, .05, 2.6), .13, "metal"), cyl((x-.45, 0, .58), (x+.45, 0, .58), .07, "metal"), cyl((x, 0, 1.3), (x-side*1.35, .1, 2.35), .05, "metal"), cyl((x, 0, 1.0), (x, .7, 2.5), .04, "metal"),
            slab((x+side*.3, 0, 1.75), (.03, .9, 1.35), "belly")] + wheel(x+.42, 0, .58, .58, .36) + wheel(x-.42, 0, .58, .58, .36)

# ---- The flight deck -----------------------------------------------------------------------------
Y = lambda s: GEAR-s
deck = [lining]
FLOOR = 3.42
# Floor and the bulkhead behind, cut to the lining
def fill(name, pts, mat): return mesh(name, pts, [tuple(range(len(pts)))], mat, smooth=False)
fl = stations(1.5, CUT, .25)
deck.append(loft("floor", [[Vector((-hull_x(s, FLOOR, WALL)*(1-2*k/12), Y(s), FLOOR)) for k in range(13)] for s in fl], "shield", caps=(False, False), closed=False, smooth=False))
for p in deck[-1].data.polygons:
    if p.normal.z < 0: p.flip()
deck.append(loft("bulkhead", [[Vector((ring(CUT-.02, math.pi*2*k/N, WALL).x*u, Y(CUT-.02), 3.75+(ring(CUT-.02, math.pi*2*k/N, WALL).z-3.75)*u)) for k in range(N)] for u in (1.0, .75, .5, .25, .01)], "liner", caps=(False, False), smooth=False))
for p in deck[-1].data.polygons:
    if p.normal.y < 0: p.flip()
deck.append(slab((0, Y(CUT-.05), 4.33), (.72, .03, 1.82), "trim", bevel=.03))
deck.append(slab((.27, Y(CUT-.085), 4.3), (.03, .05, .14), "metal", bevel=.008))
tilt = Matrix.Rotation(math.radians(-14), 3, "X")  # the panel leans away at the top

# Main panel with six screens, and the hood over it
def facing(c, size, mat, bevel=.006): return slab(c, size, mat, tilt, bevel)
P = lambda x, up, outw=0: Vector((x, Y(2.02), 4.02)) + tilt @ Vector((0, -outw, up))
deck.append(facing(P(0, 0, -.06), (2.12, .10, .62), "panel", .02))
screens = []
for i, (x, w, h, z) in enumerate([(-.82, .32, .25, .09), (-.45, .32, .25, .09), (0, .30, .22, .12), (0, .30, .22, -.14), (.45, .32, .25, .09), (.82, .32, .25, .09)]):
    deck.append(facing(P(x, z, .002), (w+.035, .022, h+.035), "trim", .008))
    c = P(x, z, .0145); hw, hh = w/2, h/2; o = mesh(f"screen{i}", [c+tilt @ Vector((a*hw, 0, b*hh)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], "screen", smooth=False)
    uv = o.data.uv_layers.new(name="UVMap")
    # Each screen has its own sixth of one picture.
    for li, (a, b) in zip(range(4), ((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[li].uv = ((i % 3+a)/3, 1-(i//3+1-b)/2)
    screens.append(o)
# Hood: a soft shelf swept across, thicker in the middle, its lip toward the crew
def hood(x):
    k = abs(x)/1.2; back, front = 1.56+.16*k**2, 2.13-.03*k; z = 4.385-.035*k**2
    prof = [(back, z-.05), (back, z-.012), (back+.1, z+.012), ((back+front)/2, z+.028), (front-.06, z+.018), (front-.012, z-.004), (front, z-.03), (front-.004, z-.082), (front-.03, z-.096), (front-.08, z-.09), (back+.2, z-.085)]
    return [Vector((math.copysign(min(abs(x), hull_x(s, zz, WALL)-.004), x), Y(s), zz)) for s, zz in prof]
xs = [-1.2+2.4*i/32 for i in range(33)]; deck.append(loft("hood", [hood(x) for x in xs], "shield"))
deck.append(slab((0, Y(2.135), 4.345), (.86, .05, .078), "panel", bevel=.012))
for i in range(4): deck.append(cyl((-.27+i*.18, Y(2.16), 4.333), (-.27+i*.18, Y(2.185), 4.333), .017, "knob", 16)); deck.append(slab((-.27+i*.18, Y(2.162), 4.364), (.095, .004, .022), "screen"))
# Pedestal between the seats
ped = [Vector((0, Y(s), z)) for s, z in ((1.96, FLOOR), (1.96, 3.80), (2.06, 3.84), (2.38, 3.99), (3.02, 3.97), (3.06, 3.93), (3.06, FLOOR))]
deck.append(loft("pedestal", [[Vector((x, p.y, p.z)) for p in ped] for x in (-.235, .235)], "panel", smooth=False)); m = deck[-1].modifiers.new("b", "BEVEL"); m.width = .018; m.segments = 2; apply(deck[-1])
for x in (-.12, .12):
    deck.append(slab((x, Y(2.21), 3.925), (.19, .28, .02), "trim", Matrix.Rotation(math.radians(-22.6), 3, "X"), .006)); deck.append(slab((x, Y(2.165), 3.952), (.15, .12, .006), "screen", Matrix.Rotation(math.radians(-22.6), 3, "X")))
    deck.append(cyl((x*.45, Y(2.5), 3.97), (x*.45, Y(2.42), 4.12), .011, "metal")); deck.append(slab((x*.45, Y(2.415), 4.13), (.05, .035, .045), "key", bevel=.012))
deck.append(slab((0, Y(2.5), 4.0), (.2, .34, .02), "trim", bevel=.008)); deck.append(slab((-.17, Y(2.62), 4.02), (.03, .12, .03), "knob", bevel=.01)); deck.append(slab((.17, Y(2.62), 4.02), (.03, .12, .03), "knob", bevel=.01))
for r in range(3):
    for c in range(5): deck.append(slab((-.16+c*.08, Y(2.74+r*.075), 3.994), (.045, .04, .012), "knob", bevel=.004, seg=1))
# Overhead
ov = Matrix.Rotation(math.radians(-11), 3, "X"); O = lambda x, a, d=0: Vector((x, Y(3.24), 5.265)) + ov @ Vector((x*0, -a, -d))
deck.append(slab(O(0, 0), (.80, .92, .07), "panel", ov, .02))
for col in (-.27, 0, .27):
    for a0 in (-.31, -.1, .11, .32): deck.append(slab(O(col, a0, .037), (.235, .185, .006), "trim", ov, .004, 1))
for r in range(12):
    for c in range(9):
        if (r*7+c*5) % 4 == 0: continue
        x, a = -.36+c*.09, -.4+r*.072
        deck.append(slab(O(x, a, .043), (.034, .03, .012), "key" if (r*3+c) % 7 == 0 else "knob", ov, 0))
# Consoles down both sides, with a side-stick
for side in (1, -1):
    secs = []
    for s in stations(2.06, 4.5, .17):
        wall = hull_x(s, 3.95, WALL)-.004; inn = .93 if s < 3.3 else .93+(s-3.3)*.25
        secs.append([Vector((side*min(x, hull_x(s, z, WALL)-.003), Y(s), z)) for x, z in ((inn, FLOOR), (inn, 3.86), (inn+.02, 3.90), (inn+.05, 3.915), (wall-.10, 3.93), (hull_x(s, 4.0, WALL)-.02, 4.0), (hull_x(s, 4.03, WALL)+.01, 4.03), (wall, FLOOR+.2))])
    deck.append(loft("console", secs, "panel"))
    deck.append(slab((side*1.05, Y(2.30), 3.93), (.15, .19, .04), "trim", bevel=.012)); deck.append(cyl((side*1.05, Y(2.30), 3.94), (side*1.04, Y(2.285), 4.03), .022, "knob", 16, .017))
    deck.append(slab((side*1.038, Y(2.278), 4.078), (.042, .05, .115), "knob", Matrix.Rotation(math.radians(-9), 3, "X"), .018, 3)); deck.append(slab((side*1.10, Y(2.72), 3.945), (.12, .34, .05), "seat", bevel=.02))
    for i in range(3): deck.append(cyl((side*(1.02+i*.07), Y(2.5), 3.92), (side*(1.02+i*.07), Y(2.5), 3.938), .014, "knob", 12))
    # Seats
    x = side*.60; s = 3.02
    back = Matrix.Rotation(math.radians(14), 3, "X")
    deck += [slab((x, Y(s-.12), 3.80), (.46, .48, .13), "seat", bevel=.05, seg=3), slab((x, Y(s+.20), 4.20), (.45, .12, .74), "seat", back, .05, 3), slab((x, Y(s+.315), 4.66), (.27, .085, .19), "seat", back, .04, 3),
             slab((x, Y(s+.27), 4.18), (.40, .04, .70), "trim", back, .02), slab((x, Y(s+.0), 3.6), (.2, .3, .3), "trim", bevel=.02)]
    for a in (-1, 1): deck.append(slab((x+a*.265, Y(s-.02), 4.03), (.055, .34, .045), "trim", bevel=.018)); deck.append(slab((x+a*.265, Y(s+.14), 3.95), (.03, .05, .2), "trim", bevel=.01))
# Grab handles and a rail over the side windows, window latch
for side in (1, -1):
    deck.append(slab((side*(hull_x(2.86, 4.145, WALL)-.02), Y(2.86), 4.135), (.03, .16, .022), "knob", bevel=.008))
    for s in stations(2.9, 4.1, .4): deck.append(slab((side*(hull_x(s, 5.10, WALL)-.012), Y(s), 5.10), (.03, .30, .03), "liner", bevel=.012))
# The recorders the weather is read on: glass profiles rise from a slot in a housing on each side console, and from a rail on
# the hood. Where they stand, and which way they face, is departure.ts's BESIDE and BEFORE.
PROJ = []
def recorder(c, bearing, length, parts):
    """parts: (half depth, height) from the bottom up, lofted along a line square to the bearing."""
    a = math.radians(bearing); out, way = Vector((math.sin(a), math.cos(a), 0)), Vector((math.cos(a), -math.sin(a), 0))
    prof = [(d, z) for d, z in parts]+[(-d, z) for d, z in reversed(parts)]
    return loft("recorder", [[Vector(c)+way*(length*u)+out*d*k+Vector((0, 0, z)) for d, z in prof] for u, k in ((-.5, .86), (-.488, 1), (.488, 1), (.5, .86))], "panel", smooth=False)
for side in (1, -1):
    c = Vector((side*1.0525, Y(3.04), 0)); b = side*102
    PROJ += [recorder(c, b, .86, [(.085, 3.90), (.070, 4.06), (.044, 4.155), (.036, 4.172)]), recorder(c, b, .80, [(.012, 4.165), (.012, 4.1735)])]
    c = Vector((side*.535, Y(1.935), 0)); b = side*9
    PROJ += [recorder(c, b, 1.06, [(.060, 4.375), (.052, 4.408), (.034, 4.420)]), recorder(c, b, 1.0, [(.012, 4.41), (.012, 4.4215)])]
for o in (PROJ[1], PROJ[3], PROJ[5], PROJ[7]): o.data.materials.clear(); o.data.materials.append(MAT["lens"])
deck += PROJ

def join(parts, name, origin=None):
    parts = [p for p in parts if p.name in bpy.data.objects]
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name
    if origin is not None: scene.cursor.location = origin; bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return o
fans = [join(p, n, e) for (p, e), n in ((spin(-1), "fanL"), (spin(1), "fanR"))]
BODY = join(air, "body"); DECK = join(deck, "deck"); SCREEN = join(screens, "screens"); GLASS = join(panes, "panes")
GEARS = [join(gearN, "gearN", (0, ny+.12, 2.15)), join(gearM(-1), "gearL", (-3.0, 0, 2.5)), join(gearM(1), "gearR", (3.0, 0, 2.5))]
for nm, x, y, z in (("lampL", -17.2, GEAR-20.9, 4.9), ("lampR", 17.2, GEAR-20.9, 4.9), ("lampT", 0, GEAR-37.6, 4.65), ("beaconTop", 0, GEAR-14.5, 5.86), ("beaconLow", 0, GEAR-14.5, 1.32)):
    e = bpy.data.objects.new(nm, None); e.location = (x, y, z); scene.collection.objects.link(e)

# ---- Baked light -----------------------------------------------------------------------------------
scene.render.engine = "CYCLES"; scene.cycles.samples = 160; scene.cycles.max_bounces = 6
try:
    pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
    for d in pr.devices: d.use = True
    scene.cycles.device = "GPU"
except Exception as err: print("CPU bake:", err)
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
def sky(v): world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); world.node_tree.nodes["Background"].inputs[1].default_value = v
def bake(o, kind, gain):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    a = o.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER"); o.data.color_attributes.active_color = a; o.data.color_attributes.render_color_index = 0
    if kind == "AO": bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    else: bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
    # A bake that only looks at corners is speckled; light in a room is not. Corners that face the same way share it, then it is spread to their neighbours.
    if kind != "AO":
        me = o.data; loops = [[] for _ in me.vertices]; n = [None]*len(me.loops)
        for p in me.polygons:
            for li in p.loop_indices: n[li] = p.normal.copy(); loops[me.loops[li].vertex_index].append(li)
        near = [[] for _ in me.vertices]
        for e in me.edges: near[e.vertices[0]].append(e.vertices[1]); near[e.vertices[1]].append(e.vertices[0])
        val = [c.color[0]*.3+c.color[1]*.5+c.color[2]*.2 for c in a.data]
        for _ in range(5):
            new = list(val)
            for vi, ls in enumerate(loops):
                here = me.vertices[vi].co; pool = ls+[l for w in near[vi] if (me.vertices[w].co-here).length < .4 for l in loops[w]]
                for li in ls:
                    same = [val[l] for l in pool if n[l].dot(n[li]) > .86]; new[li] = val[li]*.3+.7*sum(same)/len(same)
            val = new
        for c, x in zip(a.data, val): c.color = (x, x, x, 1)
    for c in a.data: x = min(1, (c.color[0]*.3+c.color[1]*.5+c.color[2]*.2)*gain); c.color = (x, x, x, 1)
# Long flat pieces take their light at the corners only, so they are cut finer first.
def dense(o, longest):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for _ in range(4):
        e = [x for x in bm.edges if x.calc_length() > longest]
        if not e: break
        bmesh.ops.subdivide_edges(bm, edges=e, cuts=1, use_grid_fill=False)
    bmesh.ops.triangulate(bm, faces=[x for x in bm.faces if len(x.verts) > 4]); bm.to_mesh(o.data); bm.free()
GLASS.hide_render = True; world.light_settings.distance = 6
ceiling = [o for o in GEARS+fans]
sky(1.0)
for o in (BODY, *GEARS, *fans): bake(o, "AO", 1.0)
dense(DECK, .34)
bake(DECK, "SKY", 2.2)
GLASS.hide_render = False

if PREVIEW:
    sky(.9); sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-120)); scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam; cam.data.sensor_fit = "VERTICAL"; cam.data.clip_start = .01
    scene.render.resolution_x, scene.render.resolution_y = 1200, 750; scene.cycles.samples = 48; scene.view_settings.view_transform = "AgX"
    g = MAT["glass"].node_tree; gb = g.nodes["Principled BSDF"]; gb.inputs["Alpha"].default_value = .12
    for n, at, to, fov in (("a34", (-19, 34, 5), (0, 4, 3), 34), ("rear", (24, -30, 9), (0, 0, 3.4), 36), ("nose", (-6.2, GEAR+3.2, 4.9), (0, GEAR-2.6, 4.1), 34),
                           ("seat", (.34, Y(2.92), 4.76), (1.6, Y(3.02), 4.62), 50), ("fwd", (.1, Y(3.6), 4.85), (0, Y(1.5), 4.35), 62), ("aft", (-.2, Y(1.9), 4.9), (.3, Y(4.2), 4.2), 62)):
        cam.location = at; cam.data.angle = math.radians(fov); cam.rotation_euler = (Vector(to)-Vector(at)).to_track_quat("-Z", "Y").to_euler(); scene.render.filepath = f"{PREVIEW}/{n}.png"; bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(sun); bpy.data.objects.remove(cam)
for o in scene.objects:
    if o.type == "MESH": print(o.name, "tris", sum(len(p.vertices)-2 for p in o.data.polygons))
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False, export_texcoords=True, export_materials="EXPORT")
