"""Run only via Blender in background mode. The sole input is a scene made here."""
import sys
from pathlib import Path
import tempfile
import re
import uuid
import bpy
from mathutils import Vector

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
sys.dont_write_bytecode=True
import shift_contract as rules

def scene_setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.name='Two tokens'
    s['lab']=uuid.uuid4().hex
    s.render.engine='CYCLES'
    s.cycles.device='CPU'
    s.cycles.samples=5
    s.cycles.use_denoising=False
    s.render.resolution_x=480
    s.render.resolution_y=320
    s.render.resolution_percentage=100
    s.render.image_settings.file_format='PNG'
    s.render.use_file_extension=True
    s.render.filepath='//'
    s.world=bpy.data.worlds.new('Soft light')
    s.world.color=(0.17,0.18,0.22)
    for x,color in [(-1.5,(0.72,0.028,0.018,1.0)),(1.5,(0.1,0.245,0.32,1.0))]:
        bpy.ops.mesh.primitive_cube_add(size=1.5,location=(x,0,0))
        token=bpy.context.object
        token.name='Token'
        token['title']='样块'
        mat=bpy.data.materials.new('Ceramic')
        mat.diffuse_color=color
        if mat.node_tree:
            bsdf=next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None)
            if bsdf:
                bsdf.inputs['Base Color'].default_value=color
        token.data.materials.append(mat)
        if x<0:
            focus=token
    bpy.ops.object.light_add(type='SUN',location=(2,-4,7))
    sun=bpy.context.object
    sun.data.energy=3.8
    sun.rotation_euler=(0.41,-0.4,-0.32)
    bpy.ops.object.camera_add(location=(1,-8,4))
    s.camera=bpy.context.object
    s.camera.rotation_euler=(Vector((0.2,0,0))-s.camera.location).to_track_quat('-Z','Y').to_euler()
    s.camera.data.type='ORTHO'
    s.camera.data.ortho_scale=6.5
    for obj in s.objects:
        obj['uid']=uuid.uuid4().hex
        obj.select_set(obj==focus)
    bpy.context.view_layer.objects.active=focus
    bpy.context.view_layer.update()
    return focus['uid']

def inspect():
    s=bpy.context.scene
    bpy.context.view_layer.update()
    rules.require(len(bpy.data.scenes)==1 and len(s.objects)==4 and s.name=='Two tokens','other scene')
    rules.require(not any([bpy.data.libraries,bpy.data.texts,bpy.data.actions,bpy.data.sounds,bpy.data.movieclips]),'external assets or scripts')
    rules.require(bpy.context.mode=='OBJECT' and bpy.context.active_object,'not an active object')
    matrix=lambda m:[list(row) for row in m]
    def material(mat):
        nodes=[]
        if mat.node_tree:
            rules.require(not mat.node_tree.animation_data,'animated shading')
            for n in mat.node_tree.nodes:
                rules.require(n.type in ('BSDF_PRINCIPLED','OUTPUT_MATERIAL'),'unsupported shader')
                inputs=[]
                for i in n.inputs:
                    v=getattr(i,'default_value',None)
                    inputs.append([i.identifier,list(v) if hasattr(v,'__len__') else v])
                nodes.append([n.type,inputs])
        return [mat.name,list(mat.diffuse_color),mat.metallic,mat.roughness,nodes]
    objects=[]
    for o in sorted(s.objects,key=lambda a:a.name):
        rules.require(not (o.constraints or o.modifiers or o.animation_data or o.parent or o.library or o.data.animation_data),'unsupported dependency')
        item={'name':o.name,'data':o.data.name,'title':o.get('title',''),'kind':o.type,'id':o['uid'],
              'world':matrix(o.matrix_world),'local':matrix(o.matrix_local),'hidden':o.hide_render}
        if o.type=='MESH':
            item['mesh']=rules.digest([[list(v.co) for v in o.data.vertices],[[list(f.vertices),f.material_index] for f in o.data.polygons]])
            item['materials']=[material(m) for m in o.data.materials]
        elif o.type=='CAMERA':
            item['lens']=[o.data.type,o.data.lens,o.data.ortho_scale,o.data.clip_start,o.data.clip_end,o.data.shift_x,o.data.shift_y]
        elif o.type=='LIGHT':
            item['light']=[o.data.type,o.data.energy,list(o.data.color)]
        else:
            raise ValueError('unknown object')
        objects.append(item)
    return {'scene':s['lab'],'name':s.name,'camera':s.camera['uid'],'objects':objects,'mode':bpy.context.mode,
            'selected':sorted(o['uid'] for o in bpy.context.selected_objects),'active':bpy.context.active_object['uid']}

def render(path):
    s=bpy.context.scene
    old=s.render.filepath
    rules.require(not path.exists(),'unexpected image')
    try:
        s.render.filepath=str(path)
        rules.require('FINISHED' in bpy.ops.render.render(write_still=True,scene=s.name),'image render failed')
    finally:
        s.render.filepath=old
    rules.require(rules.plain(path),'image missing')

def save(path):
    rules.require(not path.exists(),'existing file')
    result=bpy.ops.wm.save_as_mainfile(filepath=str(path),copy=True,check_existing=True,relative_remap=False)
    rules.require('FINISHED' in result and rules.plain(path),'save copy failed')

def read(path):
    rules.require(rules.plain(path),'missing lab file')
    result=bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False,use_scripts=False)
    rules.require('FINISHED' in result and Path(bpy.data.filepath).samefile(path),'wrong copy')
    return inspect()

def rehearse(root):
    uid=scene_setup()
    save(root/'original.blend')
    before=read(root/'original.blend')
    rules.target(before,uid)
    render(root/'before.png')
    obj=bpy.context.active_object
    rules.require(obj['uid']==uid and bpy.context.mode=='OBJECT','selection changed')
    obj.location.x+=0.5
    bpy.context.view_layer.update()
    rules.verify(before,inspect(),uid)
    save(root/'preview.blend')
    after=read(root/'preview.blend')
    rules.verify(before,after,uid)
    render(root/'after.png')
    plan=rules.make_plan(root,before,after,uid)
    rules.save_record(root/'review.json',plan)
    print('TC_LAB',root.name,'preview',rules.digest(plan),flush=True)

def opened(root,consent,name):
    plan=rules.check(root,consent)
    if name=='result.blend':
        rules.require(rules.file_hash(root/name)==plan['files']['preview.blend'],'result changed')
    return read(root/name)

def main(args):
    rules.require(bpy.app.background and '--disable-autoexec' in sys.argv,'background lab with auto-execution disabled only')
    rules.require(not bpy.context.preferences.filepaths.use_scripts_auto_execute,'disable script execution')
    qa=HERE.parents[1]/'qa'
    qa.mkdir(exist_ok=True)
    rules.require(qa.resolve()==qa,'use a local directory')
    if args==['prepare']:
        rehearse(Path(tempfile.mkdtemp(prefix='shift-',dir=qa)))
        return
    rules.require(len(args)==3 and args[0] in ('apply','verify','revoke'),'unsupported experiment')
    action,name,consent=args
    rules.require(re.fullmatch('shift-[0-9a-z_]{8}',name) and re.fullmatch('[0-9a-f]{64}',consent),'invalid review')
    root=qa/name
    rules.require(root.resolve()==root,'unexpected directory')
    rules.check(root,consent)
    if action=='revoke':
        rules.save_record(root/'revoked',{'id':consent})
        print('TC_LAB',name,'revoked')
        return
    before=opened(root,consent,'original.blend')
    if action=='apply':
        after=opened(root,consent,'preview.blend')
        rules.promote(root,consent,before,after)
        print('TC_LAB',name,'readback needed')
        return
    final=opened(root,consent,'result.blend')
    result=rules.receipt(root,consent,before,final)
    result['blender']=bpy.app.version_string
    if not (root/'verified.json').exists():
        rules.save_record(root/'verified.json',result)
    else:
        rules.require(result==rules.read_record(root,'verified.json'),'result no longer matches receipt')
    print('TC_LAB',name,'verified',result['sha256'])

if __name__=='__main__':
    main(sys.argv[sys.argv.index('--')+1:])
