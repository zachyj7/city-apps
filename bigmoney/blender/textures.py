"""Big Money - textures, rendered in Blender.

Every image here is drawn as a little flat scene (shapes, text and procedural shader noise, all emission shaders) and
rendered top-down with Cycles through an orthographic camera. Tiling textures use noise sampled on a 4D torus, so
their edges meet seamlessly; their normal maps come from a second "height" render of the same scene.

build_assets.py imports this and calls build(). Output goes to blender/tex/ (cached: delete it, or pass --retex,
to render again) and, for the images the page uses directly, to www/assets/.
"""
import bpy, math, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, 'tex')
ASSETS = os.path.normpath(os.path.join(HERE, '..', 'www', 'assets'))
TAU = 2 * math.pi


def lin(h):
    h = h.lstrip('#')
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in v]


FONTS = {}


def font(file):
    if file not in FONTS:
        f = None
        p = os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', file)
        if os.path.exists(p):
            try:
                f = bpy.data.fonts.load(p, check_existing=True)
            except Exception:
                f = None
        FONTS[file] = f
    return FONTS[file]


SERIF, SERIF_B, DISPLAY, BLACK = 'georgia.ttf', 'georgiab.ttf', 'BOD_B.TTF', 'ariblk.ttf'

_widths = {}


def char_width(ch, size, fnt):
    """Advance of one character, measured from the glyph Blender builds."""
    key = (ch, fnt)
    if key not in _widths:
        if ch == ' ':
            _widths[key] = 0.32
        else:
            cu = bpy.data.curves.new('m', 'FONT')
            cu.body = ch
            if font(fnt):
                cu.font = font(fnt)
            ob = bpy.data.objects.new('m', cu)
            bpy.context.scene.collection.objects.link(ob)
            dg = bpy.context.evaluated_depsgraph_get()
            dg.update()
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            xs = [v.co.x for v in me.vertices]
            _widths[key] = (max(xs) - min(xs)) if xs else 0.3
            bpy.data.objects.remove(ob)
            bpy.data.curves.remove(cu)
            bpy.data.meshes.remove(me)
    return _widths[key] * size


# ------------------------------------------------------------------ node helpers
def _sock(node, ident, out=False):
    for s in (node.outputs if out else node.inputs):
        if s.identifier == ident or s.name == ident:
            return s
    raise KeyError(ident)


class Nodes:
    def __init__(s, m):
        s.nt = m.node_tree
        s.nt.nodes.clear()

    def new(s, t, **kw):
        n = s.nt.nodes.new(t)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def put(s, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            s.nt.links.new(v, sock)
        elif isinstance(v, (tuple, list)):
            sock.default_value = tuple(v) if len(sock.default_value) == len(v) else (*v, 1)
        else:
            sock.default_value = v

    def math(s, op, a, b=0.0, clamp=False):
        n = s.new('ShaderNodeMath', operation=op, use_clamp=clamp)
        s.put(n.inputs[0], a)
        s.put(n.inputs[1], b)
        return n.outputs[0]

    def add(s, *xs):
        r = xs[0]
        for x in xs[1:]:
            r = s.math('ADD', r, x)
        return r

    def mul(s, a, b):
        return s.math('MULTIPLY', a, b)

    def uv(s):
        tc = s.new('ShaderNodeTexCoord')
        sep = s.new('ShaderNodeSeparateXYZ')
        s.nt.links.new(tc.outputs['UV'], sep.inputs[0])
        return sep.outputs[0], sep.outputs[1]

    def torus(s, ru=1.0, rv=1.0, off=0.0):
        """Map the unit square onto a torus in 4D: anything sampled there tiles in both directions."""
        u, v = s.uv()
        a, b = s.mul(u, TAU), s.mul(v, TAU)
        c = s.new('ShaderNodeCombineXYZ')
        s.put(c.inputs[0], s.add(s.mul(s.math('COSINE', a), ru), off))
        s.put(c.inputs[1], s.mul(s.math('SINE', a), ru))
        s.put(c.inputs[2], s.mul(s.math('COSINE', b), rv))
        return c.outputs[0], s.add(s.mul(s.math('SINE', b), rv), off * 0.7)

    def noise(s, scale, detail=4.0, rough=0.5, ru=1.0, rv=1.0, off=0.0, distort=0.0):
        vec, w = s.torus(ru, rv, off)
        n = s.new('ShaderNodeTexNoise')
        n.noise_dimensions = '4D'
        s.put(n.inputs['Vector'], vec)
        s.put(n.inputs['W'], w)
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = rough
        if distort:
            n.inputs['Distortion'].default_value = distort
        return n.outputs['Fac']

    def voronoi(s, scale, feature='F1', ru=1.0, rv=1.0, off=0.0, out='Distance'):
        vec, w = s.torus(ru, rv, off)
        n = s.new('ShaderNodeTexVoronoi')
        n.voronoi_dimensions = '4D'
        n.feature = feature
        s.put(n.inputs['Vector'], vec)
        s.put(n.inputs['W'], w)
        n.inputs['Scale'].default_value = scale
        return n.outputs[out]

    def ramp(s, fac, stops):
        n = s.new('ShaderNodeValToRGB')
        el = n.color_ramp.elements
        while len(el) > len(stops):
            el.remove(el[-1])
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position = p
            e.color = (*lin(c), 1) if isinstance(c, str) else (c, c, c, 1)
        s.put(n.inputs['Fac'], fac)
        return n.outputs['Color']

    def scale_col(s, col, k):
        n = s.new('ShaderNodeVectorMath', operation='SCALE')
        s.put(n.inputs[0], col)
        s.put(_sock(n, 'Scale'), k)
        return n.outputs[0]

    def mix(s, fac, a, b):
        n = s.new('ShaderNodeMix', data_type='RGBA')
        s.put(_sock(n, 'Factor_Float'), fac)
        s.put(_sock(n, 'A_Color'), a)
        s.put(_sock(n, 'B_Color'), b)
        return _sock(n, 'Result_Color', True)


# ------------------------------------------------------------------ a sheet: a flat scene rendered to one image
class Sheet:
    def __init__(s, name, W, H, px, py, tile=False, alpha=False, samples=12):
        s.name, s.W, s.H, s.tile = name, W, H, tile
        sc = s.sc = bpy.data.scenes.new('tex_' + name)
        sc.render.engine = 'CYCLES'
        sc.cycles.device = 'CPU'
        sc.cycles.samples = samples
        sc.cycles.use_denoising = False
        sc.cycles.max_bounces = 0
        sc.cycles.transparent_max_bounces = 16
        sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = px, py, 100
        sc.render.film_transparent = alpha
        sc.render.image_settings.file_format = 'PNG'
        sc.render.image_settings.color_mode = 'RGBA' if alpha else 'RGB'
        sc.render.dither_intensity = 0
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = max(W, H)
        cam.location = (W / 2, H / 2, 10)
        sc.collection.objects.link(cam)
        sc.camera = cam
        s.passes = []
        s.z = 0.0
        s.mats = {}

    # ---- materials
    def _out(s, m, nb, col, height):
        """Emission of col, or of height on the height pass."""
        pv = nb.new('ShaderNodeValue')
        pv.outputs[0].default_value = 0
        c = nb.mix(pv.outputs[0], col, height if isinstance(height, bpy.types.NodeSocket) else (height, height, height))
        e = nb.new('ShaderNodeEmission')
        nb.put(e.inputs['Color'], c)
        o = nb.new('ShaderNodeOutputMaterial')
        nb.nt.links.new(e.outputs[0], o.inputs['Surface'])
        s.passes.append(pv)
        return e

    def flat(s, hexc, h=0.5):
        key = (hexc, h)
        if key not in s.mats:
            m = bpy.data.materials.new(s.name + '_flat')
            m.use_nodes = True
            nb = Nodes(m)
            s._out(m, nb, lin(hexc), h)
            s.mats[key] = m
        return s.mats[key]

    def proc(s, fn):
        """A material from a node-building function fn(nb) -> (colour socket, height socket or float)."""
        m = bpy.data.materials.new(s.name + '_proc')
        m.use_nodes = True
        nb = Nodes(m)
        col, h = fn(nb)
        s._out(m, nb, col, h)
        return m

    def overlay(s, fn):
        """A see-through layer over everything drawn so far. fn(nb) -> (colour, height, how much of it to blend in)."""
        m = bpy.data.materials.new(s.name + '_ov')
        m.use_nodes = True
        nb = Nodes(m)
        col, h, f = fn(nb)
        pv = nb.new('ShaderNodeValue')
        pv.outputs[0].default_value = 0
        e = nb.new('ShaderNodeEmission')
        nb.put(e.inputs['Color'], nb.mix(pv.outputs[0], col, h))
        tr = nb.new('ShaderNodeBsdfTransparent')
        mx = nb.new('ShaderNodeMixShader')
        nb.put(mx.inputs[0], f)
        nb.nt.links.new(tr.outputs[0], mx.inputs[1])
        nb.nt.links.new(e.outputs[0], mx.inputs[2])
        o = nb.new('ShaderNodeOutputMaterial')
        nb.nt.links.new(mx.outputs[0], o.inputs['Surface'])
        s.passes.append(pv)
        s.rect(0, 0, s.W, s.H, m, uv=True)

    # ---- geometry
    def _z(s):
        s.z += 0.002
        return s.z

    def _offsets(s, xs, ys):
        if not s.tile:
            return [(0, 0)]
        out = []
        for ox in (-s.W, 0, s.W):
            for oy in (-s.H, 0, s.H):
                if max(xs) + ox > 0 and min(xs) + ox < s.W and max(ys) + oy > 0 and min(ys) + oy < s.H:
                    out.append((ox, oy))
        return out

    def poly(s, pts, m, uv=False):
        if isinstance(m, str):
            m = s.flat(m)
        z = s._z()
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        for ox, oy in s._offsets(xs, ys):
            me = bpy.data.meshes.new('p')
            me.from_pydata([(x + ox, y + oy, z) for x, y in pts], [], [list(range(len(pts)))])
            if uv:
                lay = me.uv_layers.new()
                for lp in me.loops:
                    x, y = pts[lp.vertex_index]
                    lay.data[lp.index].uv = (x / s.W, y / s.H)
            me.materials.append(m)
            ob = bpy.data.objects.new('p', me)
            s.sc.collection.objects.link(ob)

    def rect(s, x, y, w, h, m, uv=False):
        s.poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], m, uv)

    def rrect(s, x, y, w, h, r, m, n=6):
        pts = []
        for cx, cy, a0 in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
            for i in range(n + 1):
                a = math.radians(a0 + 90 * i / n)
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        s.poly(pts, m)

    def circle(s, x, y, r, m, n=48):
        s.poly([(x + r * math.cos(TAU * i / n), y + r * math.sin(TAU * i / n)) for i in range(n)], m)

    def ring(s, x, y, r0, r1, m, n=64, a0=0.0, a1=TAU):
        full = abs(a1 - a0 - TAU) < 1e-6
        k = n if full else n + 1
        outer = [(x + r1 * math.cos(a0 + (a1 - a0) * i / n), y + r1 * math.sin(a0 + (a1 - a0) * i / n)) for i in range(k)]
        inner = [(x + r0 * math.cos(a0 + (a1 - a0) * i / n), y + r0 * math.sin(a0 + (a1 - a0) * i / n)) for i in range(k)]
        if full:
            for i in range(n):
                j = (i + 1) % n
                s.poly([outer[i], outer[j], inner[j], inner[i]], m)
        else:
            s.poly(outer + inner[::-1], m)

    def line(s, x1, y1, x2, y2, wd, m):
        dx, dy = x2 - x1, y2 - y1
        d = math.hypot(dx, dy) or 1
        nx, ny = -dy / d * wd / 2, dx / d * wd / 2
        s.poly([(x1 + nx, y1 + ny), (x2 + nx, y2 + ny), (x2 - nx, y2 - ny), (x1 - nx, y1 - ny)], m)

    def star(s, x, y, r0, r1, pts_n, m, rot=0.0):
        s.poly([(x + (r1 if i % 2 == 0 else r0) * math.cos(rot + math.pi / 2 + math.pi * i / pts_n),
                 y + (r1 if i % 2 == 0 else r0) * math.sin(rot + math.pi / 2 + math.pi * i / pts_n)) for i in range(2 * pts_n)], m)

    def text(s, txt, x, y, size, m, rot=0.0, fnt=SERIF_B, align='CENTER', valign='CENTER', space=1.0):
        if isinstance(m, str):
            m = s.flat(m)
        z = s._z()
        for ox, oy in s._offsets([x - size * len(txt), x + size * len(txt)], [y - size, y + size]):
            cu = bpy.data.curves.new('t', 'FONT')
            cu.body = txt
            if font(fnt):
                cu.font = font(fnt)
            cu.size = size
            cu.align_x = align
            cu.align_y = valign
            cu.space_character = space
            cu.resolution_u = 6
            ob = bpy.data.objects.new('t', cu)
            ob.location = (x + ox, y + oy, z)
            ob.rotation_euler = (0, 0, rot)
            cu.materials.append(m)
            s.sc.collection.objects.link(ob)

    def arctext(s, txt, cx, cy, R, size, m, fnt=DISPLAY, mid=-math.pi / 2, track=0.12):
        """Text along a circle, centred on angle mid, read from outside the circle with letter tops toward the centre."""
        ws = [char_width(ch, size, fnt) + size * track for ch in txt]
        total = sum(ws)
        a = mid - total / R / 2  # below the centre, reading left to right means the angle grows
        for ch, w in zip(txt, ws):
            ac = a + w / 2 / R
            if ch != ' ':
                s.text(ch, cx + R * math.cos(ac), cy + R * math.sin(ac), size, m, rot=ac + math.pi / 2, fnt=fnt, valign='CENTER')
            a += w / R

    # ---- output
    def render(s, path, mode='color'):
        for pv in s.passes:
            pv.outputs[0].default_value = 0 if mode == 'color' else 1
        vs = s.sc.view_settings
        vs.view_transform = 'Standard' if mode == 'color' else 'Raw'
        vs.look = 'None'
        vs.exposure = 0
        vs.gamma = 1
        s.sc.render.filepath = path
        bpy.ops.render.render(write_still=True, scene=s.sc.name)
        return path

    def free(s):
        for ob in list(s.sc.collection.objects):
            data = ob.data
            bpy.data.objects.remove(ob)
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)
            elif isinstance(data, bpy.types.Camera):
                bpy.data.cameras.remove(data)
        for m in list(bpy.data.materials):
            if m.name.startswith(s.name + '_') and not m.users:
                bpy.data.materials.remove(m)
        bpy.data.scenes.remove(s.sc)


def normal_map(hpath, npath, strength):
    img = bpy.data.images.load(hpath)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    H = a.reshape(h, w, 4)[:, :, 0].astype(np.float64)
    bpy.data.images.remove(img)
    dx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * strength
    dy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(H)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    rgba = np.dstack([n * 0.5 + 0.5, np.ones_like(H)]).astype(np.float32)
    out = bpy.data.images.new(os.path.basename(npath), w, h)
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = npath
    out.file_format = 'PNG'
    out.save()
    bpy.data.images.remove(out)
    os.remove(hpath)


# ================================================================== the textures
def surface(name, px, fn, normal=0.0):
    """A seamless tile. fn(sheet) draws it."""
    s = Sheet(name, 1, 1, px, px, tile=True)
    fn(s)
    s.render(os.path.join(TEX, name + '.png'))
    if normal:
        s.render(os.path.join(TEX, name + '_h.png'), 'height')
        normal_map(os.path.join(TEX, name + '_h.png'), os.path.join(TEX, name + '_n.png'), normal)
    s.free()


def fibres(s, scale, amount, ru=1.0, rv=1.0, off=0.0):
    """Darken by fine noise, and put the same noise on the height pass."""
    def fn(nb):
        n = nb.noise(scale, 3, 0.65, ru, rv, off)
        return (0, 0, 0), n, nb.mul(nb.math('SUBTRACT', 1.0, n), amount)
    s.overlay(fn)


def _bg(s, fn):
    s.rect(0, 0, s.W, s.H, s.proc(fn), uv=True)


def felt(hexc):
    def bg(nb):
        mott = nb.noise(2.5, 5, 0.55, off=3.1)
        fib = nb.noise(28, 3, 0.7, off=7.7)
        k = nb.add(0.78, nb.mul(mott, 0.32), nb.mul(fib, 0.16))
        return nb.scale_col(lin(hexc), k), fib
    return lambda s: _bg(s, bg)


def leather(hexc):
    def bg(nb):
        edge = nb.voronoi(9, 'DISTANCE_TO_EDGE', out='Distance')
        crease = nb.math('POWER', nb.math('MINIMUM', nb.mul(edge, 7.0), 1.0), 0.5)
        mott = nb.noise(3, 6, 0.6, off=2.2)
        k = nb.mul(nb.add(0.55, nb.mul(crease, 0.45)), nb.add(0.85, nb.mul(mott, 0.3)))
        return nb.scale_col(lin(hexc), k), nb.add(nb.mul(crease, 0.8), nb.mul(mott, 0.2))
    return lambda s: _bg(s, bg)


def wood(light, dark, rings=7, fine=True):
    def bg(nb):
        u, v = nb.uv()
        warp = nb.noise(1.6, 5, 0.55, ru=0.6, rv=1.4, off=1.3)
        band = nb.math('SINE', nb.mul(nb.add(nb.mul(v, rings), nb.mul(warp, 2.2)), TAU))
        band = nb.math('POWER', nb.add(nb.mul(band, 0.5), 0.5), 1.6)
        streak = nb.noise(5, 5, 0.65, ru=0.08, rv=6.0, off=5.5)
        pores = nb.noise(40, 2, 0.5, ru=0.05, rv=1.0, off=8.8)
        f = nb.add(nb.mul(band, 0.5), nb.mul(streak, 0.4), nb.mul(pores, 0.1))
        col = nb.ramp(f, [(0.15, dark), (0.85, light)])
        return col, nb.mul(f, 0.6)
    return lambda s: _bg(s, bg)


def marble(base, vein, dark):
    def bg(nb):
        u, v = nb.uv()
        warp = nb.noise(1.4, 8, 0.6, off=4.2)
        w = nb.math('SINE', nb.mul(nb.add(nb.add(u, v), nb.mul(warp, 1.8)), TAU * 2))
        w = nb.math('POWER', nb.math('ABSOLUTE', w), 0.18)
        cloud = nb.noise(4, 6, 0.6, off=9.1)
        col = nb.mix(nb.math('SUBTRACT', 1.0, w), nb.ramp(cloud, [(0.3, base), (0.75, dark)]), lin(vein))
        return col, 0.5
    return lambda s: _bg(s, bg)


def plain_noise(a, b, scale=4, detail=6):
    def bg(nb):
        n = nb.noise(scale, detail, 0.6, off=1.7)
        g = nb.noise(scale * 8, 2, 0.5, off=6.3)
        return nb.ramp(nb.add(nb.mul(n, 0.8), nb.mul(g, 0.2)), [(0.3, a), (0.7, b)]), nb.add(nb.mul(n, 0.5), nb.mul(g, 0.5))
    return lambda s: _bg(s, bg)


def brushed(a, b):
    def bg(nb):
        n = nb.noise(5, 3, 0.5, ru=0.05, rv=4.0, off=2.0)
        return nb.ramp(n, [(0.25, a), (0.75, b)]), 0.5
    return lambda s: _bg(s, bg)


def carpet(s):
    """Casino carpet: a burgundy field with a gold lattice and medallions."""
    def bg(nb):
        m = nb.noise(3, 5, 0.6, off=2.4)
        return nb.ramp(m, [(0.3, '#4c0a17'), (0.7, '#62101f')]), 0.4
    _bg(s, bg)
    gold, gold_d, teal, navy, cream, red = '#c99a3c', '#8a6524', '#12585c', '#1b2552', '#e8d29c', '#8e1a2c'
    for (cx, cy) in ((0, 0), (0.5, 0.5)):
        # lattice
        for dx, dy in ((0.25, 0.25), (-0.25, 0.25)):
            s.line(cx - dx, cy - dy, cx + dx, cy + dy, 0.012, s.flat(gold, 0.7))
    for (cx, cy) in ((0, 0),):
        s.circle(cx, cy, 0.12, s.flat(navy, 0.55))
        s.ring(cx, cy, 0.105, 0.12, s.flat(gold, 0.7))
        s.star(cx, cy, 0.045, 0.1, 8, s.flat(gold, 0.7))
        s.star(cx, cy, 0.03, 0.065, 8, s.flat(teal, 0.6), rot=math.pi / 8)
        s.circle(cx, cy, 0.022, s.flat(cream, 0.65))
    cx, cy = 0.5, 0.5
    s.star(cx, cy, 0.09, 0.16, 4, s.flat(gold, 0.7))
    s.star(cx, cy, 0.075, 0.14, 4, s.flat(red, 0.6))
    s.circle(cx, cy, 0.06, s.flat(teal, 0.55))
    s.ring(cx, cy, 0.052, 0.06, s.flat(cream, 0.65))
    s.star(cx, cy, 0.018, 0.045, 6, s.flat(gold, 0.7))
    for (x, y) in ((0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)):
        s.star(x, y, 0.012, 0.035, 4, s.flat(cream, 0.65), rot=math.pi / 4)
        s.circle(x, y, 0.009, s.flat(gold_d, 0.6))
    for (x, y) in ((0.5, 0.0), (0.0, 0.5)):
        s.circle(x, y, 0.03, s.flat(teal, 0.6))
        s.ring(x, y, 0.03, 0.038, s.flat(gold, 0.7))
        s.circle(x, y, 0.012, s.flat(gold, 0.7))
    fibres(s, 70, 0.32, off=1.1)


def wallpaper(s):
    """Damask: a flocked pattern only a shade darker than the paper."""
    _bg(s, lambda nb: (nb.ramp(nb.noise(4, 5, 0.6, off=4.4), [(0.3, '#521020'), (0.7, '#5f1426')]), 0.4))
    dk, st = '#420a18', '#6b1a2c'
    for x in (0.0, 1.0):
        s.rect(x - 0.006, 0, 0.012, 1, s.flat(st, 0.5))
    for (cx, cy, k) in ((0.5, 0.5, 1.0), (0.0, 0.0, 1.0), (0.5, 0.0, 0.55), (0.0, 0.5, 0.55)):
        m = s.flat(dk, 0.75)
        s.poly([(cx, cy + 0.2 * k), (cx + 0.07 * k, cy + 0.06 * k), (cx + 0.03 * k, cy - 0.12 * k), (cx, cy - 0.17 * k),
                (cx - 0.03 * k, cy - 0.12 * k), (cx - 0.07 * k, cy + 0.06 * k)], m)
        for sx in (-1, 1):
            s.ring(cx + sx * 0.1 * k, cy + 0.02 * k, 0.04 * k, 0.065 * k, m, n=32, a0=-math.pi / 2 if sx > 0 else math.pi / 2,
                   a1=math.pi if sx > 0 else 2 * math.pi)
            s.circle(cx + sx * 0.14 * k, cy + 0.1 * k, 0.02 * k, m)
            s.poly([(cx + sx * 0.02 * k, cy - 0.15 * k), (cx + sx * 0.12 * k, cy - 0.2 * k), (cx + sx * 0.05 * k, cy - 0.1 * k)], m)
        s.circle(cx, cy + 0.24 * k, 0.025 * k, m)
    fibres(s, 90, 0.18, off=2.9)


# ------------------------------------------------------------------ the blackjack layout printed on the felt
BJ_W, BJ_H = 3.0, 1.98  # felt from x -1.5..1.5, z -0.48..1.5 (table space); the image puts the dealer at the top
BJ_SEATS = (-64, -32, 0, 32, 64)


def bj_felt(name, hexc, mn, mx, px=2048):
    s = Sheet(name, BJ_W, BJ_H, px, round(px * BJ_H / BJ_W), samples=16)
    felt(hexc)(s)
    cx, cy = 1.5, 1.5  # the table's centre in the image
    gold, cream = '#e2b85a', '#f2e6c8'
    g, c = s.flat(gold, 0.6), s.flat(cream, 0.6)
    # big arcs of print
    s.arctext('BLACKJACK PAYS 3 TO 2', cx, cy, 0.56, 0.085, g, fnt=DISPLAY)
    s.ring(cx, cy, 0.455, 0.462, g, n=90, a0=math.radians(-150), a1=math.radians(-30))
    s.arctext('DEALER MUST DRAW TO 16 AND STAND ON ALL 17s', cx, cy, 0.41, 0.042, c, fnt=SERIF)
    s.ring(cx, cy, 0.67, 0.676, g, n=120, a0=math.radians(-158), a1=math.radians(-22))
    s.ring(cx, cy, 0.80, 0.806, g, n=120, a0=math.radians(-152), a1=math.radians(-28))
    s.arctext('INSURANCE PAYS 2 TO 1', cx, cy, 0.738, 0.05, g, fnt=DISPLAY)
    # betting spots: main bet, and the two side bets beside it
    for a in BJ_SEATS:
        a = math.radians(a)
        ang = -math.pi / 2 + a
        x, y = cx + math.cos(ang) * 1.12, cy + math.sin(ang) * 1.12
        s.ring(x, y, 0.118, 0.13, g, n=56)
        s.ring(x, y, 0.096, 0.1, g, n=56)
        for side, lab in ((-1, 'PP'), (1, '21+3')):
            sa = ang + side * 0.15
            sx, sy = cx + math.cos(sa) * 1.32, cy + math.sin(sa) * 1.32
            s.ring(sx, sy, 0.048, 0.055, c, n=36)
            s.text(lab, sx, sy, 0.03 if lab == 'PP' else 0.024, c, rot=ang + math.pi / 2, fnt=SERIF_B)
    # the house mark, under the dealer's hands
    s.text('BIG MONEY', cx, cy + 0.02, 0.11, g, fnt=DISPLAY)
    s.text('MIN $%s  ·  MAX $%s' % (f'{mn:,}', f'{mx:,}'), cx, cy - 0.1, 0.035, c, fnt=SERIF)
    # a thin gold border just inside the rail
    s.ring(cx, cy, 1.445, 1.452, g, n=160, a0=math.pi, a1=TAU)
    s.render(os.path.join(TEX, name + '.png'))
    s.free()


def pk_felt(name, hexc, px=1536):
    """Hold'em: an oval betting line and the house mark. Felt space x -1.8..1.8, z -0.9..0.9."""
    W, H = 3.6, 1.8
    s = Sheet(name, W, H, px, px // 2, samples=16)
    felt(hexc)(s)
    gold = s.flat('#e2b85a', 0.6)
    a, R = 0.9, 0.62
    def stad(R, n=40):
        pts = [(W / 2 + a + R * math.cos(-math.pi / 2 + math.pi * i / n), H / 2 + R * math.sin(-math.pi / 2 + math.pi * i / n)) for i in range(n + 1)]
        pts += [(W / 2 - a + R * math.cos(math.pi / 2 + math.pi * i / n), H / 2 + R * math.sin(math.pi / 2 + math.pi * i / n)) for i in range(n + 1)]
        return pts
    o, i = stad(R + 0.008), stad(R - 0.008)
    for k in range(len(o)):
        j = (k + 1) % len(o)
        s.poly([o[k], o[j], i[j], i[k]], gold)
    s.text('BIG MONEY', W / 2, H / 2 + 0.36, 0.13, gold, fnt=DISPLAY)
    s.text("TEXAS HOLD'EM", W / 2, H / 2 - 0.36, 0.06, gold, fnt=DISPLAY, rot=math.pi)
    s.render(os.path.join(TEX, name + '.png'))
    s.free()


# ------------------------------------------------------------------ playing cards
CARD_W, CARD_H = 0.25, 0.35  # design units per card
CELL_PX = (144, 200)
RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
SUIT_COL = ['#16161c', '#c8102e', '#c8102e', '#16161c']  # spades, hearts, diamonds, clubs


def suit(s, k, x, y, r, m, flip=False):
    """Suit pips built from circles and polygons. r is about half the pip's height."""
    f = -1 if flip else 1
    if k == 1:  # heart
        s.circle(x - r * 0.5, y + f * r * 0.25, r * 0.52, m, 24)
        s.circle(x + r * 0.5, y + f * r * 0.25, r * 0.52, m, 24)
        s.poly([(x - r * 0.98, y + f * r * 0.12), (x + r * 0.98, y + f * r * 0.12), (x, y - f * r * 1.0)], m)
    elif k == 2:  # diamond
        s.poly([(x, y + r), (x + r * 0.72, y), (x, y - r), (x - r * 0.72, y)], m)
    elif k == 0:  # spade
        s.circle(x - r * 0.5, y - f * r * 0.12, r * 0.5, m, 24)
        s.circle(x + r * 0.5, y - f * r * 0.12, r * 0.5, m, 24)
        s.poly([(x - r * 0.97, y - f * r * 0.02), (x + r * 0.97, y - f * r * 0.02), (x, y + f * r * 1.0)], m)
        s.poly([(x, y - f * r * 0.2), (x + r * 0.32, y - f * r * 0.95), (x - r * 0.32, y - f * r * 0.95)], m)
    else:  # club
        s.circle(x, y + f * r * 0.45, r * 0.42, m, 24)
        s.circle(x - r * 0.48, y - f * r * 0.1, r * 0.42, m, 24)
        s.circle(x + r * 0.48, y - f * r * 0.1, r * 0.42, m, 24)
        s.poly([(x, y + f * r * 0.1), (x + r * 0.3, y - f * r * 0.95), (x - r * 0.3, y - f * r * 0.95)], m)


PIPS = {  # where pips go, in card-face units (x -1..1, y -1..1)
    1: [(0, 0)], 2: [(0, .72), (0, -.72)], 3: [(0, .72), (0, 0), (0, -.72)],
    4: [(-.45, .72), (.45, .72), (-.45, -.72), (.45, -.72)],
    5: [(-.45, .72), (.45, .72), (0, 0), (-.45, -.72), (.45, -.72)],
    6: [(-.45, .72), (.45, .72), (-.45, 0), (.45, 0), (-.45, -.72), (.45, -.72)],
    7: [(-.45, .72), (.45, .72), (0, .36), (-.45, 0), (.45, 0), (-.45, -.72), (.45, -.72)],
    8: [(-.45, .72), (.45, .72), (0, .36), (-.45, 0), (.45, 0), (0, -.36), (-.45, -.72), (.45, -.72)],
    9: [(-.45, .72), (.45, .72), (-.45, .24), (.45, .24), (0, 0), (-.45, -.24), (.45, -.24), (-.45, -.72), (.45, -.72)],
    10: [(-.45, .72), (.45, .72), (0, .48), (-.45, .24), (.45, .24), (-.45, -.24), (.45, -.24), (0, -.48), (-.45, -.72), (.45, -.72)],
}


def card_face(s, x0, y0, rank, k):
    W, H = CARD_W, CARD_H
    col = s.flat(SUIT_COL[k])
    s.rrect(x0 + 0.004, y0 + 0.004, W - 0.008, H - 0.008, 0.02, s.flat('#fbf8f0'))
    rl = RANKS[rank]
    # corner indices
    for flip in (False, True):
        sx, sy = (x0 + 0.03, y0 + H - 0.04) if not flip else (x0 + W - 0.03, y0 + 0.04)
        rot = math.pi if flip else 0
        d = -1 if flip else 1
        s.text(rl, sx, sy, 0.05 if rl != '10' else 0.044, col, rot=rot, fnt=SERIF_B, space=0.85 if rl == '10' else 1)
        suit(s, k, sx, sy - d * 0.05, 0.015, col, flip)
    cx, cy = x0 + W / 2, y0 + H / 2
    if rank == 12:  # ace: one big ornate pip
        suit(s, k, cx, cy, 0.06, col)
        s.ring(cx, cy, 0.085, 0.088, s.flat('#b8933a'))
    elif rank >= 9:  # court cards
        fw, fh = W - 0.09, H - 0.12
        fx, fy = cx - fw / 2, cy - fh / 2
        tint = {9: '#2b4c9a', 10: '#a8243a', 11: '#d9a13a'}[rank]
        s.rrect(fx, fy, fw, fh, 0.01, s.flat('#b8933a'))
        s.rrect(fx + 0.004, fy + 0.004, fw - 0.008, fh - 0.008, 0.008, s.flat('#fff4dc'))
        s.rect(fx + 0.004, cy - 0.002, fw - 0.008, 0.004, s.flat('#b8933a'))
        for flip in (False, True):
            d = -1 if flip else 1
            yy = cy + d * fh * 0.25
            s.circle(cx, yy, 0.05, s.flat(tint))
            s.circle(cx, yy, 0.04, s.flat('#fff4dc'))
            s.text(rl, cx, yy - d * 0.002, 0.058, col, rot=math.pi if flip else 0, fnt=DISPLAY)
            # crown for K and Q, a feather for J
            ty = yy + d * 0.062
            if rank >= 10:
                s.poly([(cx - 0.03, ty), (cx + 0.03, ty), (cx + 0.034, ty + d * 0.028), (cx + 0.015, ty + d * 0.012),
                        (cx, ty + d * 0.03), (cx - 0.015, ty + d * 0.012), (cx - 0.034, ty + d * 0.028)], s.flat('#d9a13a'))
            else:
                s.poly([(cx - 0.004, ty - d * 0.004), (cx + 0.004, ty - d * 0.004), (cx + 0.02, ty + d * 0.03), (cx + 0.004, ty + d * 0.012)], s.flat(tint))
            suit(s, k, cx + (0.05 if not flip else -0.05), yy + d * 0.045, 0.012, col, flip)
    else:
        n = rank + 2
        for px, py in PIPS[n]:
            suit(s, k, cx + px * W * 0.3, cy + py * H * 0.36, 0.028 if n < 7 else 0.023, col, flip=py < 0)


def card_back(s, x0, y0, hexc, dark):
    W, H = CARD_W, CARD_H
    s.rrect(x0 + 0.004, y0 + 0.004, W - 0.008, H - 0.008, 0.02, s.flat('#fbf8f0'))
    s.rrect(x0 + 0.016, y0 + 0.016, W - 0.032, H - 0.032, 0.012, s.flat(hexc))
    m = s.flat(dark)
    for i in range(-6, 14):
        for j in range(-6, 14):
            x, y = x0 + 0.016 + i * 0.024, y0 + 0.016 + j * 0.024
            if x0 + 0.03 < x < x0 + W - 0.03 and y0 + 0.03 < y < y0 + H - 0.03 and (i + j) % 2 == 0:
                s.poly([(x, y + 0.01), (x + 0.01, y), (x, y - 0.01), (x - 0.01, y)], m)
    cx, cy = x0 + W / 2, y0 + H / 2
    s.circle(cx, cy, 0.05, s.flat('#fbf8f0'))
    s.circle(cx, cy, 0.043, s.flat(hexc))
    s.text('$', cx, cy, 0.07, s.flat('#e2b85a'), fnt=DISPLAY)


def cards_atlas():
    """13 ranks across, 4 suits down, and two backs in a 14th column. Written straight to www/assets/cards.png."""
    cols, rows = 14, 4
    s = Sheet('cards', cols * CARD_W, rows * CARD_H, cols * CELL_PX[0], rows * CELL_PX[1], alpha=True, samples=16)
    for k in range(4):
        for r in range(13):
            card_face(s, r * CARD_W, (rows - 1 - k) * CARD_H, r, k)
    card_back(s, 13 * CARD_W, (rows - 1) * CARD_H, '#a3162c', '#7a0e1f')
    card_back(s, 13 * CARD_W, (rows - 2) * CARD_H, '#1f3f8f', '#142a63')
    s.render(os.path.join(ASSETS, 'cards.png'))
    s.free()


# ------------------------------------------------------------------ chips
CHIPS = [(1, '#f1efe9', '#2b5cb8'), (5, '#c8202e', '#f1efe9'), (25, '#1f8a4a', '#f1efe9'), (100, '#18181c', '#f1efe9'),
         (500, '#6a2fa8', '#f1efe9'), (1000, '#e8a91c', '#18181c'), (5000, '#8a4a22', '#f1efe9')]


def chip_label(v):
    return f'{v // 1000}K' if v >= 1000 else str(v)


def chips_atlas():
    """One face per denomination, 4 x 2 cells: an outer band with edge spots, a gold ring and the value."""
    s = Sheet('chips', 4, 2, 1024, 512, samples=16)
    s.rect(0, 0, 4, 2, s.flat('#000000'))
    for n, (v, body, spot) in enumerate(CHIPS):
        cx, cy = n % 4 + 0.5, 1.5 - n // 4
        s.circle(cx, cy, 0.5, s.flat(body), 64)
        for i in range(8):
            a = TAU * i / 8
            pts = [(cx + R * math.cos(a + d), cy + R * math.sin(a + d)) for R, d in ((0.5, -0.17), (0.5, 0.17), (0.37, 0.15), (0.37, -0.15))]
            s.poly(pts, s.flat(spot))
        s.ring(cx, cy, 0.335, 0.35, s.flat('#e2b85a'), 64)
        s.circle(cx, cy, 0.335, s.flat('#f5efe0' if body != '#f1efe9' else '#e4e9f5'), 64)
        s.ring(cx, cy, 0.3, 0.31, s.flat(body), 64)
        lab = chip_label(v)
        s.text('$' + lab if len(lab) < 3 else lab, cx, cy + 0.02, 0.2 if len(lab) < 3 else 0.17, s.flat(body if body != '#f1efe9' else '#2b5cb8'), fnt=BLACK)
        s.text('BIG MONEY', cx, cy - 0.17, 0.055, s.flat('#8a6524'), fnt=SERIF_B)
    s.render(os.path.join(TEX, 'chips.png'))
    s.render(os.path.join(ASSETS, 'chips.png'))
    s.free()


# ------------------------------------------------------------------ what build_assets uses
# material name -> (image, normal map or None, metres per tile)
SURFACES = {
    'carpet': ('carpet', 'carpet_n', 1.9),
    'wall': ('wall', 'wall_n', 1.6),
    'wall_dark': ('wall_dark', None, 1.5),
    'ceiling': ('ceiling', None, 3.0),
    'wood': ('wood', 'wood_n', 1.2),
    'wood_dark': ('wood_dark', 'wood_dark_n', 1.0),
    'marble': ('marble', None, 1.8),
    'marble_black': ('marble_black', None, 1.8),
    'leather': ('leather', 'leather_n', 0.45),
    'leather_red': ('leather_red', 'leather_red_n', 0.45),
    'felt_green': ('felt_green', 'felt_n', 0.6),
    'felt_blue': ('felt_blue', 'felt_n', 0.6),
    'felt_red': ('felt_red', 'felt_n', 0.6),
    'felt_purple': ('felt_purple', 'felt_n', 0.6),
    'concrete': ('concrete', 'concrete_n', 2.5),
    'rock': ('rock', 'rock_n', 2.0),
    'rock_dark': ('rock_dark', 'rock_n', 2.0),
    'sand': ('sand', None, 2.0),
    'gold': ('gold', None, 0.6),
}
# whole-table prints: material name -> image (UVs are set by the table model)
PRINTS = {'bjfelt_green': 'bjfelt_green', 'bjfelt_red': 'bjfelt_red', 'pkfelt_blue': 'pkfelt_blue', 'pkfelt_purple': 'pkfelt_purple',
          'chip_face': 'chips'}


def build(force=False):
    os.makedirs(TEX, exist_ok=True)
    jobs = [
        ('carpet', 1024, carpet, 3.0),
        ('wall', 512, wallpaper, 2.0),
        ('wall_dark', 512, plain_noise('#230811', '#33101c', 5), 0),
        ('ceiling', 256, plain_noise('#0e070c', '#1c0e18', 6), 0),
        ('wood', 512, wood('#94603a', '#5e3519', 9), 2.0),
        ('wood_dark', 512, wood('#5a341d', '#24120a', 12), 2.0),
        ('marble', 512, marble('#ece6da', '#9a8f80', '#d6cdbd'), 0),
        ('marble_black', 512, marble('#1c1c22', '#8a8070', '#0e0e12'), 0),
        ('leather', 512, leather('#3c2419'), 4.0),
        ('leather_red', 512, leather('#8c1524'), 4.0),
        ('felt_green', 512, felt('#0e6a3a'), 0),
        ('felt_blue', 512, felt('#1a4c98'), 0),
        ('felt_red', 512, felt('#8a1a2a'), 0),
        ('felt_purple', 512, felt('#4b2a86'), 0),
        ('felt', 512, felt('#808080'), 1.5),  # only its normal map is used
        ('concrete', 512, plain_noise('#6c6f74', '#8a8d92', 5), 1.5),
        ('rock', 512, plain_noise('#4f565e', '#78808a', 3, 8), 3.0),
        ('rock_dark', 512, plain_noise('#30363c', '#4c535a', 3, 8), 0),
        ('sand', 512, plain_noise('#b49c66', '#d6c290', 9), 0),
        ('gold', 256, brushed('#c08e2c', '#e8bd55'), 0),
    ]
    for name, px, fn, nrm in jobs:
        if force or not os.path.exists(os.path.join(TEX, name + '.png')):
            surface(name, px, fn, nrm)
    if force or not os.path.exists(os.path.join(TEX, 'bjfelt_red.png')):
        bj_felt('bjfelt_green', '#0e6a3a', 10, 500)
        bj_felt('bjfelt_red', '#8a1a2a', 100, 5000)
    if force or not os.path.exists(os.path.join(TEX, 'pkfelt_purple.png')):
        pk_felt('pkfelt_blue', '#1a4c98')
        pk_felt('pkfelt_purple', '#4b2a86')
    if force or not os.path.exists(os.path.join(ASSETS, 'cards.png')):
        cards_atlas()
    if force or not os.path.exists(os.path.join(TEX, 'chips.png')):
        chips_atlas()


def path(name):
    return os.path.join(TEX, name + '.png')
