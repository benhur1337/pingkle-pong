"""Builds the low-poly game models and exports them as GLB files.

Run either way, from the repository root:

    blender --background --python assets/blender/build_assets.py
    python assets/blender/build_assets.py      # needs `pip install bpy`

Everything is modelled procedurally so the court always matches
assets/court.json, which the game simulation reads too. Models are written to
public/models/. All geometry is flat-shaded with plain material colours and no
textures, which keeps the files tiny.

Coordinates below are in *game* space (x right, y up, z toward player 0) and
converted to Blender's z-up space on the way in.
"""

import json
import math
import os
import random
import sys

import bpy  # must come first: the bpy module makes bmesh/mathutils importable

import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT_DIR = os.path.join(ROOT, "public", "models")

with open(os.path.join(ROOT, "assets", "court.json")) as f:
    COURT = json.load(f)

W = COURT["width"]
L = COURT["length"]
KITCHEN = COURT["kitchen"]
NET_H = COURT["netHeight"]
POST_OFFSET = COURT["postOffset"]
RUNOFF_X = COURT["runoffX"]
RUNOFF_Z = COURT["runoffZ"]
LINE_W = COURT["lineWidth"]
HALF_W = W / 2
HALF_L = L / 2

PALETTE = {
    # court
    "Grass": "#7ccf6a",
    "Apron": "#2a9d6f",
    "CourtA": "#2f7fd6",
    "CourtB": "#3d90e8",
    "Kitchen": "#f08a4b",
    "Line": "#ffffff",
    # net
    "NetCord": "#2b2f3a",
    "NetTape": "#ffffff",
    "Post": "#f4c542",
    # paddle (the game re-tints "Face" per player)
    "Face": "#f2f2f2",
    "Edge": "#22262e",
    "Grip": "#3a3f4b",
    # ball
    "Ball": "#e8f03c",
    "Hole": "#8e9a12",
    # props
    "Fence": "#3d4a5c",
    "Board": "#1f6f8f",
    "Wood": "#c98d4f",
    "Metal": "#c9d1dc",
    "Trunk": "#8a5a3c",
    "LeafA": "#3fae5a",
    "LeafB": "#2f9050",
    "Cloud": "#ffffff",
    "Lamp": "#fff3b0",
    "FanRed": "#e2574c",
    "FanBlue": "#4c8fe2",
    "FanYellow": "#f2c94c",
    "FanPurple": "#9b6fd6",
    "Skin": "#f1c7a3",
}


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(hex_color):
    h = hex_color.lstrip("#")
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4))


def get_material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    r, g, b = hex_to_linear(PALETTE[name])
    mat.diffuse_color = (r, g, b, 1)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True  # newer Blender always uses nodes
    if mat.node_tree:
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                node.inputs["Base Color"].default_value = (r, g, b, 1)
                node.inputs["Roughness"].default_value = 0.85
                node.inputs["Metallic"].default_value = 0.0
    return mat


def B(x, y, z):
    """Game coordinates -> Blender coordinates."""
    return Vector((x, -z, y))


class Asset:
    """Collects primitives into one mesh with a material slot per colour."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.materials = []

    def _slot(self, mat_name):
        if mat_name not in self.materials:
            self.materials.append(mat_name)
        return self.materials.index(mat_name)

    def _paint(self, verts, mat_name):
        slot = self._slot(mat_name)
        for face in {f for v in verts for f in v.link_faces}:
            face.material_index = slot

    def box(self, mat, center, size, yaw=0.0):
        """Axis-aligned box (optionally turned about the vertical axis)."""
        cx, cy, cz = center
        sx, sy, sz = size
        m = (
            Matrix.Translation(B(cx, cy, cz))
            @ Matrix.Rotation(yaw, 4, "Z")
            @ Matrix.Diagonal((sx, sz, sy, 1))
        )
        out = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        self._paint(out["verts"], mat)

    def cyl(self, mat, base, radius, height, segments=8, radius_top=None):
        """Upright cylinder or cone standing on `base`."""
        bx, by, bz = base
        top = radius if radius_top is None else radius_top
        m = Matrix.Translation(B(bx, by + height / 2, bz))
        out = bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            segments=segments,
            radius1=radius,
            radius2=top,
            depth=height,
            matrix=m,
        )
        self._paint(out["verts"], mat)

    def ico(self, mat, center, radius, subdivisions=1, squash=(1, 1, 1)):
        cx, cy, cz = center
        qx, qy, qz = squash
        m = Matrix.Translation(B(cx, cy, cz)) @ Matrix.Diagonal((qx, qz, qy, 1))
        out = bmesh.ops.create_icosphere(
            self.bm, subdivisions=subdivisions, radius=radius, matrix=m
        )
        self._paint(out["verts"], mat)
        return out["verts"]

    def disc(self, mat, center, normal, radius, segments=6):
        """Flat disc facing along `normal` (both in Blender space)."""
        rot = normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
        m = Matrix.Translation(center) @ rot
        out = bmesh.ops.create_circle(
            self.bm, cap_ends=True, segments=segments, radius=radius, matrix=m
        )
        self._paint(out["verts"], mat)

    def prism(self, mat, outline, half_depth, y_offset=0.0):
        """Extrudes a 2D outline (game x, y) along game z, centred on z = 0."""
        front = [self.bm.verts.new(B(x, y + y_offset, half_depth)) for x, y in outline]
        back = [self.bm.verts.new(B(x, y + y_offset, -half_depth)) for x, y in outline]
        n = len(outline)
        self.bm.faces.new(front)
        self.bm.faces.new(list(reversed(back)))
        for i in range(n):
            j = (i + 1) % n
            self.bm.faces.new([front[i], back[i], back[j], front[j]])
        self._paint(front + back, mat)

    def export(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        tris = sum(len(f.verts) - 2 for f in self.bm.faces)
        self.bm.free()
        for mat_name in self.materials:
            mesh.materials.append(get_material(mat_name))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        for other in bpy.context.scene.objects:
            other.select_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        path = os.path.join(OUT_DIR, self.name + ".glb")
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_yup=True,
        )
        bpy.data.objects.remove(obj, do_unlink=True)
        print(f"  {self.name}.glb  {tris} tris  {os.path.getsize(path) / 1024:.1f} kB")


# --------------------------------------------------------------------------
# Models
# --------------------------------------------------------------------------


def rounded_rect(width, height, corner):
    """Outline of a rectangle with chamfered corners, bottom edge on y = 0."""
    hw = width / 2
    c = corner
    return [
        (-hw + c, 0), (hw - c, 0), (hw, c), (hw, height - c),
        (hw - c, height), (-hw + c, height), (-hw, height - c), (-hw, c),
    ]


def build_paddle():
    """Origin at the bottom of the handle; the face looks along +/- z."""
    a = Asset("paddle")
    grip_len = 0.13
    a.cyl("Edge", (0, 0, 0), 0.03, 0.02, segments=8)  # butt cap
    a.cyl("Grip", (0, 0.02, 0), 0.022, grip_len, segments=8)
    a.box("Edge", (0, grip_len + 0.035, 0), (0.07, 0.05, 0.03))  # throat
    head_y = grip_len + 0.05
    a.prism("Edge", rounded_rect(0.21, 0.27, 0.05), 0.014, head_y)
    # Raised coloured panel poking through both sides of the head.
    a.prism("Face", rounded_rect(0.175, 0.235, 0.04), 0.019, head_y + 0.0175)
    a.export()


def build_ball():
    """Unit-radius wiffle ball; the game scales it."""
    a = Asset("ball")
    verts = a.ico("Ball", (0, 0, 0), 1.0, subdivisions=2)
    directions = [v.co.normalized() for v in verts]
    for d in directions:
        a.disc("Hole", d * 1.004, d, 0.11, segments=6)
    a.export()


def build_court():
    a = Asset("court")
    line_h = 0.012
    lw = LINE_W
    # Surroundings
    a.box("Grass", (0, -0.06, 0), (90, 0.04, 90))
    apron_w = W + 2 * RUNOFF_X + 1.6
    apron_l = L + 2 * RUNOFF_Z + 1.6
    a.box("Apron", (0, -0.025, 0), (apron_w, 0.03, apron_l))
    # Playing surface: kitchen band across the middle, four service courts.
    a.box("Kitchen", (0, -0.005, 0), (W, 0.01, 2 * KITCHEN))
    service_len = HALF_L - KITCHEN
    for sz in (1, -1):
        for sx in (1, -1):
            mat = "CourtA" if sx * sz > 0 else "CourtB"
            a.box(
                mat,
                (sx * W / 4, -0.005, sz * (KITCHEN + service_len / 2)),
                (HALF_W, 0.01, service_len),
            )
    # Lines
    y = line_h / 2
    for sx in (1, -1):
        a.box("Line", (sx * HALF_W, y, 0), (lw, line_h, L + lw))  # sidelines
    for sz in (1, -1):
        a.box("Line", (0, y, sz * HALF_L), (W + lw, line_h, lw))  # baselines
        a.box("Line", (0, y, sz * KITCHEN), (W, line_h, lw))  # kitchen lines
        a.box(
            "Line", (0, y, sz * (KITCHEN + service_len / 2)), (lw, line_h, service_len)
        )  # centre lines
    a.export()


def build_net():
    a = Asset("net")
    half = HALF_W + POST_OFFSET
    for sx in (1, -1):
        a.cyl("Post", (sx * half, 0, 0), 0.05, NET_H + 0.05, segments=8)
        a.cyl("Post", (sx * half, NET_H + 0.05, 0), 0.07, 0.05, segments=8)
        a.cyl("Post", (sx * half, 0, 0), 0.11, 0.04, segments=8)
    span = 2 * half
    tape = 0.07
    a.box("NetTape", (0, NET_H - tape / 2, 0), (span, tape, 0.035))
    a.box("NetTape", (0, 0.06, 0), (span, 0.03, 0.02))
    a.box("NetTape", (0, NET_H / 2, 0), (0.06, NET_H, 0.025))  # centre strap
    cord = 0.014
    mesh_top = NET_H - tape
    mesh_bottom = 0.075
    n_vertical = 30
    for i in range(1, n_vertical):
        x = -half + span * i / n_vertical
        a.box(
            "NetCord",
            (x, (mesh_top + mesh_bottom) / 2, 0),
            (cord, mesh_top - mesh_bottom, cord),
        )
    n_horizontal = 5
    for i in range(1, n_horizontal + 1):
        yy = mesh_bottom + (mesh_top - mesh_bottom) * i / (n_horizontal + 1)
        a.box("NetCord", (0, yy, 0), (span, cord, cord))
    a.export()


def tree(a, rng, x, z):
    height = rng.uniform(3.2, 5.0)
    trunk = height * 0.35
    a.cyl("Trunk", (x, 0, z), 0.22, trunk, segments=6, radius_top=0.16)
    leaf = rng.choice(["LeafA", "LeafB"])
    if rng.random() < 0.5:
        # Pine: stacked cones
        a.cyl(leaf, (x, trunk * 0.8, z), 1.5, height * 0.5, segments=7, radius_top=0.5)
        a.cyl(leaf, (x, trunk * 0.8 + height * 0.35, z), 1.1, height * 0.5,
              segments=7, radius_top=0.0)
    else:
        # Round canopy: a couple of blobs
        r = height * 0.33
        a.ico(leaf, (x, trunk + r * 0.7, z), r, subdivisions=1, squash=(1, 0.9, 1))
        a.ico(leaf, (x + r * 0.5, trunk + r * 1.3, z + r * 0.2), r * 0.65,
              subdivisions=1)


def spectator(a, rng, x, y, z):
    shirt = rng.choice(["FanRed", "FanBlue", "FanYellow", "FanPurple"])
    a.cyl(shirt, (x, y, z), 0.22, 0.55, segments=6, radius_top=0.17)
    a.ico("Skin", (x, y + 0.72, z), 0.17, subdivisions=1)


def build_props():
    a = Asset("props")
    rng = random.Random(7)
    side_x = HALF_W + RUNOFF_X + 0.8
    end_z = HALF_L + RUNOFF_Z + 0.8

    # Tall fences along both sides. The ends stay low so they never block the
    # cameras, which sit behind each baseline.
    fence_h = 2.6
    n_posts = 9
    for sx in (1, -1):
        for i in range(n_posts):
            z = -end_z + 2 * end_z * i / (n_posts - 1)
            a.cyl("Fence", (sx * side_x, 0, z), 0.06, fence_h, segments=6)
        for yy in (0.9, 1.75, fence_h - 0.05):
            a.box("Fence", (sx * side_x, yy, 0), (0.05, 0.05, 2 * end_z))
        a.box("Board", (sx * side_x, 0.35, 0), (0.06, 0.7, 2 * end_z))
    for sz in (1, -1):
        a.box("Board", (0, 0.2, sz * end_z), (2 * side_x + 0.06, 0.4, 0.06))

    # Benches inside the fence on the +x side, one per half.
    for sz in (1, -1):
        bx, bz = side_x - 0.9, sz * 3.2
        a.box("Wood", (bx, 0.45, bz), (0.45, 0.06, 1.8))
        a.box("Wood", (bx + 0.22, 0.8, bz), (0.06, 0.35, 1.8))
        for dz in (-0.75, 0.75):
            a.box("Metal", (bx, 0.21, bz + dz), (0.4, 0.42, 0.06))
            a.box("Metal", (bx + 0.22, 0.5, bz + dz), (0.05, 1.0, 0.05))

    # Umpire chair by the net post on the +x side.
    ux = HALF_W + POST_OFFSET + 1.0
    for dx in (-0.3, 0.3):
        for dz in (-0.3, 0.3):
            a.box("Metal", (ux + dx, 0.75, dz), (0.06, 1.5, 0.06))
    a.box("Wood", (ux, 1.5, 0), (0.75, 0.07, 0.75))
    a.box("Wood", (ux + 0.34, 1.9, 0), (0.07, 0.8, 0.75))

    # Bleachers with a small crowd on the -x side, outside the fence.
    rows = 4
    stand_len = 12.0
    for r in range(rows):
        rx = -(side_x + 1.2 + r * 0.8)
        ry = 0.4 + r * 0.45
        a.box("Metal", (rx, ry / 2, 0), (0.8, ry, stand_len))
        seats = 9
        for s in range(seats):
            if rng.random() < 0.72:
                z = -stand_len / 2 + stand_len * (s + 0.5) / seats + rng.uniform(-0.2, 0.2)
                spectator(a, rng, rx, ry, z)

    # Light poles at the four corners.
    for sx in (1, -1):
        for sz in (1, -1):
            px, pz = sx * (side_x + 0.4), sz * (end_z - 0.5)
            a.cyl("Metal", (px, 0, pz), 0.09, 7.5, segments=6)
            a.box("Metal", (px - sx * 0.5, 7.5, pz), (1.2, 0.1, 0.1))
            a.box("Lamp", (px - sx * 0.9, 7.35, pz), (0.7, 0.2, 0.45))

    # Trees scattered around the outside.
    spots = []
    for i in range(26):
        angle = 2 * math.pi * i / 26 + rng.uniform(-0.08, 0.08)
        radius = rng.uniform(17, 30)
        x, z = math.cos(angle) * radius * 0.8, math.sin(angle) * radius
        # Keep the view corridor behind each baseline clear.
        if abs(x) < 7 and abs(z) < 26:
            continue
        spots.append((x, z))
    for x, z in spots:
        tree(a, rng, x, z)

    # Clouds
    for _ in range(9):
        cx = rng.uniform(-45, 45)
        cz = rng.choice([-1, 1]) * rng.uniform(30, 55)
        cy = rng.uniform(13, 22)
        for k in range(rng.randint(3, 5)):
            a.ico(
                "Cloud",
                (cx + k * 2.1 + rng.uniform(-0.4, 0.4), cy + rng.uniform(-0.5, 0.5), cz),
                rng.uniform(1.5, 2.6),
                subdivisions=1,
                squash=(1.2, 0.7, 1),
            )
    a.export()


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if not hasattr(bpy.ops.export_scene, "gltf"):
        import addon_utils

        addon_utils.enable("io_scene_gltf2")
    print(f"Blender {bpy.app.version_string} -> {OUT_DIR}")
    build_paddle()
    build_ball()
    build_court()
    build_net()
    build_props()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback

        traceback.print_exc()
        sys.exit(1)
