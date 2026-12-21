"""
Builds src/assets/aircraft.glb: an ATR 72-500, the main type Buddha Air flies, in a plain finish with no operator's marks (no name,
logo, registration or imitated livery), and the flight deck inside its nose.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/models/aircraft.py -- /tmp/aircraft.glb [preview_dir]
    npx @gltf-transform/cli weld /tmp/aircraft.glb /tmp/w.glb
    npx @gltf-transform/cli quantize /tmp/w.glb src/assets/aircraft.glb --quantize-normal 8 --quantize-color 8   (three reads it without a decoder)

Measured from ATR's figures: 27.17 m long, 27.05 m span, 7.65 m high, propellers 3.93 m across and 8.10 m apart, wheel track
4.10 m, wheelbase 10.77 m, wing 61 m2. The rest (sections, nacelles, the belly fairing, where the doors are) is drawn by eye.
The windows are cut through one shell, so what is glass outside is the same glass from the seat. Light from the sky through
those windows is baked into the cabin's vertex colours. The airframe carries its ambient occlusion in red and which finish a face
has in green (TONES, the same order as in aircraft.ts), so all of it is one material. There are no textures in the model: the
Buddha Air livery (navy, gold, the title and the doves) is painted at run time by aircraft.ts, so it needs no new export here.
Axes: nose +Y, right +X, up +Z, the ground at 0 under the wheels, midway between the main ones.
Every part that moves is its own node and turns about its own X axis.
"""
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index("--") + 1:]
OUT, PREVIEW = args[0], (args[1] if len(args) > 1 else None)
GEAR = 17.7  # the nose section and the flight deck are drawn in the metres of the larger jet they came from: from its nose to its main wheels
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def material(name, rgb, rough=0.5, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    return m
MAT = {n: material(n, *a) for n, a in {
    "dark": ((0.03, 0.032, 0.036), 0.6), "metal": ((0.62, 0.63, 0.65), 0.28, 0.9), "glass": ((0.02, 0.025, 0.03), 0.05), "blur": ((0.05, 0.05, 0.05), 0.5),
    "liner": ((0.30, 0.315, 0.33), 0.8), "trim": ((0.10, 0.108, 0.118), 0.7), "panel": ((0.075, 0.083, 0.095), 0.62), "shield": ((0.022, 0.023, 0.026), 0.92),
    "seat": ((0.045, 0.055, 0.075), 0.95), "screen": ((0.004, 0.005, 0.007), 0.16), "key": ((0.55, 0.57, 0.58), 0.5), "knob": ((0.15, 0.16, 0.17), 0.4), "lens": ((0.02, 0.03, 0.04), 0.1),
}.items()}
# Outside. The colours here are only for the previews (navy for Buddha Air's engines, fin, fairings and spinners); what is seen is TONES in aircraft.ts, in this order.
TONES = {"body": ((.80, .81, .82), .32), "nacelle": ((.011, .039, .246), .32), "wing": ((.55, .57, .59), .4), "stab": ((.70, .71, .72), .35), "fin": ((.011, .039, .246), .35), "grey": ((.011, .039, .246), .4), "white": ((.80, .81, .82), .32),
         "steel": ((.5, .52, .54), .4, .2), "chrome": ((.75, .76, .78), .2, 1), "dark": ((.03, .032, .036), .6), "rubber": ((.018, .018, .02), .85), "blade": ((.04, .042, .046), .4), "spinner": ((.011, .039, .246), .35), "hot": ((.22, .19, .17), .45, .9), "boot": ((.012, .012, .014), .6), "lamp": ((.8, .85, .9), .08), "beacon": ((.5, .02, .02), .2)}
MAT |= {f"t_{n}": material(f"t_{n}", *a) for n, a in TONES.items()}

# ---- The body, as a function -------------------------------------------------------------------
# metres from the nose, half width, top, bottom
ST = [(0, .02, 3.04, 3.00), (.12, .43, 3.40, 2.66), (.45, .83, 3.77, 2.37), (.95, 1.13, 4.12, 2.20), (1.45, 1.36, 4.42, 2.04), (1.95, 1.53, 4.80, 1.92), (2.45, 1.655, 5.14, 1.83),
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
    if GEAR-p.y < .004: return Vector((0, 1, 0))  # the very tip
    p = Vector((p.x, min(p.y, GEAR-.012), p.z)); e = 0.01; n = Vector((F(p.x+e, p.y, p.z)-F(p.x-e, p.y, p.z), F(p.x, p.y+e, p.z)-F(p.x, p.y-e, p.z), F(p.x, p.y, p.z+e)-F(p.x, p.y, p.z-e))).normalized()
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
shell = mesh("shell", v, f, "t_body", "liner", "trim"); fix(shell)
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
def cyl(a, b, r, mat, n=14, r2=None):
    a, b = Vector(a), Vector(b); d = (b-a).normalized(); u = d.orthogonal().normalized(); w = d.cross(u)
    return loft("c", [[p+(u*math.sin(t)+w*math.cos(t))*rr for t in [2*math.pi*k/n for k in range(n)]] for p, rr in ((a, r), (b, r if r2 is None else r2))], mat)
def slab(c, size, mat, rot=None, bevel=0.0, seg=2):
    c, h = Vector(c), Vector(size)/2; v = [Vector((sx*h.x, sy*h.y, sz*h.z)) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    if rot is not None: v = [rot @ p for p in v]
    o = mesh("slab", [p+c for p in v], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, smooth=False); fix(o)
    if bevel:
        m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = seg; m.limit_method = "NONE"; apply(o)
        for p in o.data.polygons: p.use_smooth = True
        m = o.modifiers.new("n", "WEIGHTED_NORMAL"); m.keep_sharp = False; apply(o)
    return o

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

# ==== The airframe, in its own metres ===============================================================
# Everything above was drawn in the metres of a larger jet's nose. Scaled evenly about the seat a room looks the same from it, so
# the whole section is set into this aircraft by one map: see CABIN_FIT in aircraft.ts, which must say the same numbers.
K, Y0, Y1, MAIN = .70, 1.68, .62, 12.5
INTO = Matrix.Translation((0, MAIN-K*GEAR, Y1-K*Y0)) @ Matrix.Scale(K, 4)
for o in [skin, *panes, *deck, *screens]: o.data.transform(INTO); o.data.update()
def P_(x, s, z): return Vector((x, MAIN-s, z))
END = CUT*K
# station, half width, top, bottom: the cabin's own section first, so that the two shells meet without a step
BODY_ST = [(s*K, W(s)*K, (T(s)-Y0)*K+Y1, (B(s)-Y0)*K+Y1) for s in (2.0, 2.5, 3.0, 3.5, 4.0, 4.4, 4.75)] + \
    [(4.1, 1.402, 3.486, .62), (5.0, 1.43, 3.49, .62), (6.0, 1.4325, 3.49, .62), (12, 1.4325, 3.49, .62), (16.8, 1.4325, 3.49, .62), (18, 1.43, 3.49, .665), (19, 1.41, 3.488, .80), (20.5, 1.335, 3.475, 1.09), (22, 1.18, 3.44, 1.48), (23.5, .93, 3.38, 1.90),
     (25, .62, 3.29, 2.30), (26, .375, 3.20, 2.57), (26.5, .21, 3.11, 2.73), (26.72, .07, 3.0, 2.86)]
bw, bt, bb = (spline([r[0] for r in BODY_ST], [r[k] for r in BODY_ST]) for k in (1, 2, 3))
def bring(s, a, off=0.0):
    w, t, b = bw(s)+off, bt(s)+off, bb(s)-off; c, h = (t+b)/2, (t-b)/2; return P_(w*math.sin(a), s, c+h*math.cos(a))
def body_x(s, z):
    if s < END: return hull_x(s/K, (z-Y1)/K+Y0)*K
    c, h = (bt(s)+bb(s))/2, (bt(s)-bb(s))/2; return bw(s)*math.sqrt(max(0, 1-((z-c)/h)**2))
def belly_z(s, x):
    if s < END: w, t, b = W(s/K)*K, (T(s/K)-Y0)*K+Y1, (B(s/K)-Y0)*K+Y1
    else: w, t, b = bw(s), bt(s), bb(s)
    return (t+b)/2-(t-b)/2*math.sqrt(max(0, 1-(x/w)**2))

air = [skin]
tube_s = stations(END, 9, .45)+stations(9, 17, .4)[1:]+stations(17, 26.4, .36)[1:]+[26.55, 26.66, 26.72]
hullo = loft("fuselage", [[bring(s, 2*math.pi*k/N) for k in range(N)] for s in tube_s], "t_body", caps=(False, True)); air.append(hullo)
# Its normals come from the shape itself and not from its facets, or the paint's reflections would show where the two shells meet.
def body_normal(p):
    s = MAIN-p.y; e = .02
    def F(x, st, z): w, t, b = bw(st), bt(st), bb(st); return (x/w)**2+((z-(t+b)/2)/((t-b)/2))**2
    return Vector(((F(p.x+e, s, p.z)-F(p.x-e, s, p.z)), -(F(p.x, s+e, p.z)-F(p.x, s-e, p.z)), F(p.x, s, p.z+e)-F(p.x, s, p.z-e))).normalized()
hullo.data.normals_split_custom_set([body_normal(hullo.data.vertices[l.vertex_index].co) if MAIN-hullo.data.vertices[l.vertex_index].co.y < 26.6 else Vector((0, -1, 0)) for l in hullo.data.loops])

def egg(c, hw, hh, e=2.0, n=32, hd=None):
    """A ring round (x, s, z), squarer as e grows; hd: half height below, where it differs."""
    out = []
    for k in range(n):
        a = 2*math.pi*k/n; sn, cs = math.sin(a), math.cos(a); h = hh if cs > 0 or hd is None else hd
        out.append(P_(c[0]+hw*math.copysign(abs(sn)**(2/e), sn), c[1], c[2]+h*math.copysign(abs(cs)**(2/e), cs)))
    return out

# ---- Wing: an even centre piece out past the nacelles, then tapered and a little raised -------------------------------------------
INNER, TIP = 4.65, 13.525
def wing(ax):
    """leading edge, chord, height, thickness at a distance from the centre line"""
    if ax <= INNER: return 10.98, 2.57, 3.50, .18
    t = (ax-INNER)/(TIP-INNER); return 10.98+.60*t, 2.57-.96*t, 3.50+(ax-INNER)*math.tan(math.radians(2.5)), .18-.05*t
def skinline(u, th, camber=.02):
    y = 5*th*(.2969*math.sqrt(max(0, u))-.126*u-.3516*u*u+.2843*u**3-.1036*u**4); c = camber*4*u*(1-u); return c+y, c-y
def section(th, hi=1.0, lo=1.0, n=16, camber=.02):
    """(fraction, height/chord) round a section whose back is cut away: above from `hi`, below from `lo`, where the flap tucks in"""
    e = [.5*(1-math.cos(math.pi*k/n)) for k in range(n+1)]
    return [(u*hi, skinline(u*hi, th, camber)[0]) for u in e]+[(u*lo, skinline(u*lo, th, camber)[1]) for u in reversed(e[1:])]
def moving(th, hi, lo, n=10, camber=.02, nose=.07):
    """The piece behind the cut, with a round nose that goes into it"""
    up = [hi+(1-hi)*k/n for k in range(n+1)]; dn = [1-(1-lo)*k/n for k in range(1, n+1)]
    a, b = Vector((lo, skinline(lo, th, camber)[1])), Vector((hi, skinline(hi, th, camber)[0])); c = Vector((lo-nose, (a.y+b.y)/2+.004))
    return [(u, skinline(u, th, camber)[0]) for u in up]+[(u, skinline(u, th, camber)[1]) for u in dn]+[tuple(a*(1-t)**2+c*2*t*(1-t)+b*t*t) for t in [k/6 for k in range(1, 6)]]
INC = math.radians(2)
def wp(side, ax, u, h, grow=1.0):
    """A point of the wing at chord fraction u and height h (both in chords)"""
    le, ch, z, _ = wing(min(ax, TIP)); du = .45+(u-.45)*grow; h *= grow
    return P_(side*ax, le+ch*(du*math.cos(INC)+h*math.sin(INC)), z+ch*(h*math.cos(INC)-du*math.sin(INC)))
def span(a, b, step=.6): return stations(a, b, step)
HI, LO = .745, .685
FLAP_IN, FLAP_OUT, AILERON = (1.36, 3.52), (4.60, 9.55), (9.60, 12.95)
def facing_out(o, at, along, out=True):
    """Open tubes have no outside of their own: this says which way their faces look from the line through `at`."""
    d = Vector(along).normalized(); s = 0
    for p in o.data.polygons: r = p.center-Vector(at); r -= d*r.dot(d); s += p.normal.dot(r.normalized())*p.area if r.length > 1e-6 else 0
    if (s > 0) != out: o.data.flip_normals()
    return o
node_parts = {}  # name: (pieces or the node whose shape it shares, where it turns, the axis or None if drawn about the origin already, its parent)
def crease(o, deg=38):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for e in bm.edges: e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < math.radians(deg)
    for f in bm.faces: f.smooth = True
    bm.to_mesh(o.data); bm.free(); return o
for side in (1, -1):
    tag = "R" if side > 0 else "L"
    def piece(a, b, cut, tone="t_wing"): air.append(loft("wing", [[wp(side, x, u, h) for u, h in section(wing(x)[3], *cut)] for x in span(a, b)], tone))
    piece(0, FLAP_IN[0], (1, 1)); piece(*FLAP_IN, (HI, LO)); piece(FLAP_IN[1], FLAP_OUT[0], (1, 1)); piece(*FLAP_OUT, (HI, LO)); piece(FLAP_OUT[1], AILERON[0], (1, 1)); piece(*AILERON, (.755, .755))
    tip = [(AILERON[1], 1), (13.2, 1), (13.36, .96), (13.46, .86), (13.51, .70), (TIP, .45)]
    air.append(loft("tip", [[wp(side, x, u, h*(1 if g > .9 else g+.1), g) for u, h in section(wing(x)[3])] for x, g in tip], "t_wing"))
    for name, (a, b) in (("i", FLAP_IN), ("o", FLAP_OUT)):
        a, b = a+.015, b-.015
        o = [loft("flap", [[wp(side, x, u, h) for u, h in moving(wing(x)[3], HI+.006, LO+.006)] for x in span(a, b)], "t_wing"),
             loft("vane", [[wp(side, x, .655+.075*u, h*.075-.012) for u, h in section(.22, n=6)] for x in span(a, b)], "t_wing")]
        arms = (2.45,) if name == "i" else (5.9, 8.3)
        for x in arms:
            # A hinge hangs below the wing; the fairing over it breaks where the flap turns.
            under = lambda u: skinline(u, .17)[1]
            def canoe(us): return [[wp(side, x, u, under(min(u, .99))-.018*g+.030*g*math.cos(t)) + Vector((.045*g*math.sin(t), 0, 0)) for t in [2*math.pi*k/12 for k in range(12)]] for u, g in us]
            air.append(loft("track", canoe([(.44, .05), (.50, .7), (.60, 1.25), (.72, 1.6), (.80, 1.65)]), "t_wing"))
            o.append(loft("track", canoe([(.805, 1.6), (.9, 1.35), (1.0, .9), (1.07, .4), (1.10, .05)]), "t_wing"))
        node_parts[f"flap{tag}{name}"] = (o, wp(side, a, .79, -.10), wp(side, b, .79, -.10)-wp(side, a, .79, -.10))
    a, b = AILERON[0]+.015, AILERON[1]-.015
    o = [loft("aileron", [[wp(side, x, u, h) for u, h in moving(wing(x)[3], .762, .762, nose=.05)] for x in span(a, b)], "t_wing")]
    for x in (11.2, 11.9, 12.6): o.append(cyl(wp(side, x, .99, 0), wp(side, x, 1.09, -.012), .006, "t_dark", 5, .002))
    node_parts[f"aileron{tag}"] = (o, wp(side, a, .775, .03), wp(side, b, .775, .03)-wp(side, a, .775, .03))
# Over the cabin, the fairing the wing sits in
air.append(loft("saddle", [egg((0, s, 2.84), w, t-2.84, 2.7, 48, .3) for s, w, t in
    [(8.75, .12, 3.46), (9.1, .50, 3.515), (9.7, .86, 3.60), (10.4, 1.09, 3.74), (11.0, 1.19, 3.845), (11.7, 1.225, 3.885), (12.6, 1.22, 3.87), (13.5, 1.15, 3.79), (14.3, 1.0, 3.68), (15.1, .76, 3.58), (15.9, .42, 3.515), (16.4, .10, 3.47)]], "t_white"))

# ---- Nacelles, propellers ---------------------------------------------------------------------------------------------------------
ARM, AXLE, DISC, BLADE = 4.05, 3.07, 9.15, 1.965  # propeller axis from the centre line, its height, station of the disc, its radius
def revolve(name, profile, tone, n=32, caps=(False, False), at=(0, 0, 0)):
    """profile: (distance aft of the disc, radius), about the propeller's shaft"""
    return loft(name, [[Vector((at[0]+r*math.sin(a), at[1]-d, at[2]+r*math.cos(a))) for a in [2*math.pi*k/n for k in range(n)]] for d, r in profile], tone, caps=caps)
for side in (1, -1):
    x = side*ARM
    cowl = [(9.33, .25, 3.35, 2.80), (9.36, .31, 3.39, 2.76), (9.45, .375, 3.44, 2.70), (9.7, .435, 3.50, 2.60), (10.1, .475, 3.55, 2.49), (10.6, .495, 3.60, 2.42), (11.3, .50, 3.64, 2.40), (12.1, .49, 3.66, 2.44), (12.9, .45, 3.64, 2.58), (13.6, .37, 3.58, 2.80), (14.2, .255, 3.51, 3.02), (14.6, .14, 3.44, 3.19), (14.72, .04, 3.36, 3.28)]
    cf = [spline([c[0] for c in cowl], [c[k] for c in cowl]) for k in (1, 2, 3)]
    air.append(loft("cowl", [egg((x, s, (cf[1](s)+cf[2](s))/2), cf[0](s), (cf[1](s)-cf[2](s))/2, 2.5, 40) for s in [9.33, 9.345, 9.36, 9.40, 9.46]+stations(9.55, 14.4, .3)+[14.55, 14.66, 14.72]], "t_nacelle"))
    air.append(revolve("spinner", [(-.53, .004), (-.525, .03), (-.50, .062), (-.44, .112), (-.35, .165), (-.22, .217), (-.08, .249), (.04, .262), (.10, .264), (.104, .24)], "t_spinner", 36, (True, True), (x, MAIN-DISC, AXLE)))
    air.append(revolve("gap", [(.10, .262), (.19, .262)], "t_dark", 32, (True, True), (x, MAIN-DISC, AXLE)))
    # The chin intake: a mouth below the spinner, its lip black with the de-icing boot
    chin = lambda s, g, zc, hw, hh, e=2.6: egg((x, s, zc), hw*g, hh*g, e, 32)
    mouth = (x, MAIN-9.5, 2.545); air.append(loft("chin", [chin(9.56, 1.052, 2.5425, .308, .16), chin(9.62, 1.07, 2.54, .315, .165), chin(9.85, 1.1, 2.545, .345, .175), chin(10.2, 1.1, 2.57, .38, .17), chin(10.7, 1, 2.60, .41, .155)], "t_nacelle", caps=(False, False))); facing_out(air[-1], mouth, (0, 1, 0))
    air.append(facing_out(loft("lip", [chin(9.435, .95, 2.545, .30, .155), chin(9.45, 1.0, 2.545, .30, .155), chin(9.503, 1.021, 2.545, .30, .155), chin(9.56, 1.052, 2.5425, .308, .16)], "t_boot", caps=(False, False)), mouth, (0, 1, 0)))
    air.append(facing_out(loft("lip", [chin(9.60, .86, 2.545, .30, .155), chin(9.47, .88, 2.545, .30, .155), chin(9.435, .95, 2.545, .30, .155)], "t_boot", caps=(False, False)), mouth, (0, 1, 0), False))
    air.append(facing_out(loft("throat", [chin(9.60, .86, 2.545, .30, .155), chin(9.9, .8, 2.56, .30, .155), chin(10.0, .02, 2.56, .30, .155)], "t_dark", caps=(False, False)), mouth, (0, 1, 0), False))
    # The jet pipe, out of the cowl's outer side below the wing
    c0, c1 = P_(x+side*.34, 12.05, 2.96), P_(x+side*.62, 12.80, 2.88); d = (c1-c0).normalized(); u = d.cross(Vector((0, 0, 1))).normalized(); v_ = u.cross(d)
    def pipe(t, r): c = c0.lerp(c1, t); return [c+u*(r*math.sin(a))+v_*(r*1.25*math.cos(a)) for a in [2*math.pi*k/24 for k in range(24)]]
    air.append(facing_out(loft("jetpipe", [pipe(0, .165), pipe(.35, .168), pipe(.8, .152), pipe(1, .146)], "t_hot", caps=(False, False)), c0, d)); air.append(facing_out(loft("jetpipe", [pipe(1, .146), pipe(1.004, .136), pipe(.75, .132)], "t_hot", caps=(False, False)), c0, d, False)); air.append(facing_out(loft("soot", [pipe(.76, .133), pipe(.5, .12), pipe(.49, .002)], "t_dark", caps=(False, False)), c0, d, False))
    air.append(loft("scoop", [egg((x-side*(.47+.03*g), s, 3.1), .05*g, .07*g, 2.4, 12) for s, g in ((10.5, 1), (10.8, 1), (11.1, .4))], "t_nacelle"))
def blades():
    """Six swept blades, about the origin with the shaft along Y. Clockwise seen from behind, as on both sides of the real one."""
    out = []
    table = [(.235, .085, .9, 66, 0), (.30, .095, .75, 64, 0), (.40, .15, .42, 60, .0), (.55, .215, .20, 55, -.005), (.75, .26, .12, 49.5, -.012), (1.0, .285, .085, 43.5, -.016), (1.25, .288, .065, 38.5, -.006), (1.45, .277, .052, 35, .014), (1.65, .252, .044, 32, .045), (1.80, .217, .038, 30, .08), (1.90, .172, .034, 29, .112), (1.945, .125, .034, 28.5, .138), (BLADE, .055, .034, 28, .165)]
    for k in range(6):
        a = 2*math.pi*k/6; up, way = Vector((math.sin(a), 0, math.cos(a))), Vector((math.cos(a), 0, -math.sin(a)))
        rings = []
        for r, ch, th, pitch, back in table:
            b = math.radians(pitch); along, out_ = way*math.cos(b)+Vector((0, 1, 0))*math.sin(b), Vector((0, 1, 0))*math.cos(b)-way*math.sin(b)
            rings.append([up*r+along*(ch*(.42-u)-back*math.cos(b))+out_*(ch*h) for u, h in section(th, n=6, camber=.03 if r > .5 else 0)])
        out.append(loft("blade", rings, "t_blade"))
        i0 = len(table)-3
        out.append(loft("white", [[p+(p-sum(q, Vector())/len(q)).normalized()*.0022 for p in q] for q in rings[i0-1:i0+1]], "t_white"))
        b = math.radians(66); out.append(loft("cuff", [[up*r+(way*math.sin(t)+Vector((0, 1, 0))*math.cos(t))*.072 for t in [2*math.pi*j/12 for j in range(12)]] for r in (.18, .30)], "t_dark"))
    return out
node_parts["propR"] = (blades(), P_(ARM, DISC, AXLE), None); node_parts["propL"] = ("propR", P_(-ARM, DISC, AXLE), None)
# What it is at speed: the space the blades sweep, a thin closed body, so it is right from the front and from the side. See `blur` in aircraft.ts.
node_parts["discR"] = ([revolve("disc", [(-.02, .24), (-.105, .40), (-.10, .75), (-.085, 1.1), (-.055, 1.6), (-.03, 1.88), (0, BLADE+.005), (.03, 1.88), (.055, 1.6), (.085, 1.1), (.10, .75), (.105, .40), (.02, .24)], "blur", 64)], P_(ARM, DISC, AXLE), None); node_parts["discL"] = ("discR", P_(-ARM, DISC, AXLE), None)

# ---- Tail -----------------------------------------------------------------------------------------------------------------------------
HALF = 3.655
def stab(ax): t = ax/HALF; return 25.20+.72*t, 1.95-.72*t, 7.40, .12
def sp(side, ax, u, h, grow=1.0): le, ch, z, _ = stab(ax); u = .5+(u-.5)*grow; return P_(side*ax, le+u*ch, z+h*ch*grow)
EL = (.20, 3.36); elev = []
for side in (1, -1):
    for a, b, cut in ((0, EL[0], 1), (EL[0], EL[1], .66), (EL[1], 3.50, 1)): air.append(loft("stab", [[sp(side, x, u, h) for u, h in section(.12, cut, cut, 14, -.01)] for x in span(a, b, .5)], "t_stab"))
    air.append(loft("stabtip", [[sp(side, x, u, h, g) for u, h in section(.12, n=14, camber=-.01)] for x, g in ((3.50, 1), (3.58, .95), (3.63, .82), (HALF, .5))], "t_stab"))
    elev.append(loft("elevator", [[sp(side, x, u, h) for u, h in moving(.12, .667, .667, 8, -.01, .05)] for x in span(EL[0]+.02, EL[1]-.012, .5)], "t_stab"))
    for x in (1.5, 2.2, 2.9): elev.append(cyl(sp(side, x, .99, 0), sp(side, x, 1.12, 0), .006, "t_dark", 5, .002))
node_parts["elevator"] = (elev, P_(-1, 26.49, 7.40), Vector((1, 0, 0)))
def fin(z): t = (z-3.2)/4.15; return 21.9+3.0*t, 4.05-2.02*t, .125-.015*t  # leading edge, chord, thickness
def fp(z, u, h): le, ch, _ = fin(z); return P_(h*ch, le+u*ch, z)
RUD = (3.50, 7.10)
for a, b, cut in ((2.9, RUD[0], .68), (*RUD, .68), (RUD[1], 7.46, 1)): air.append(loft("fin", [[fp(z, u, h) for u, h in section(fin(z)[2], cut, cut, 16, 0)] for z in span(a, b, .45)], "t_fin"))
rud = [loft("rudder", [[fp(z, u, h) for u, h in moving(fin(z)[2], .687, .687, 8, 0, .05)] for z in span(RUD[0]+.012, RUD[1]-.012, .45)], "t_fin")]
for z in (5.2, 5.9, 6.6): rud.append(cyl(fp(z, .99, 0), fp(z, 1.07, 0), .006, "t_dark", 5, .002))
node_parts["rudder"] = (rud, fp(RUD[0], .70, 0), fp(RUD[1], .70, 0)-fp(RUD[0], .70, 0))
# The long fillet that runs up to the fin
ridge = [(s, 3.45+1.75*((s-18.6)/4.75)**3.5, .02+.12*((s-18.6)/4.75)**.6) for s in stations(18.6, 23.35, .34)]+[(23.7, 5.2, .10)]
air.append(loft("fillet", [[P_(x, s, z) for x, z in [(-w*1.5, bt(min(s, 26))-.08), (-w, bt(s)+.05*max(0, t-bt(s))), (-w*.72, bt(s)+(t-bt(s))*.55), (-w*.36, t-.035*w/.12), (0, t), (w*.36, t-.035*w/.12), (w*.72, bt(s)+(t-bt(s))*.55), (w, bt(s)+.05*max(0, t-bt(s))), (w*1.5, bt(min(s, 26))-.08)]] for s, t, w in ridge], "t_fin"))
air.append(loft("bullet", [egg((0, s, 7.42), w, h, 2.2, 24) for s, w, h in ((24.72, .012, .012), (24.80, .055, .06), (25.0, .115, .12), (25.4, .165, .175), (25.9, .18, .19), (26.4, .165, .175), (26.9, .11, .12), (27.1, .05, .055), (27.16, .012, .012))], "t_white"))

# ---- The fairing at the belly that the main wheels fold into --------------------------------------------------------------------------
pod = [(9.5, .30, .74, .10), (9.8, .85, .80, .24), (10.3, 1.28, .885, .37), (11.0, 1.54, .95, .47), (11.8, 1.645, .985, .515), (12.6, 1.66, .99, .52), (13.4, 1.62, .98, .51), (14.1, 1.48, .955, .47), (14.9, 1.17, .91, .39), (15.7, .72, .84, .26), (16.2, .28, .77, .12)]
pf = [spline([p[0] for p in pod], [p[k] for p in pod]) for k in (1, 2, 3)]
air.append(loft("pod", [egg((0, s, pf[1](s)), pf[0](s), pf[2](s)*1.15, 2.7, 64, pf[2](s)) for s in [9.5, 9.56, 9.65]+stations(9.8, 15.9, .28)+[16.05, 16.15, 16.2]], "t_grey"))

# ---- Landing gear ---------------------------------------------------------------------------------------------------------------------
TRACK, TYRE, NOSE_S, NOSE_R = 2.05, .43, MAIN-10.77, .225
def wheels(r, w, gap, hub=.58, n=32):
    """A pair on one axle along X, about the origin"""
    out = []
    for side in (1, -1):
        c = side*gap; groove = [(-.22, 0), (-.215, -.03), (-.17, -.03), (-.165, 0)]
        tread = [(d*w, r*(1+k)) for g in (0, .13, .255) for d, k in [(a-.032+g, b) for a, b in groove]]
        prof = [(-.40*w, r*hub), (-.47*w, r*(hub+.08)), (-.5*w, r*.80), (-.47*w, r*.90), (-.40*w, r*.965), (-.30*w, r*.995)]+tread+[(.30*w, r*.995), (.40*w, r*.965), (.47*w, r*.90), (.5*w, r*.80), (.47*w, r*(hub+.08)), (.40*w, r*hub)]
        ring_ = lambda pr, m=n: [[Vector((c+d, rr*math.sin(a), rr*math.cos(a))) for a in [2*math.pi*k/m for k in range(m)]] for d, rr in pr]
        out.append(facing_out(loft("tyre", ring_(prof), "t_rubber", caps=(False, False)), (c, 0, 0), (1, 0, 0)))
        for o_ in (1, -1):
            disc = [(o_*.41*w, r*(hub+.012)), (o_*.40*w, r*(hub-.05)), (o_*.27*w, r*(hub-.12)), (o_*.25*w, r*.26), (o_*.34*w, r*.24), (o_*.36*w, r*.17), (o_*.36*w, .001)]
            out.append(loft("rim", ring_(disc, 24), "t_steel", caps=(False, False)))
            if sum(p.normal.x*p.area for p in out[-1].data.polygons)*o_ < 0: out[-1].data.flip_normals()
            for k in range(9 if o_ == side else 0):
                a = 2*math.pi*k/9; p = Vector((c+o_*.262*w, r*.365*math.sin(a), r*.365*math.cos(a))); out.append(cyl(p, p+Vector((o_*.006, 0, 0)), r*.055, "t_dark", 6))
        out.append(cyl((c-side*.40*w, 0, 0), (c-side*.40*w-side*.05, 0, 0), r*.42, "t_dark", 24))
    out.append(cyl((-gap, 0, 0), (gap, 0, 0), r*.13, "t_steel", 12)); return out
def rod(a, b, r, tone="t_steel", r2=None, n=12): return cyl(a, b, r, tone, n, r2)
KNEE, PIVOT = (TRACK, MAIN-.48, .62), (1.50, MAIN, 1.15)
for side in (1, -1):
    tag = "R" if side > 0 else "L"; X = lambda x, s, z: P_(side*x, s, z)
    top, knee, axle = X(1.52, MAIN-.12, 1.20), X(*KNEE), X(TRACK, MAIN, TYRE)
    leg = [rod(X(1.50, MAIN-.50, 1.15), X(1.50, MAIN+.42, 1.15), .055), rod(top, X(1.99, MAIN-.36, .74), .085, r2=.075, n=18), rod(X(1.96, MAIN-.34, .78), knee, .075, n=16), rod(knee+Vector((-.11, 0, 0)), knee+Vector((.11, 0, 0)), .078, n=18),
           rod(X(1.50, MAIN+.34, 1.15), X(1.90, MAIN-.22, .83), .035), rod(X(1.62, MAIN-.02, 1.13), X(1.955, MAIN-.14, .735), .062, "t_steel", n=16), rod(X(1.1, MAIN-.30, .95), X(1.80, MAIN-.28, .90), .03), rod(X(1.60, MAIN-.16, 1.17), X(2.0, MAIN-.40, .70), .013, "t_rubber", n=6),
           slab(X(1.815, MAIN-.16, 1.03), (.018, .52, .54), "t_grey", Matrix.Rotation(-side*math.radians(47), 3, "Y"), .008)]
    node_parts[f"gear{tag}"] = (leg, X(*PIVOT), Vector((0, 1, 0)))
    arm = [rod(knee, axle+Vector((0, .02, 0)), .068, r2=.058, n=16), rod(axle+Vector((-.1, 0, 0)), axle+Vector((.1, 0, 0)), .072, n=16), rod(X(1.955, MAIN-.14, .735), X(2.03, MAIN-.16, .50), .036, "t_chrome", n=14), rod(X(2.03, MAIN-.16, .50)+Vector((-.06, 0, 0)), X(2.03, MAIN-.16, .50)+Vector((.06, 0, 0)), .045), rod(knee+Vector((side*.05, 0, .05)), axle+Vector((side*.05, .05, .075)), .010, "t_rubber", n=6)]
    node_parts[f"arm{tag}"] = (arm, knee, Vector((1, 0, 0)), f"gear{tag}")
node_parts["wheelR"] = (wheels(TYRE, .25, .215), P_(TRACK, MAIN, TYRE), None, "armR"); node_parts["wheelL"] = ("wheelR", P_(-TRACK, MAIN, TYRE), None, "armL")
n_ = lambda x, s, z: P_(x, s, z); NS = NOSE_S
node_parts["gearN"] = ([rod(n_(0, NS+.10, 1.12), n_(0, NS+.02, .52), .062, n=18), rod(n_(-.17, NS+.10, 1.10), n_(.17, NS+.10, 1.10), .045), rod(n_(0, NS+.05, .72), n_(0, NS+.72, 1.02), .026), rod(n_(-.07, NS+.05, .74), n_(-.12, NS+.50, .96), .016), rod(n_(.07, NS+.05, .74), n_(.12, NS+.50, .96), .016), cyl(n_(0, NS+.02, .50), n_(0, NS+.018, .55), .074, "t_steel", 18)]
    + [slab(n_(x, NS+.07, .655), (.014, .36, .17), "t_grey", bevel=.004) for x in (-.185, .185)] + [q for x in (-.12, .12) for q in (cyl(n_(x, NS-.075, .80), n_(x, NS+.0, .80), .062, "t_chrome", 18), cyl(n_(x, NS-.080, .80), n_(x, NS-.074, .80), .054, "t_lamp", 18))], n_(0, NS+.10, 1.10), Vector((1, 0, 0)))
node_parts["strutN"] = ([rod(n_(0, NS+.052, .78), n_(0, NS, NOSE_R), .040, "t_chrome", n=16), rod(n_(0, NS, NOSE_R+.05), n_(0, NS, NOSE_R-.035), .052, n=16), rod(n_(-.1, NS, NOSE_R), n_(.1, NS, NOSE_R), .032),
    rod(n_(-.03, NS+.04, .50), n_(-.03, NS+.17, .40), .014), rod(n_(.03, NS+.04, .50), n_(.03, NS+.17, .40), .014), rod(n_(-.03, NS+.17, .40), n_(-.03, NS+.04, .29), .014), rod(n_(.03, NS+.17, .40), n_(.03, NS+.04, .29), .014), rod(n_(-.045, NS+.17, .40), n_(.045, NS+.17, .40), .016)], n_(0, NS, NOSE_R), Vector((0, 0, 1)), "gearN")
node_parts["wheelN"] = (wheels(NOSE_R, .16, .135, n=24), n_(0, NS, NOSE_R), None, "strutN")
for side in (1, -1):
    ss = stations(NS-1.02, NS-.13, .11); hinge = .20
    v = [P_(side*x, s, belly_z(s, x)-d) for d in (.004, .020) for s in ss for x in (.004, .07, .14, hinge)]; m = len(ss)*4
    f = [(i*4+k, i*4+k+1, i*4+k+5, i*4+k+4) for i in range(len(ss)-1) for k in range(3)]; f += [tuple(m+q for q in reversed(t)) for t in f]
    edge = [i*4 for i in range(len(ss))]+[m-4+k for k in (1, 2, 3)]+[i*4+3 for i in reversed(range(len(ss)-1))]+[2, 1]; f += [(edge[k], edge[(k+1) % len(edge)], m+edge[(k+1) % len(edge)], m+edge[k]) for k in range(len(edge))]
    o = mesh("door", v, f, "t_grey"); fix(o); a = P_(side*hinge, ss[0], belly_z(ss[0], hinge)); node_parts["doorN"+("R" if side > 0 else "L")] = ([o], a, P_(side*hinge, ss[-1], belly_z(ss[-1], hinge))-a)

# ---- What stands out from the skin ----------------------------------------------------------------------------------------------------
def blade_aerial(x, s, z, h, up, l=.22, tone="t_white"): air.append(loft("aerial", [[P_(x+w*a, s+d0+d*g, z+up*k) for a, d in ((0, 0), (1, .3*l), (.7, .7*l), (0, l), (-.7, .7*l), (-1, .3*l))] for k, w, d0, g in ((-.03, .015, -.01, 1), (h*.5, .012, h*.22, .82), (h*.86, .008, h*.44, .6), (h, .003, h*.62, .34))], tone))
for s, h in ((5.6, .17), (7.7, .15), (17.6, .17)): blade_aerial(0, s, bt(s), h, 1)
for s, h in ((7.0, .14), (8.6, .12), (17.3, .14)): blade_aerial(0, s, bb(s), h, -1)
blade_aerial(0, 25.3, 7.58, .06, 1, .5)
for side in (1, -1):
    for s, z in ((1.22, 1.50), (1.36, 1.66)):
        x = body_x(s, z); air.append(rod(P_(side*(x-.01), s+.03, z), P_(side*(x+.062), s-.01, z), .010, "t_chrome", .008, 8)); air.append(rod(P_(side*(x+.062), s+.015, z), P_(side*(x+.060), s-.14, z), .0085, "t_chrome", .004, 8))
    x = body_x(1.75, 1.78); air.append(slab(P_(side*(x+.012), 1.75, 1.78), (.05, .12, .02), "t_chrome", bevel=.006))  # angle of attack
    # A wiper lies along the foot of each front pane
    def on(s_, x_, lift): # the skin above x_ at station s_, in this aircraft's metres
        w, t, b = W(s_/K), T(s_/K), B(s_/K); z = (t+b)/2+(t-b)/2*math.sqrt(max(0, 1-(x_/K/w)**2)); p = Vector((x_/K, GEAR-s_/K, z)); return INTO @ (p+hull_normal(p)*lift/K)
    a, b, c = on(.965, side*.10, .012), on(1.24, side*.39, .022), on(1.30, side*.055, .022)
    air += [rod(a, (b+c)/2, .010, "t_dark", .007, 6), rod(b, c, .008, "t_rubber", n=6), rod(on(.965, side*.10, -.02), a+Vector((0, 0, .012)), .018, "t_dark", n=10)]
    # Landing lights in the nose of the belly fairing and position lights at the tips
    s = 10.14; x = .92; air.append(cyl(P_(side*x, s-.055, .88), P_(side*x, s+.12, .88), .105, "t_chrome", 22)); air.append(cyl(P_(side*x, s-.062, .88), P_(side*x, s-.054, .88), .092, "t_lamp", 22))
    air.append(loft("tiplight", [[wp(side, 13.40+.06*g, .055+u*.2, h*.5*g, 1) for u, h in section(.16, n=6)] for g in (1.0, 1.6, 2.0)], "t_lamp"))
air.append(cyl(P_(0, 25.95, 7.60), P_(0, 25.95, 7.675), .055, "t_beacon", 16, .035)); air.append(cyl(P_(0, 11.2, .50), P_(0, 11.2, .41), .06, "t_beacon", 16, .035)); air.append(cyl(P_(0, 26.70, 2.93), P_(0, 26.78, 2.93), .04, "t_lamp", 12, .025))

def join(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name; return o
for o in air:
    if o not in (skin, hullo): crease(o)
BODY = join(air, "body"); DECK = join(deck, "deck"); SCREEN = join(screens, "screens"); GLASS = join(panes, "panes")
NODE = {}
for name, (parts, at, axis, *under) in node_parts.items():
    shaft = name[:4] in ("prop", "disc"); x = Vector((0, 1, 0)) if shaft else Vector((1, 0, 0)) if axis is None else axis.normalized()
    z = Vector((0, 0, 1)) if abs(x.z) < .9 else Vector((0, 1, 0)); y = z.cross(x).normalized(); turn = Matrix((x, y, x.cross(y))).transposed().to_4x4()
    if isinstance(parts, str): o = bpy.data.objects.new(name, NODE[parts].data); scene.collection.objects.link(o)
    else:
        for p in parts:
            if not shaft or name == "propR": crease(p)
        o = join(parts, name); o.data.transform((turn if axis is None else Matrix.Translation(at) @ turn).inverted())
    o.matrix_world = Matrix.Translation(at) @ turn; NODE[name] = o
    if under:
        bpy.context.view_layer.update(); o.parent = NODE[under[0]]; o.matrix_parent_inverse = NODE[under[0]].matrix_world.inverted()
for nm, p in (("lampL", (-13.46, MAIN-11.50, 3.91)), ("lampR", (13.46, MAIN-11.50, 3.91)), ("lampT", (0, MAIN-26.82, 2.93)), ("beaconTop", (0, MAIN-25.95, 7.72)), ("beaconLow", (0, MAIN-11.2, .38))):
    e = bpy.data.objects.new(nm, None); e.location = p; scene.collection.objects.link(e)
MOVING = [o for o in {o.data.name: o for o in NODE.values()}.values()]; BLUR = [o for n, o in NODE.items() if n.startswith("disc")]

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
    # Corners that meet on one smooth piece of surface then say exactly the same, so they can be stored as one.
    me = o.data; n = [c.vector.copy() for c in me.corner_normals]; at = [[] for _ in me.vertices]
    for li, l in enumerate(me.loops): at[l.vertex_index].append(li)
    for ls in at:
        while ls:
            same = ls[:1]+[l for l in ls[1:] if n[l].dot(n[ls[0]]) > .995]; ls[:] = [l for l in ls if l not in same]; x = round(255*sum(a.data[l].color[0] for l in same)/len(same))/255
            for l in same: a.data[l].color = (x, x, x, 1)
# Long flat pieces take their light at the corners only, so they are cut finer first.
def dense(o, longest):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for _ in range(4):
        e = [x for x in bm.edges if x.calc_length() > longest]
        if not e: break
        bmesh.ops.subdivide_edges(bm, edges=e, cuts=1, use_grid_fill=False)
    bmesh.ops.triangulate(bm, faces=[x for x in bm.faces if len(x.verts) > 4]); bm.to_mesh(o.data); bm.free()
GLASS.hide_render = True; world.light_settings.distance = 6
for o in BLUR: o.hide_render = True
sky(1.0)
# What turns, folds or opens leaves no shade of itself on the body, as it is not always there.
passing = [o for n, o in NODE.items() if n[:4] in ("prop", "gear", "arm"+n[3:4], "whee", "stru", "door")]
for o in passing: o.hide_render = True
bake(BODY, "AO", 1.0)
for o in passing: o.hide_render = False
for o in MOVING:
    if o not in BLUR: bake(o, "AO", 1.0)
dense(DECK, .34*K)
bake(DECK, "SKY", 2.2)
GLASS.hide_render = False

if PREVIEW:
    sky(.9); sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(-120)); scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam; cam.data.sensor_fit = "VERTICAL"; cam.data.clip_start = .01
    scene.render.resolution_x, scene.render.resolution_y = 1200, 750; scene.cycles.samples = 32; scene.view_settings.view_transform = "AgX"
    g = MAT["glass"].node_tree; gb = g.nodes["Principled BSDF"]; gb.inputs["Alpha"].default_value = .12
    old = lambda x, s, z: INTO @ Vector((x, Y(s), z))
    for n, at, to, fov in (("side", (-60, MAIN-13.6, 3.8), (0, MAIN-13.6, 3.8), 0), ("front", (0, 60, 3.8), (0, 0, 3.8), 0), ("top", (0, MAIN-13.6, 60), (0, MAIN-13.6, 0), 0),
                           ("a34", (-14, 25, 2.6), (0, 2, 3), 34), ("rear", (17, -24, 6), (0, -2, 3.2), 34), ("nose", (-5.2, MAIN+4.0, 2.2), (0, MAIN-2.2, 1.9), 36),
                           ("seat", old(.34, 2.92, 4.76), old(1.6, 3.02, 4.62), 50), ("fwd", old(.1, 3.6, 4.85), old(0, 1.5, 4.35), 62), ("aft", old(-.2, 1.9, 4.9), old(.3, 4.2, 4.2), 62)):
        cam.data.type = "PERSP" if fov else "ORTHO"; cam.data.ortho_scale = 18
        for b in BLUR: b.hide_render = True
        cam.location = at; cam.data.angle = math.radians(fov or 30); cam.rotation_euler = (Vector(to)-Vector(at)).to_track_quat("-Z", "Y").to_euler(); scene.render.filepath = f"{PREVIEW}/{n}.png"; bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(sun); bpy.data.objects.remove(cam)

# One material for all of the outside: which finish a face has goes into its corners' green.
ORDER = {f"t_{n}": i for i, n in enumerate(TONES)}; plain = material("skin", (.8, .8, .8))
for o in (BODY, *MOVING):
    if o in BLUR: continue
    me = o.data; c = me.color_attributes["Col"].data; which = [ORDER[m.name] if m and m.name in ORDER else 0 for m in me.materials]
    for p in me.polygons:
        for li in p.loop_indices: c[li].color = (c[li].color[0], which[p.material_index]/16, 0, 1)
    for p in me.polygons: p.material_index = 0
    me.materials.clear(); me.materials.append(plain)
for o in scene.objects:
    if o.type == "MESH": print(o.name, "tris", sum(len(p.vertices)-2 for p in o.data.polygons))
lo = [min((o.matrix_world @ Vector(c))[i] for o in scene.objects if o.type == "MESH" for c in o.bound_box) for i in range(3)]; hi = [max((o.matrix_world @ Vector(c))[i] for o in scene.objects if o.type == "MESH" for c in o.bound_box) for i in range(3)]
print("extent: span %.2f length %.2f ground %.3f top %.2f" % (hi[0]-lo[0], hi[1]-lo[1], lo[2], hi[2]))
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False, export_texcoords=True, export_materials="EXPORT")
