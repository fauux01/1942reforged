"""Rebuild the FPS Testyard with Blender 4.2+ (authored with Blender 5.2).
Run: blender --background --python build_fps_testyard.py
Writes beside this script. Starts a NEW scene; run in a separate Blender process.
"""
import bpy
import bmesh
import math
import json
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
scene.unit_settings.length_unit = 'METERS'
scene.world = bpy.data.worlds.new('Testyard daylight')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.54, .64, .78, 1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = .6

collections = {}
def group(name):
    col = bpy.data.collections.new(name)
    scene.collection.children.link(col)
    collections[name] = col
    return col

ground = group('00 | Ground and perimeter')
curbs = group('01 | Curbs and stairs')
ramps = group('02 | Slope limits')
terrain = group('03 | Uneven terrain')
cover = group('04 | Cover and corners')
crawl = group('05 | Clearance tests')
building = group('06 | Two-story building and roof')
jumps = group('07 | Jump gaps')
balance = group('08 | Balance beams')
pool = group('09 | Empty pool')
range_ground = group('10 | Shooting range and access')
targets = group('11 | Individually addressable shooting targets')
tank_ground = group('12 | Tank proving ground')
airfield = group('13 | Airfield and apron')
decor = group('90 | Graphics - no collision')
markers = group('91 | Spawn and reference markers')
studio = group('99 | Cameras and lights - Blender only')

grid = bpy.data.images.new('Blender Color Grid - 4m repeat', width=1024, height=1024)
grid.generated_type = 'COLOR_GRID'
grid.filepath_raw = str(OUT / 'blender_color_grid.png')
grid.file_format = 'PNG'
grid.save()
grid.pack()

def material(name, color, grid_texture=False):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = .84
    if grid_texture:
        tex = m.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = grid
        tex.interpolation = 'Linear'
        tex.extension = 'REPEAT'
        m.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return m

GRID = material('01 | Standard Blender Color Grid', (1, 1, 1), True)
FLOOR = material('02 | Charcoal ground', (.055, .075, .085))
WHITE = material('03 | Ivory lettering', (.9, .94, .9))
ORANGE = material('04 | Safety orange', (1, .235, .035))
TEAL = material('05 | Cool teal', (.025, .57, .58))
YELLOW = material('06 | Safety yellow', (1, .69, .06))
PURPLE = material('07 | Clearance violet', (.54, .3, .85))
DARK = material('08 | Sign backplate', (.022, .035, .045))
BLUE = material('09 | Pool blue', (.08, .33, .65))
FIELD = material('10 | Open field', (.16, .22, .16))
EARTH = material('11 | Range berm', (.24, .20, .13))

def link(obj, col, mat=None, collision=True):
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    col.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    obj['collidable'] = collision
    obj['zone'] = col.name
    return obj

def uv_project(obj):
    """Dominant-axis projection, 4m per complete grid; no unapplied object scale."""
    mesh = obj.data
    uv = mesh.uv_layers.new(name='UVMap') if not mesh.uv_layers else mesh.uv_layers[0]
    mesh.update()
    for face in mesh.polygons:
        axis = max(range(3), key=lambda a: abs(face.normal[a]))
        for li in face.loop_indices:
            v = obj.matrix_world @ mesh.vertices[mesh.loops[li].vertex_index].co
            if axis == 2:
                xy = (v.x, v.y)
            elif axis == 1:
                xy = (v.x, v.z)
            else:
                xy = (v.y, v.z)
            uv.data[li].uv = (xy[0] / 4, xy[1] / 4)

def box(name, xyz, size, col, mat=GRID, collision=True):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    link(obj, col, mat, collision)
    uv_project(obj)
    return obj

def mesh_obj(name, verts, faces, col, mat=GRID, collision=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    mesh.materials.append(mat)
    obj['collidable'] = collision
    obj['zone'] = col.name
    uv_project(obj)
    return obj

def ramp(name, x, y, width, run, rise, col, z=0):
    # Positive Y ascent, solid wedge with bottom 5cm below starting elevation.
    xl, xr = x-width/2, x+width/2
    verts = [(xl,y,z-.05),(xr,y,z-.05),(xr,y+run,z-.05),(xl,y+run,z-.05),
             (xl,y,z),(xr,y,z),(xr,y+run,z+rise),(xl,y+run,z+rise)]
    return mesh_obj(name, verts, [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)], col)

def stairs(name, x, y, width, count, rise, tread, col, z=0):
    for i in range(count):
        h = (i+1)*rise
        box(f'{name} | step {i+1:02}', (x,y+(i+.5)*tread,z+h/2), (width,tread,h), col)
    return y+count*tread, z+count*rise

def text(name, body, xyz, size=.38, mat=WHITE, rotation=(0,0,0), align='LEFT'):
    curve = bpy.data.curves.new(name, 'FONT')
    curve.body = body
    curve.size = size
    curve.align_x = align
    curve.space_character = 1.1
    curve.extrude = 0
    obj = bpy.data.objects.new(name, curve)
    decor.objects.link(obj)
    obj.location = xyz
    obj.rotation_euler = rotation
    curve.materials.append(mat)
    obj['collidable'] = False
    return obj

def floor_label(body, x, y, size=.36, mat=WHITE):
    return text(body, body, (x,y,.018), size, mat)

def zone_title(number, title, x, y, width, accent):
    box('Zone '+number+' title panel', (x+width/2,y+.45,.009), (width,1.15,.014), decor, DARK, False)
    box('Zone '+number+' stripe', (x+.045,y+.45,.019), (.09,1.15,.012), decor, accent, False)
    floor_label(number+' / '+title, x+.3, y+.22, .48)

def marker(name, xyz, **props):
    obj = bpy.data.objects.new(name, None)
    markers.objects.link(obj)
    obj.location = xyz
    obj.empty_display_type = 'ARROWS'
    obj.empty_display_size = 1
    for k,v in props.items():
        obj[k] = v
    return obj

# Flat slab with genuine pool and terrain cutouts (no floor sealing either feature).
xs = [-32,-29,-15,16,28,32]
ys = [-28,9,10,22,23,28]
for xa, xb in zip(xs,xs[1:]):
    for ya, yb in zip(ys,ys[1:]):
        cx,cy = (xa+xb)/2,(ya+yb)/2
        if (16<cx<28 and 10<cy<22) or (-29<cx<-15 and 9<cy<23):
            continue
        box('Ground tile', (cx,cy,-.2), (xb-xa,yb-ya,.4), ground, FLOOR)

# Painted meter grid: deliberately decorative, excluded from colliders.
for x in range(-30,31,2):
    for ya,yb in [(-27,8),(24,27)]:
        box('2m floor grid', (x,(ya+yb)/2,.003), (.018,yb-ya,.004), decor, TEAL, False)
for y in range(-26,9,2):
    box('2m floor grid', (0,y,.003), (62,.018,.004), decor, TEAL, False)
for x in (-31.7,31.7):
    box('Perimeter wall', (x,0,.6), (.35,56,1.2), ground)
box('North perimeter wall', (0,27.7,.6), (63,.35,1.2), ground)
for xa,xb in [(-31.5,-6),(6,31.5)]:
    box('South perimeter with 12m access gate', ((xa+xb)/2,-27.7,.6), (xb-xa,.35,1.2), ground)

# 01: independently approached curb bars and three stair recipes.
zone_title('01','CURBS + STAIRS',-29,-26,14,ORANGE)
for i,h in enumerate([.05,.10,.15,.20,.30,.40]):
    x = -28+i*2.3
    box(f'Curb | {h:.2f}m', (x,-21,h/2), (1.7,3,h), curbs)
    floor_label(f'{h:.2f}m',x-.65,-23.5,.3)
for x,count,rise,tread in [(-27,12,.1,.4),(-22.5,6,.2,.4),(-18,4,.3,.4)]:
    end,top = stairs(f'Stairs | rise {rise:.2f}m',x,-15.5,2.4,count,rise,tread,curbs)
    box('Stair top landing',(x,end+.55,top/2),(2.4,1.1,top),curbs)
    floor_label(f'{rise:.2f} R / {tread:.2f} T',x-1.2,-16.3,.26)

# 02: fixed run, exact geometric angles.
zone_title('02','SLOPE LIMITS',-29,-4,14,TEAL)
for i,degrees in enumerate([10,20,30,45,55]):
    x = -28+i*2.6
    rise = 3.2*math.tan(math.radians(degrees))
    obj = ramp(f'Ramp | {degrees} degrees',x,-1,2,3.2,rise,ramps)
    obj['angle_degrees'] = degrees
    box(f'{degrees} degree top landing',(x,2.7,rise/2),(2,1,rise),ramps)
    floor_label(f'{degrees} deg',x-.8,-1.9,.31)

# 03: closed, triangulated continuous height field, flush around all four edges.
zone_title('03','UNEVEN GROUND',-29,24.5,14,TEAL)
nx,ny = 36,36
verts=[]
for j in range(ny+1):
    for i in range(nx+1):
        u,v=i/nx,j/ny
        edge = math.sin(math.pi*u)*math.sin(math.pi*v)
        h=edge*(.52+.25*math.sin(7*math.pi*u)*math.cos(6*math.pi*v)+.18*math.sin(13*math.pi*v+u*4))
        verts.append((-29+14*u,9+14*v,h))
faces=[]
for j in range(ny):
    for i in range(nx):
        a=j*(nx+1)+i
        faces.extend([(a,a+1,a+nx+2),(a,a+nx+2,a+nx+1)])
boundary = list(range(nx+1)) + [j*(nx+1)+nx for j in range(1,ny+1)] + [ny*(nx+1)+i for i in range(nx-1,-1,-1)] + [j*(nx+1) for j in range(ny-1,0,-1)]
bottom=[]
for idx in boundary:
    bottom.append(len(verts))
    vx,vy,vz=verts[idx]
    verts.append((vx,vy,-.4))
for i in range(len(boundary)):
    k=(i+1)%len(boundary)
    faces.append((boundary[i],bottom[i],bottom[k],boundary[k]))
faces.append(tuple(reversed(bottom)))
mesh_obj('Bumpy terrain | continuous triangulated surface',verts,faces,terrain)

# 04: low / standing cover, corners, thin surfaces, and round collision.
zone_title('04','COVER + CORNERS',-11,-26,21,ORANGE)
for x,h in [(-9,.6),(-4,1.0),(1,1.5),(6,2.0)]:
    box(f'Cover | {h:.1f}m high',(x,-21,h/2),(3,.6,h),cover)
    floor_label(f'{h:.1f}m',x-1,-22.8,.36)
box('L cover long',(-8,-14,1.25),(5,.35,2.5),cover)
box('L cover return',(-10.325,-12,1.25),(.35,3.65,2.5),cover)
box('Offset corridor west',(-3,-12,1.25),(.25,5,2.5),cover)
box('Offset corridor east',(-.8,-10.9,1.25),(.25,5,2.5),cover)
box('Thin wall | 0.10m',(3.2,-13,1.15),(.10,4,2.3),cover)
box('Thick wall | 0.50m',(6.6,-13,1.15),(.50,4,2.3),cover)
bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=.75,depth=2.4,location=(8,-18,1.2))
cylinder=bpy.context.object
cylinder.name='Round pillar | diameter 1.5m'
link(cylinder,cover,GRID)
uv_project(cylinder)
floor_label('CORNERS / THIN WALL / ROUND',-10,-17.5,.31)

# 05: overhead clearance is from floor to underside, not beam center.
zone_title('05','CRAWL + CLEARANCE',-10,-4.2,20,PURPLE)
for i,clearance in enumerate([.65,.95,1.25,1.65]):
    x=-7.8+i*4.5
    width=2.4
    for dx in [-width/2-.12,width/2+.12]:
        box('Crawl side wall',(x+dx,2,clearance/2),(.24,4,clearance),crawl)
    roof=box(f'Crawl ceiling | clear {clearance:.2f}m',(x,2,clearance+.12),(width+.48,4,.24),crawl)
    roof['clearance_m']=clearance
    floor_label(f'{clearance:.2f}m CLEAR',x-1.25,-.75,.29)
    box('Crawl exit threshold marking',(x,4.1,.01),(2.4,.12,.012),decor,PURPLE,False)
# Narrow doorframes, aligned away from tunnel entrances.
for i,width in enumerate([.65,.80,1.0,1.2]):
    x=-8+i*5
    for dx in [-width/2-.15,width/2+.15]:
        box(f'Width gate {width:.2f}m pillar',(x+dx,-6.8,1.1),(.3,.35,2.2),crawl)
    box(f'Width gate {width:.2f}m lintel',(x,-6.8,2.35),(width+.6,.35,.3),crawl)
    floor_label(f'{width:.2f}m W',x-1,-8,.29)

# 06: ground + first floor + accessible roof, connected by two external flights.
zone_title('06','TWO STORIES + ROOF',-10,25.2,21,ORANGE)
for z in [3.2,6.4]:
    box(f'Building slab | top {z:.1f}m',(0,17,z-.12),(20,14,.24),building)

def wall_x(name,x0,x1,y,z0,height,openings):
    # Each opening tuple is x_start, x_end, sill, opening_height, relative to z0.
    cursor=x0
    for a,b,sill,h in sorted(openings):
        if a>cursor:
            box(name+' pier',((cursor+a)/2,y,z0+height/2),(a-cursor,.28,height),building)
        if sill>0:
            box(name+' sill',((a+b)/2,y,z0+sill/2),(b-a,.28,sill),building)
        head=sill+h
        if height>head:
            box(name+' header',((a+b)/2,y,z0+(height+head)/2),(b-a,.28,height-head),building)
        cursor=b
    if cursor<x1:
        box(name+' pier',((cursor+x1)/2,y,z0+height/2),(x1-cursor,.28,height),building)

for level,z in enumerate([0,3.2]):
    wall_x(f'Level {level} south',-10,10,10,z,2.96,[(-7,-4,.9,1.4),(-1,1,0,2.35),(4,7,.9,1.4)])
    wall_x(f'Level {level} north',-10,10,24,z,2.96,[(-7,-4,.9,1.4),(0,2,0,2.35),(5,8,.9,1.4)])
    # East wall windows and west door to external landing.
    for yy in [11.5,17,22.5]:
        box('East wall pier',(9.86,yy,z+1.48),(.28,3,2.96),building)
    for ya,yb in [(13,15.5),(18.5,21)]:
        box('East window sill',(9.86,(ya+yb)/2,z+.45),(.28,yb-ya,.9),building)
        box('East window header',(9.86,(ya+yb)/2,z+2.63),(.28,yb-ya,.66),building)
    box('West wall front',(-9.86,12.5,z+1.48),(.28,5,2.96),building)
    box('West wall rear',(-9.86,20.5,z+1.48),(.28,7,2.96),building)
    box('West doorway header',(-9.86,16,z+2.655),(.28,2,.61),building)
    # Interior room, full-height doorway, and two pillars.
    wall_x('Interior partition',-7,7,19,z,2.96,[(-1,1,0,2.35)])
    for xx in [-5,5]:
        box('Interior pillar',(xx,14,z+1.48),(.45,.45,2.96),building)
    text('Level marker',f'L{level} / {z:.1f}m',(-8.5,11.5,z+.018),.6,ORANGE)
stairs('Building flight 01 | rise .20 tread .30',-11.6,10,2.4,16,.2,.3,building)
box('Level 1 external landing',(-11.5,15.9,3.08),(3.4,2.2,.24),building)
stairs('Building flight 02 | rise .20 tread .30',-11.6,17,2.4,16,.2,.3,building,z=3.2)
box('Roof external landing',(-11.5,22.9,6.28),(3.4,2.2,.24),building)
# Roof edge barriers; west landing opening stays clear.
for yy in [10.15,23.85]:
    box('Roof parapet',(0,yy,6.85),(20,.3,.9),building)
box('Roof east parapet',(9.85,17,6.85),(.3,13.4,.9),building)
box('Roof west parapet',(-9.85,15.95,6.85),(.3,11.3,.9),building)
text('Roof label','ROOF / 6.40m',(-5,18,6.42),.8,ORANGE)
# Roof cover adds crouch, vault, and edge tests at height.
for x in [-4,4]:
    box('Roof low cover',(x,14,6.85),(3,.45,.9),building)

# 07: actual horizontal gaps, shallow enough to recover without a reset.
zone_title('07','JUMP GAPS',14,-26,15,YELLOW)
for x,gap in zip([15.5,19.5,23.5,27.5],[.5,1,1.5,2]):
    ramp('Jump launch access',x,-24,2.5,2,.8,jumps)
    box(f'Gap {gap:.1f}m launch',(x,-20.5,.4),(2.5,3,.8),jumps)
    box(f'Gap {gap:.1f}m landing',(x,(-19+gap-12)/2,.4),(2.5,7-gap,.8),jumps)
    # Far edges are fixed at y=-12; front edges are y=-19+gap.
    text('Gap measurement',f'{gap:.1f}m',(x-.8,-20.6,.82),.42,YELLOW)
    box('Takeoff edge',(x,-19.04,.809),(2.5,.08,.01),decor,YELLOW,False)
    box('Landing edge',(x,-18.96+gap,.809),(2.5,.08,.01),decor,YELLOW,False)

# 08: narrow walking surfaces share start and finish decks.
zone_title('08','BALANCE + FALLS',14,6.4,15,YELLOW)
box('Beam start deck',(21.5,-6, .6),(15,2,1.2),balance)
box('Beam end deck',(21.5,4, .6),(15,2,1.2),balance)
ramp('Beam deck access',21.5,-10,3,3,1.2,balance)
for x,width in [(16.5,.2),(21.5,.4),(26.5,.6)]:
    box(f'Balance beam | {width:.1f}m wide',(x,-1,1.05),(width,8,.3),balance)
    text('Beam width',f'{width:.1f}m',(x-.6,-6.3,1.22),.35,YELLOW)

# 09: pool is recessed below grade, with 2m depth and a walkable staircase out.
zone_title('09','EMPTY POOL / 2m',16,24.5,13,BLUE)
box('Pool bottom | top -2m',(22,16,-2.15),(12,12,.3),pool)
for x in [16.15,27.85]:
    box('Pool side wall',(x,16,-1),(.3,12,2),pool)
for y in [10.15,21.85]:
    box('Pool end wall',(22,y,-1),(11.4,.3,2),pool)
for x in [15.8,28.2]:
    box('Pool coping',(x,16,.06),(.4,12.8,.12),pool)
for y in [9.8,22.2]:
    box('Pool coping',(22,y,.06),(12,.4,.12),pool)
stairs('Pool exit | rise .20 tread .30',25.8,18.85,2.4,10,.2,.3,pool,z=-2)
marker('POOL_WATER_SURFACE_OPTIONAL',(22,16,-.15),purpose='Suggested water surface center; no water mesh is included',width_m=11.4,length_m=11.4)
floor_label('WATER SURFACE SUGGESTED: -0.15m',16,23.3,.28,BLUE)

# Spawn pad at the southern central approach, no player or physics code baked in.
box('Spawn pad paint',(0,-24,.008),(3.4,2.4,.012),decor,TEAL,False)
text('Spawn pad text','SPAWN',(-1.2,-24.2,.02),.48,WHITE)
spawn=marker('PLAYER_SPAWN',(0,-24,.05),purpose='Feet position; add capsule half-height in your game',forward_blender=[0,1,0],forward_gltf=[0,0,-1])
marker('PLAYER_EYE_REFERENCE',(0,-24,1.7),purpose='1.7m standing eye-height reference')
text('Yard title','FPS / TESTYARD',(-10,-27.25,.02),.65,WHITE)
floor_label('1 UNIT = 1 METER    /    FLOOR GRID = 2m    /    UV REPEAT = 4m',4,-27.15,.27)

# 10-13: connected 1.3 x 2.5km combined test grounds. Tile around, never across,
# the original testyard, preserving the recessed pool and terrain patch.
for xa,xb,ya,yb in [(-300,-32,-200,2300),(32,1000,-200,2300),(-32,32,-200,-28),(-32,32,28,2300)]:
    box('Extended field ground',((xa+xb)/2,(ya+yb)/2,-.3),(xb-xa,yb-ya,.6),range_ground,FIELD)

surface_col=range_ground
def paint(name,x,y,w,l,mat=WHITE,z=None):
    # Flat, non-shadowing decals with markings above base pavement. No thin
    # overlapping boxes: their coplanar faces produce dark intersection artifacts.
    if z is None: z=.008 if mat==FLOOR else .025
    obj=mesh_obj(name,[(-w/2,-l/2,0),(w/2,-l/2,0),(w/2,l/2,0),(-w/2,l/2,0)],[(0,1,2,3)],surface_col,mat,False)
    obj.location=(x,y,z)
    obj.visible_shadow=False
    return obj

# Access road is paint on the continuous floor; no curb to catch a tank track.
paint('Vehicle access road',350,-65,1100,24,FLOOR)
paint('FPS gate connection',0,-46.5,12,37,FLOOR)
paint('Range approach road',230,52,384,24,FLOOR)
paint('Range access connector',230,-6.5,24,93,FLOOR)
paint('Range vehicle apron',230,82,384,36,FLOOR)
paint('Airfield approach road',510,20,24,170,FLOOR)
paint('Tank approach road',-150,-10,24,110,FLOOR)
for x in range(-175,901,25):
    paint('Access road dashed center',x,-65,10,.22,YELLOW,z=.02)
floor_label('FPS COURSE',-24,-95,3)
floor_label('TANK GROUND',-270,12,5)
floor_label('RANGE / 10 - 2000 m',60,27,5)
floor_label('AIRFIELD',480,-15,7)

# Each distance gets its own 28m-wide lane and two exactly aligned firing marks.
# Distance is horizontal from the y=100 line to the front of the target board.
DISTANCES=[10,25,50,100,200,300,400,500,750,1000,1250,1500,2000]
target_records=[]

def target_disc(name,x,y,z,radius,mat):
    verts=[(x,y,z)]+[(x+radius*math.cos(2*math.pi*i/32),y,z+radius*math.sin(2*math.pi*i/32)) for i in range(32)]
    return mesh_obj(name,verts,[(0,i+1,(i+1)%32+1) for i in range(32)],targets,mat,False)

for i,distance in enumerate(DISTANCES):
    lane_x=60+i*28
    paint('Firing line',lane_x,100,26,.25,YELLOW)
    paint('Lane center reference',lane_x,100+distance/2,.08,distance,TEAL)
    floor_label(f'{distance} m',lane_x-8,92,2.2)
    # Parking rectangles leave at least 16m maneuvering width between stations.
    for dx in [-10,10]:
        paint('Firing station bay line',lane_x+dx,83,.12,14,WHITE)
    for kind,x,width,height,bottom in [('INFANTRY',lane_x-6,.8,2,.1),('LARGE_PLATE',lane_x+6,6,3.2,.35)]:
        y=100+distance
        ident=f'TARGET_{kind}_{distance:04d}M'
        board=box(ident,(x,y+.06,bottom+height/2),(width,.12,height),targets,GRID)
        # Surface markings face -Y toward their firing points. Geometry is kept
        # with its board in the exported target node, not batched into the yard.
        parts=[board]
        radius=.31 if kind=='INFANTRY' else 1.35
        for ring,(factor,mat) in enumerate([(1,WHITE),(.8,DARK),(.6,WHITE),(.4,DARK),(.2,ORANGE)]):
            parts.append(target_disc(ident+f'_ring_{ring}',x,y-.002-ring*.002,bottom+height/2,radius*factor,mat))
        for part in parts:
            part['target_id']=ident
        board['shootable']=True
        board['range_m']=distance
        board['target_kind']=kind
        board['firing_point_gltf']=[x,.05,-100]
        marker(f'FIRE_{kind}_{distance:04d}M',(x,100,.05),range_m=distance,target_id=ident,forward_gltf=[0,0,-1])
        paint('Individual firing mark',x,99.4,1.2,1.2,ORANGE if kind=='INFANTRY' else TEAL)
        text(ident+' label',f'{distance} m',(x,y-.1,bottom+height+.5),.42 if kind=='INFANTRY' else .8,WHITE,(math.pi/2,0,0),align='CENTER')
        target_records.append({'id':ident,'kind':kind,'range_m':distance,'front_center_blender':[x,y,bottom+height/2],
            'front_center_gltf':[x,bottom+height/2,-y],'firing_feet_gltf':[x,.05,-100],'width_m':width,'height_m':height})
    # Individual backstops sit behind each target pair; neighboring lanes are clear.
    ramp(f'Lane {distance}m backstop',lane_x,100+distance+12,23,8,5,range_ground)
    box('Backstop rear',(lane_x,100+distance+21,2.5),(23,2,5),range_ground,EARTH)
    text('Distance ground label',f'{distance} m',(lane_x-10,100+distance+27,.025),3,YELLOW)
marker('RANGE_SPAWN',(60,80,.05),purpose='Feet spawn behind the range firing line',forward_gltf=[0,0,-1])
marker('TANK_RANGE_SPAWN',(66,80,.05),purpose='Vehicle ground reference; add vehicle ride height',forward_gltf=[0,0,-1])
box('Far range berm',(230,2160,6),(390,20,12),range_ground,EARTH)

# Tank ground: a largely empty 240 x 500m pad, with optional obstacles at its far end.
surface_col=tank_ground
paint('Tank maneuver pad',-160,290,240,500,FLOOR)
for x in [-280,-40]:
    paint('Tank pad edge',x,290,.4,500,YELLOW)
for y in [40,540]:
    paint('Tank pad edge',-160,y,240,.4,YELLOW)
for x in [-235,-85]:
    for i in range(32):
        a=2*math.pi*i/32
        ob=paint('35m radius turning circle',x+35*math.cos(a),150+35*math.sin(a),3,.3,WHITE)
        ob.rotation_euler.z=a+math.pi/2
    floor_label('R 35m',x-12,148,3)
for y in range(50,251,25):
    paint('200m acceleration lane mark',-160,y,16,.2,TEAL)
    floor_label(f'{y-50}',-148,y,1.6)

def drive_over_ridge(name,x,y,width,run,top_run,rise):
    profile=[(y,-.08),(y,0),(y+run,rise),(y+run+top_run,rise),(y+run*2+top_run,0),(y+run*2+top_run,-.08)]
    verts=[(xx,yy,zz) for xx in [x-width/2,x+width/2] for yy,zz in profile]
    n=len(profile)
    faces=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    return mesh_obj(name,verts,faces,tank_ground)

for x,angle in [(-240,10),(-160,20),(-80,30)]:
    drive_over_ridge(f'Tank drive-over ridge {angle}deg',x,300,20,24,8,24*math.tan(math.radians(angle)))
    floor_label(f'{angle} deg / 20m W',x-17,282,2.3)
    # Single low transverse steps for track suspension tests, with open bypasses.
    h={10:.2,20:.4,30:.6}[angle]
    box(f'Tank step {h:.1f}m',(x,390,h/2),(20,2,h),tank_ground)
    floor_label(f'{h:.1f}m STEP',x-10,380,2)

# Broad, mild uneven patch with flush boundaries and solid underside.
verts=[]; faces=[]; nx,ny=32,16
for j in range(ny+1):
    for i in range(nx+1):
        u,v=i/nx,j/ny
        h=math.sin(math.pi*u)*math.sin(math.pi*v)*(1.2+.5*math.sin(6*math.pi*u)*math.cos(4*math.pi*v))
        verts.append((-260+200*u,430+70*v,h))
for j in range(ny):
    for i in range(nx):
        a=j*(nx+1)+i
        faces.extend([(a,a+1,a+nx+2),(a,a+nx+2,a+nx+1)])
boundary=list(range(nx+1))+[j*(nx+1)+nx for j in range(1,ny+1)]+[ny*(nx+1)+i for i in range(nx-1,-1,-1)]+[j*(nx+1) for j in range(ny-1,0,-1)]
bottom=[]
for idx in boundary:
    bottom.append(len(verts)); vx,vy,vz=verts[idx]; verts.append((vx,vy,-.1))
for i in range(len(boundary)):
    k=(i+1)%len(boundary); faces.append((boundary[i],bottom[i],bottom[k],boundary[k]))
faces.append(tuple(reversed(bottom)))
mesh_obj('Tank suspension undulations',verts,faces,tank_ground)
floor_label('OPEN MANEUVER AREA / 240 x 500 m',-275,520,4)
marker('TANK_SPAWN',(-160,65,.05),purpose='Ground reference; add vehicle ride height',forward_gltf=[0,0,-1])

# Airfield: 500 x 2200m clear plot, 1800 x 60m runway, 24m taxiways,
# 170 x 300m apron and generous surrounding grass. Surface graphics are noncolliding.
surface_col=airfield
paint('Runway 1800 x 60m',710,1000,60,1800,FLOOR)
paint('Aircraft apron 170 x 300m',565,250,170,300,FLOOR)
paint('Parallel taxiway 24m',572,1100,24,1400,FLOOR)
for y in [400,1000,1800]:
    paint('Runway taxiway connector',632,y,96,24,FLOOR)
    paint('Taxi connector centerline',632,y,96,.3,YELLOW,z=.022)
paint('Taxi centerline',572,1100,.3,1400,YELLOW,z=.022)
for x in [680.6,739.4]:
    paint('Runway edge stripe',x,1000,.45,1800,WHITE,z=.022)
for y in range(180,1850,60):
    paint('Runway center dash',710,y,.65,30,WHITE,z=.022)
for y in [115,1885]:
    for x in [688,695,702,718,725,732]:
        paint('Runway threshold stripe',x,y,3,22,WHITE,z=.022)
text('Runway 36','36',(710,140,.03),12,WHITE,align='CENTER')
text('Runway 18','18',(710,1860,.03),12,WHITE,(0,0,math.pi),align='CENTER')
for x in [510,565,620]:
    for y in [160,250]:
        for dx in [-22,22]:paint('Aircraft parking boundary',x+dx,y,.25,55,YELLOW,z=.022)
        paint('Aircraft parking stop line',x,y+27.5,44,.25,YELLOW,z=.022)
        marker(f'AIRCRAFT_PARK_{x}_{y}',(x,y,.05),purpose='Ground reference; aircraft not included',forward_gltf=[0,0,-1])
for x in [460,960]:
    paint('Airfield clear plot boundary',x,1000,.4,2200,TEAL)
for y in [-100,2100]:
    paint('Airfield clear plot boundary',710,y,500,.4,TEAL)
floor_label('AIRFIELD / 500 x 2200 m',490,2040,11)
floor_label('RUNWAY / 1800 x 60 m',765,650,8)
floor_label('APRON',485,335,10)
marker('AIRCRAFT_RUNWAY_SPAWN',(710,180,.05),purpose='Ground reference; add aircraft landing-gear height',forward_gltf=[0,0,-1])
marker('AIRFIELD_PLOT_CENTER',(710,1000,0),width_m=500,length_m=2200)
marker('WORLD_BOUNDS_MIN',(-300,-200,-.6),purpose='Ground boundary only; implement your own out-of-bounds behavior')
marker('WORLD_BOUNDS_MAX',(1000,2300,0),purpose='Ground boundary only; sky and flight ceiling are your game settings')
(OUT/'shooting_targets.json').write_text(json.dumps(target_records,indent=2)+'\n')

# Presentation cameras; no lights/cameras in runtime GLBs.
def aim(obj,target):
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()

def camera(name,xyz,target,ortho=None):
    data=bpy.data.cameras.new(name)
    obj=bpy.data.objects.new(name,data)
    studio.objects.link(obj)
    obj.location=xyz
    aim(obj,target)
    if ortho:
        data.type='ORTHO'
        data.ortho_scale=ortho
    else:
        data.lens=23
    data.clip_end=10000
    return obj

overview=camera('Camera | overview',(67,-82,85),(0,1,0),88)
topcam=camera('Camera | top plan',(0,0,100),(0,0,0),68)
mastercam=camera('Camera | complete grounds',(350,1050,3500),(350,1050,0),2800)
rangecam=camera('Camera | shooting stations',(390,-175,220),(210,260,0),670)
aircam=camera('Camera | airfield',(1700,-700,1700),(710,1000,0),2400)
tankcam=camera('Camera | tank ground',(-590,-180,650),(-160,280,0),690)
scene.camera=overview
data=bpy.data.lights.new('Sun','SUN')
data.energy=2.5
data.angle=math.radians(20)
sun=bpy.data.objects.new('Sun',data)
studio.objects.link(sun)
sun.rotation_euler=(math.radians(24),math.radians(-28),math.radians(-25))
scene.render.engine='CYCLES'
scene.cycles.samples=24
scene.cycles.use_denoising=True
scene.render.resolution_x=1600
scene.render.resolution_y=1400
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.render.image_settings.file_format='PNG'
scene.render.film_transparent=False

# Apply text to meshes for predictable export and group by zone for low draw calls.
# The editable .blend keeps each obstacle and text separate.
collision_sources=[o for o in scene.objects if o.type=='MESH' and o.get('collidable')]
render_sources=[o for o in scene.objects if o.type in {'MESH','FONT'}]

# Focused assertions: dimensions and absence of accidental floor beneath pool/terrain.
assert len(collision_sources)>100
for obj in collision_sources:
    assert all(abs(s-1)<1e-6 for s in obj.scale), obj.name
    assert len(obj.data.uv_layers)>0, obj.name
    bm=bmesh.new(); bm.from_mesh(obj.data)
    assert all(e.is_manifold for e in bm.edges), 'Non-manifold solid: '+obj.name
    bm.free()
for point,expected in [((22,14,10),-2),((-22,16,10),None),((0,-24,10),0)]:
    depsgraph=bpy.context.evaluated_depsgraph_get()
    # Check colliders only with direct object ray tests, ignoring floor graphics.
    hits=[]
    origin=Vector(point); direction=Vector((0,0,-1))
    for obj in collision_sources:
        inv=obj.matrix_world.inverted()
        ok,loc,norm,idx=obj.ray_cast(inv@origin,inv.to_3x3()@direction)
        if ok:
            hits.append((obj.matrix_world@loc).z)
    z=max(hits)
    if expected is not None:
        assert abs(z-expected)<.001, (point,z,expected)
    else:
        assert .05<z<1.2, z

for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.clip_end=10000
        area.spaces.active.region_3d.view_distance=2400
        area.spaces.active.region_3d.view_location=(350,1050,0)
        area.spaces.active.region_3d.view_rotation=mastercam.rotation_euler.to_quaternion()
        area.spaces.active.shading.type='MATERIAL'
bpy.ops.object.select_all(action='DESELECT')
scene.camera=mastercam
scene['README']='See README.txt next to this file. Units meters. +Z up. Built-in Blender Color Grid packed. Static colliders exported separately.'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'fps_testyard.blend'))

def duplicate_mesh(obj,dest):
    copy=obj.copy()
    copy.data=obj.data.copy()
    dest.objects.link(copy)
    bpy.ops.object.select_all(action='DESELECT')
    copy.select_set(True)
    bpy.context.view_layer.objects.active=copy
    if copy.type=='FONT':
        bpy.ops.object.convert(target='MESH')
        copy=bpy.context.object
    return copy

export_col=group('_TEMP_EXPORT')
def merge(objects,name):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects: ob.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.join()
    ob=bpy.context.object
    ob.name=name
    return ob

render_meshes=[]
for col in list(collections.values()):
    sources=[o for o in render_sources if o.name in col.objects]
    if not sources: continue
    if col==targets:
        # Keep each target as a distinct raycastable node with its metadata.
        for record in target_records:
            parts=[o for o in sources if o.get('target_id')==record['id']]
            clones=[duplicate_mesh(o,export_col) for o in parts]
            merged=merge(clones,record['id'])
            merged['shootable']=True
            merged['target_id']=record['id']
            merged['range_m']=record['range_m']
            merged['target_kind']=record['kind']
            merged['firing_point_gltf']=record['firing_feet_gltf']
            merged['collidable']=False
            render_meshes.append(merged)
        continue
    clones=[duplicate_mesh(o,export_col) for o in sources]
    merged=merge(clones,col.name.replace(' | ','_'))
    merged['collidable']=False
    merged['purpose']='Render geometry. Load fps_testyard_collision.glb for collision.'
    render_meshes.append(merged)
bpy.ops.object.select_all(action='DESELECT')
for ob in render_meshes+list(markers.objects): ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'fps_testyard.glb'),export_format='GLB',use_selection=True,
    export_extras=True,export_cameras=False,export_lights=False,export_yup=True)
for ob in render_meshes: bpy.data.objects.remove(ob,do_unlink=True)

clones=[duplicate_mesh(o,export_col) for o in collision_sources]
collider=merge(clones,'TESTYARD_STATIC_COLLISION')
collider.data.materials.clear()
for uv in list(collider.data.uv_layers): collider.data.uv_layers.remove(uv)
collider['collidable']=True
collider['purpose']='Static triangle collision only. Do not render. Do not use one convex hull.'
bpy.ops.object.select_all(action='DESELECT')
collider.select_set(True)
bpy.context.view_layer.objects.active=collider
bpy.ops.export_scene.gltf(filepath=str(OUT/'fps_testyard_collision.glb'),export_format='GLB',use_selection=True,
    export_extras=True,export_cameras=False,export_lights=False,export_yup=True,export_materials='NONE')
triangle_count=sum(len(p.vertices)-2 for p in collider.data.polygons)
bpy.data.objects.remove(collider,do_unlink=True)
bpy.data.collections.remove(export_col)

manifest={'units':'meters','blender_up':'Z','gltf_up':'Y','foot_spawn_gltf':[0,.05,24],
    'forward_gltf':[0,0,-1],'collision_objects_source':len(collision_sources),
    'collision_triangles':triangle_count,'uv_texture':'Blender generated COLOR_GRID, 1024x1024, packed',
    'uv_repeat_m':4,'floor_grid_m':2,
    'curb_heights_m':[.05,.10,.15,.20,.30,.40],'slope_angles_deg':[10,20,30,45,55],
    'crawl_clearances_m':[.65,.95,1.25,1.65],'gate_widths_m':[.65,.8,1,1.2],
    'jump_gaps_m':[.5,1,1.5,2],'beam_widths_m':[.2,.4,.6],
    'building_floor_tops_m':[0,3.2,6.4],'pool_floor_m':-2,'suggested_water_y_m':-.15,
    'grounds_size_m':[1300,2500],'range_distances_m':DISTANCES,'target_count':len(target_records),
    'range_firing_line_blender_y':100,'target_distance_definition':'Horizontal distance from each aligned firing marker to board front; bullseye paint is up to 10mm in front.',
    'tank_maneuver_pad_m':[240,500],'tank_ridge_angles_deg':[10,20,30],
    'airfield_plot_m':[500,2200],'runway_m':[60,1800],'taxiway_width_m':24,'aircraft_apron_m':[170,300],
    'validation':'All collider source meshes closed/manifold; UV present; unit object scales; pool, terrain and spawn ground ray checks passed.'}
(OUT/'measurements.json').write_text(json.dumps(manifest,indent=2)+'\n')
scene.camera=overview
scene.render.filepath=str(OUT/'testyard_overview.png')
bpy.ops.render.render(write_still=True)
scene.camera=topcam
scene.render.resolution_x=1600
scene.render.resolution_y=1400
scene.render.filepath=str(OUT/'testyard_plan.png')
bpy.ops.render.render(write_still=True)
for cam,filename,rx,ry in [(mastercam,'combined_grounds_plan.png',1400,2000),(rangecam,'shooting_range_preview.png',1600,1100),(tankcam,'tank_ground_preview.png',1400,1400),(aircam,'airfield_preview.png',1500,1500)]:
    scene.camera=cam
    scene.render.resolution_x=rx
    scene.render.resolution_y=ry
    scene.render.filepath=str(OUT/filename)
    bpy.ops.render.render(write_still=True)
print('TESTYARD_COMPLETE',json.dumps(manifest))
