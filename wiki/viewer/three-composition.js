import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {prepareAppearance} from './toon.js?v=11';
import {loadStage, setStageScale} from './stage-shader.js?v=8';
import {createGizmo} from './gizmo.js?v=3';
import {loadEffects, EffectsPlayer, CLASSIC} from './vfx.js?v=19';
import {createFxPost, BATTLE_BLOOM} from './fx-post.js?v=12';
import {createAura} from './aura.js?v=3';

function dispose(root){
  const geometries=new Set(),materials=new Set(),textures=new Set();
  root?.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:o.material?[o.material]:[])){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v)}});
  textures.forEach(t=>t.dispose());materials.forEach(m=>m.dispose());geometries.forEach(g=>g.dispose());
}
export async function createThreeViewer(canvas){
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setClearColor(0,0);renderer.outputColorSpace=THREE.SRGBColorSpace;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,1,.001,1000),controls=new OrbitControls(camera,canvas);
  controls.enableDamping=true;controls.dampingFactor=.12;
  // Move tool: the X / Y / Z gizmo at the selected character's feet (gizmo.js); dragging the character slides it over
  // the ground plane. Snap to ground keeps its feet on the stage floor (a ray down onto the stage, else y = 0).
  const gizmo=createGizmo(renderer,camera,canvas);let snap=false,slide=null;
  scene.add(new THREE.HemisphereLight(0xffffff,0x718492,2));
  const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(3,5,4);scene.add(light);
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),items=[];
  // A game battle stage behind the characters (stage-shader.js); characters stand one unit tall, about 1.6 m.
  let stage=null,stageToken=0;const STAGE_SCALE=1/1.6;
  function dropStage(){if(!stage)return;scene.remove(stage.root);if(stage.sky)scene.remove(stage.sky);stage.root.traverse(o=>{if(o.isMesh)o.geometry.dispose()});for(const t of stage.textures||[])t.dispose();for(const m of stage.materials){for(const u of Object.values(m.uniforms))if(u.value?.isTexture)u.value.dispose();m.dispose()}stage=null}let activeId=null,serial=0,radius=1,framed=false,shading='toon',outlines=true,tool='view',drag=null,click=null,handleGrab=null;
  const raycaster=new THREE.Raycaster(),plane=new THREE.Plane(),pointer=new THREE.Vector2();
  // Depth of the characters alone, read by the game shader's silhouette rim light.
  const depthTarget=new THREE.WebGLRenderTarget(1,1,{depthTexture:new THREE.DepthTexture(1,1)}),depthOnly=new THREE.MeshBasicMaterial({colorWrite:false}),bufferSize=new THREE.Vector2();
  function renderDepth(){
    renderer.getDrawingBufferSize(bufferSize);if(depthTarget.width!==bufferSize.x||depthTarget.height!==bufferSize.y)depthTarget.setSize(bufferSize.x,bufferSize.y);
    items.forEach(i=>{i.appearance.hideOutlines(true);if(i.fx)i.fx.group.visible=false});if(stage){stage.root.visible=false;if(stage.sky)stage.sky.visible=false}scene.overrideMaterial=depthOnly;renderer.setRenderTarget(depthTarget);renderer.clear();renderer.render(scene,camera);
    renderer.setRenderTarget(null);scene.overrideMaterial=null;if(stage){stage.root.visible=true;if(stage.sky)stage.sky.visible=true}items.forEach(i=>{i.appearance.hideOutlines(false);if(i.fx)i.fx.group.visible=effects});return depthTarget.depthTexture}
  // the floor under (x, z): the first stage surface below the character's waist, else the ground at 0
  const down=new THREE.Raycaster(),DOWN=new THREE.Vector3(0,-1,0);
  function groundAt(x,z,y=0){if(!stage)return 0;stage.root.updateMatrixWorld(true);down.set(new THREE.Vector3(x,y+.6,z),DOWN);down.far=60;
    const hit=down.intersectObject(stage.root,true).find(h=>{let o=h.object;while(o){if(!o.visible)return false;o=o.parent}return true});return hit?hit.point.y:y}
  function grounded(item){if(snap)item.transform.y=groundAt(item.transform.x,item.transform.z,item.transform.y)}
  function applyTransform(item){const t=item.transform;item.root.position.set(t.x,t.y,t.z);item.root.rotation.y=THREE.MathUtils.degToRad(t.rotation);item.root.scale.setScalar(t.scale/item.height)}
  // the face the animation plays (tools/build_faces.py: blendshape weights per frame), when no expression is picked
  function applyFace(item){const f=item.faces?.[item.animation];for(const mesh of item.expressionMeshes){const base=mesh.userData.baseFace;if(base)for(let j=0;j<base.length;j++)mesh.morphTargetInfluences[j]=base[j]}
    if(!f)return;const t=item.action?item.action.time:0,fr=Math.min(f.n-1,Math.max(0,t*f.fps)),i=Math.floor(fr),k=fr-i;
    for(const mesh of item.expressionMeshes)for(const[name,w]of Object.entries(f.w)){const idx=mesh.morphTargetDictionary[name];if(idx===undefined)continue;
      mesh.morphTargetInfluences[idx]=w.length===1?w[0]:w[Math.min(i,w.length-1)]+(w[Math.min(i+1,w.length-1)]-w[Math.min(i,w.length-1)])*k}}
  function applyExpression(item){for(const mesh of item.expressionMeshes){mesh.morphTargetInfluences.fill(0);const i=mesh.morphTargetDictionary[item.skin];if(i!==undefined)mesh.morphTargetInfluences[i]=1}}
  // battle effects (vfx.js): loaded with the model when the game's timelines give it any; one switch for all
  let effects=true;
  // The game's skill camera (vfx.js data, tools/build_vfx.py camera()): the timeline's CHRCamera rig, sampled in the
  // caster's space: the lens (Camera001) looks at its target with world up and the rig's roll; a 30-degree physical lens.
  // While a clip has one and the switch is on, it drives the view; the user's camera comes back afterwards.
  let gameCam=false,camSaved=null;const _cm=new THREE.Matrix4(),_cq=new THREE.Quaternion(),_cv=new THREE.Vector3(),_cs=new THREE.Vector3(),_ct=new THREE.Vector3(),_cu=new THREE.Vector3();
  function camTrack(v,i,j,k,out){if(!Array.isArray(v[0]))return out.fromArray(v);const a=v[i],b=v[j];return out.set(a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k)}
  function camQuat(v,i,j,k,out){if(!Array.isArray(v[0]))return out.fromArray(v);out.fromArray(v[i]);return out.slerp(_cq2.fromArray(v[j]),k)}const _cq2=new THREE.Quaternion();
  function skillCamera(item){if(!gameCam||!item?.fx)return null;const [tl,t]=item.fx.timeline(item.animation,item.time||0);const cam=item.fx.def.cameras?.[tl];return cam?{cam,t}:null}
  function driveCamera(){
    const item=api.active,link=skillCamera(item),cam=link?.cam;
    if(!cam){if(camSaved){camera.position.copy(camSaved.position);controls.target.copy(camSaved.target);camera.fov=camSaved.fov;camera.near=camSaved.near;camera.far=camSaved.far;camera.up.set(0,1,0);camera.updateProjectionMatrix();controls.update();camSaved=null}return}
    if(!camSaved)camSaved={position:camera.position.clone(),target:controls.target.clone(),fov:camera.fov,near:camera.near,far:camera.far};
    const f=Math.min(cam.n-1,Math.max(0,link.t*cam.fps)),i=Math.floor(f),j=Math.min(cam.n-1,i+1),k=f-i;
    camTrack(cam.root.p,i,j,k,_cv);camQuat(cam.root.r,i,j,k,_cq);camTrack(cam.root.s||[1,1,1],i,j,k,_cs);_cm.compose(_cv,_cq,_cs);
    item.model.updateWorldMatrix(true,false);const world=item.model.matrixWorld;
    const eye=camTrack(cam.cam.p,i,j,k,new THREE.Vector3()).applyMatrix4(_cm).applyMatrix4(world);
    camTrack(cam.tgt.p,i,j,k,_ct).applyMatrix4(_cm).applyMatrix4(world);
    _cu.set(0,1,0).transformDirection(world);
    camera.position.copy(eye);camera.up.copy(_cu);camera.lookAt(_ct);
    const scale=_cs.setFromMatrixScale(world).y,span=eye.distanceTo(_ct);
    camera.fov=Array.isArray(cam.f)?cam.f[i]+(cam.f[j]-cam.f[i])*k:cam.fov||30;      // cut-scene rigs animate the field of view
camera.near=Math.max(scale*.02,span/200);camera.far=Math.max(scale*400,span*200);camera.updateProjectionMatrix();
    controls.target.copy(_ct)}
  // effects glow as in battle (fx-post.js): drawn after the scene into a high-range layer and bloomed, with the stage's bloom or the usual battle values
  const fxPost=createFxPost(renderer);
  // the Dominion state (vfx.js dominion): the magician's outer-glow aura over the scene, then the state's vignette over everything (aura.js)
  const aura=createAura(renderer);
  function drawAura(){if(CLASSIC||!effects)return 0;const on=items.filter(i=>i.fx?.enabled&&i.fx.dominionWeight>0&&i.fx.def.dominion?.color);if(!on.length)return 0;
    aura.render(scene,camera,on.map(i=>({root:i.root,color:i.fx.def.dominion.color,weight:i.fx.dominionWeight})),{before:()=>items.forEach(i=>i.appearance.hideOutlines(true)),after:()=>items.forEach(i=>i.appearance.hideOutlines(false))});
    return Math.max(...on.map(i=>i.fx.dominionWeight))}
  function drawEffects(){if(CLASSIC||!effects||!items.some(i=>i.fx?.live))return;const post=stage?.info?.post||{},bloom=post.FinalBloomVolumeComponent||post.Bloom||BATTLE_BLOOM;
    fxPost.render(scene,camera,bloom,{beforeDepth:()=>items.forEach(i=>i.appearance.hideOutlines(true)),afterDepth:()=>items.forEach(i=>i.appearance.hideOutlines(false))})}
  function release(item){item.fx?.dispose();item.fx=null;item.mixer.stopAllAction();item.mixer.uncacheRoot(item.model);scene.remove(item.root);item.appearance.dispose();dispose(item.model)}
  const api={items,onTransform:null,onSelect:null,
    get active(){return items.find(i=>i.id===activeId)||null},
    async load(asset,loadToken,currentToken,append=false){
      // File sizes and the appearance version change when the files are rebuilt, so they keep caches honest.
      const gltf=await loader.loadAsync(asset.model.split('/').map(encodeURIComponent).join('/')+'?v='+(asset.bytes||1));
      if(loadToken!==currentToken()){dispose(gltf.scene);return null}
      let metadata={};try{const r=await fetch('assets/appearance/'+encodeURIComponent(asset.id)+'.json?v=2');if(r.ok)metadata=await r.json()}catch{}
      gltf.scene.updateMatrixWorld(true);
      let appearance;try{appearance=await prepareAppearance(gltf.scene,metadata)}catch(error){dispose(gltf.scene);throw error}
      if(loadToken!==currentToken()){appearance.dispose();dispose(gltf.scene);return null}
      const bounds=new THREE.Box3().setFromObject(gltf.scene),center=bounds.getCenter(new THREE.Vector3()),height=Math.max(bounds.max.y-bounds.min.y,.001);
      gltf.scene.position.sub(new THREE.Vector3(center.x,bounds.min.y,center.z));
      const root=new THREE.Group();root.add(gltf.scene);
      let head=null;const bones=[];gltf.scene.traverse(o=>{if(o.isBone){bones.push(o);if(!head&&/head/i.test(o.name))head=o}});
      const old=api.active,offset=append?Math.ceil(items.length/2)*.65*(items.length%2?1:-1):0;
      const item={id:'model-'+(++serial),asset,root,model:gltf.scene,height,appearance,mixer:new THREE.AnimationMixer(gltf.scene),action:null,
        animations:gltf.animations,expressions:[],expressionMeshes:[],parts:[],partObjects:[],animation:'',skin:'',loop:true,duration:0,time:0,bones,head,headRest:head?head.getWorldQuaternion(new THREE.Quaternion()):null,
        transform:append||!old?{x:offset,y:0,z:0,scale:1,rotation:0}:{...old.transform}};
      const names=new Set(),parts=new Map();
      gltf.scene.traverse(o=>{if(o.morphTargetDictionary){o.userData.baseFace=[...o.morphTargetInfluences];item.expressionMeshes.push(o);Object.keys(o.morphTargetDictionary).forEach(n=>names.add(n))}if(o.isMesh&&!o.userData.isOutline){const p=o.parent?.name.includes('_Skinned')?o.parent:o;parts.set(p.uuid,p)}});
      item.expressions=[...names].sort();item.partObjects=[...parts.values()];item.parts=item.partObjects.map((o,i)=>({id:String(i),name:o.name.replace(/_Skinned/g,''),visible:o.visible}));
      if(!append&&old){const index=items.indexOf(old);release(old);items.splice(index,1,item)}else items.push(item);
      activeId=item.id;scene.add(root);applyTransform(item);appearance.setMode(shading);appearance.setOutlines(outlines);
      const initial=item.animations.find(a=>/action_idle/i.test(a.name))||item.animations.find(a=>/idle|wait|stand/i.test(a.name))||item.animations[0];api.setAnimation(initial?.name||'',true);if(!framed)api.fit();
      fetch('assets/faces/'+encodeURIComponent(asset.id)+'.json?v=1').then(r=>r.ok?r.json():null).then(f=>{if(f&&items.includes(item)){item.faces=f;api.onEffects?.(item)}}).catch(()=>{});
      loadEffects(asset.id).then(def=>{if(!def||!items.includes(item))return;item.fx=new EffectsPlayer(def,item.model,scene);item.fx.setEnabled(effects);api.onEffects?.(item)});
      return item;
    },
    async setStage(name){const my=++stageToken;dropStage();if(!name){camera.near=.001;camera.far=1000;camera.updateProjectionMatrix();return null}
      const next=await loadStage(loader,'assets/stages',name);if(my!==stageToken){const keep=stage;stage=next;dropStage();stage=keep;return null}
      setStageScale(next,STAGE_SCALE);stage=next;scene.add(next.root);if(next.sky)scene.add(next.sky);for(const item of items){grounded(item);applyTransform(item)}api.onTransform?.();camera.near=.02;camera.far=800;camera.updateProjectionMatrix();return next.info},
    get stage(){return stage?.info||null},
    // A library card of the selected character: head to mid-thigh, turned to the camera with a slight three-quarter
    // angle, drawn through the same toon / outline / rim path on a transparent background; the view is restored after.
    async portrait(width=480,height=600){const item=api.active;if(!item)return null;
      item.root.updateMatrixWorld(true);const box=new THREE.Box3();item.root.traverseVisible(o=>{if(o.isMesh&&!o.userData.isOutline)box.union(new THREE.Box3().setFromObject(o,true))});if(box.isEmpty())return null;
      const headAt=item.head?item.head.getWorldPosition(new THREE.Vector3()):box.getCenter(new THREE.Vector3()),top=box.max.y+.02,span=(box.max.y-box.min.y)*.5;
      const centre=new THREE.Vector3(headAt.x,top-span/2,headAt.z),fov=24,dist=span*1.04/2/Math.tan(THREE.MathUtils.degToRad(fov/2));
      // Three-quarter to one side; the other side when a prop (a staff, a weapon) would cover the face from there.
      const meshes=[];item.root.traverseVisible(o=>{if(o.isMesh&&!o.userData.isOutline)meshes.push(o)});
      const faceHidden=t=>{if(!item.head)return false;const from=centre.clone().add(new THREE.Vector3(Math.sin(t),.06,Math.cos(t)).normalize().multiplyScalar(dist)),to=headAt.clone().sub(from),len=to.length();
        const hit=new THREE.Raycaster(from,to.normalize(),0,len).intersectObjects(meshes,false)[0];return !!hit&&hit.distance<len-.12};
      let turn=api.facing(item)+.22;if(faceHidden(turn)&&!faceHidden(turn-.44))turn-=.44;
      const saved={fov:camera.fov,near:camera.near,far:camera.far,position:camera.position.clone(),target:controls.target.clone(),ratio:renderer.getPixelRatio()};
      renderer.setPixelRatio(1);renderer.setSize(width,height,false);camera.aspect=width/height;camera.fov=fov;camera.near=dist/100;camera.far=dist*100;
      camera.position.copy(centre).add(new THREE.Vector3(Math.sin(turn),.06,Math.cos(turn)).normalize().multiplyScalar(dist));controls.target.copy(centre);camera.lookAt(centre);camera.updateProjectionMatrix();camera.updateMatrixWorld();
      const hidden=stage?stage.root.visible:false;if(stage){stage.root.visible=false;if(stage.sky)stage.sky.visible=false}items.forEach(i=>{if(i.fx)i.fx.group.visible=false})
      const depth=shading==='toon'?renderDepth():null;items.forEach(i=>i.appearance.update(camera,width,height,{depth,pixelHeight:height}));renderer.setClearColor(0,0);renderer.render(scene,camera);
      const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));
      if(stage){stage.root.visible=hidden;if(stage.sky)stage.sky.visible=hidden}items.forEach(i=>{if(i.fx)i.fx.group.visible=effects})
      camera.fov=saved.fov;camera.near=saved.near;camera.far=saved.far;camera.position.copy(saved.position);controls.target.copy(saved.target);renderer.setPixelRatio(saved.ratio);api.resize();controls.update();
      return blob},
    select(id){if(items.some(i=>i.id===id))activeId=id},
    remove(){const item=api.active;if(!item)return;const index=items.indexOf(item);release(item);items.splice(index,1);activeId=items[Math.min(index,items.length-1)]?.id||null},
    transform(values){const item=api.active;if(item){Object.assign(item.transform,values);grounded(item);applyTransform(item)}},
    get snap(){return snap},
    setSnap(value){snap=!!value;gizmo.lock(snap?['y']:[]);for(const item of items){grounded(item);applyTransform(item)}api.onTransform?.()},
    // the scene as saved: without the gizmo
    renderClean(){renderer.render(scene,camera);const dw=drawAura();drawEffects();aura.drawVignette(dw)},
    order(direction){if(api.active)api.transform({z:api.active.transform.z+direction*.2})},
    setTool(value){tool=value;controls.enabled=value==='view'||value==='move';drag=null;click=null;slide=null;gizmo.end()},
    setMoving(value){api.setTool(value?'move':'view')},
    setAnimation(name,loop=true){const item=api.active;if(!item)return 0;item.mixer.stopAllAction();item.action=null;item.animation=name;item.time=0;item.duration=0;item.loop=loop;const clip=item.animations.find(c=>c.name===name);if(clip){item.action=item.mixer.clipAction(clip);item.action.reset();api.setLoop(loop);item.action.play();item.mixer.update(0);item.duration=clip.duration}return item.duration},
    setExpression(name){const item=api.active;if(!item)return;item.skin=name;applyExpression(item);if(!name)item.mixer.update(0)},
    setLoop(loop){const item=api.active;if(!item)return;item.loop=loop;if(item.action){item.action.setLoop(loop?THREE.LoopRepeat:THREE.LoopOnce,loop?Infinity:1);item.action.clampWhenFinished=true}},
    setShading(value){shading=value;items.forEach(i=>i.appearance.setMode(value))},
    setOutlines(value){outlines=value;items.forEach(i=>i.appearance.setOutlines(value))},
    get effects(){return effects},
    get gameCamera(){return gameCam},
    setGameCamera(value){gameCam=!!value;if(!gameCam)driveCamera()},
    hasGameCamera(item=api.active){return !!item?.fx?.def?.cameras&&Object.keys(item.fx.def.cameras).length>0},
    clipHasGameCamera(item=api.active){return !!item?.fx&&!!item.fx.def.cameras?.[item.fx.timeline(item.animation)[0]]},
    setEffects(value){effects=!!value;items.forEach(i=>i.fx?.setEnabled(effects))},
    setPart(id,value){const item=api.active,p=item?.partObjects[Number(id)];if(p){p.visible=value;item.parts[Number(id)].visible=value}},
    update(dt){for(const item of items){item.mixer.update(dt);if(item.skin)applyExpression(item);else applyFace(item);item.time=item.action?.time||0}controls.update();driveCamera();camera.updateMatrixWorld();for(const item of items){if(item.fx)item.fx.ended=!item.loop&&item.duration>0&&item.time>=item.duration-1e-3;item.fx?.update(item.animation,item.action?item.action.time:0,dt||0,camera)}if(stage){stage.shared.uTime.value+=dt||.016;if(stage.sky)stage.sky.position.copy(camera.position)}const depth=shading==='toon'&&items.length?renderDepth():null;items.forEach(i=>i.appearance.update(camera,canvas.clientWidth,canvas.clientHeight,{depth,pixelHeight:bufferSize.y||canvas.clientHeight}));renderer.render(scene,camera);const dw=drawAura();drawEffects();aura.drawVignette(dw);const sel=tool==='move'&&api.active;gizmo.show(sel?api.active.root.position:null);gizmo.update();gizmo.render();return api.active?.time||0},
    seek(time){const item=api.active;if(item?.action){item.action.paused=false;item.action.enabled=true;item.action.time=Math.min(time,item.duration);item.mixer.update(0);item.time=item.action.time}},
    // Direction the selected character faces in its current pose, as a turn around
    // the vertical axis (0 = the rest pose's front). Idle clips often stand side-on.
    facing(item=api.active){if(!item?.head||!item.headRest)return 0;item.root.updateMatrixWorld(true);const now=item.head.getWorldQuaternion(new THREE.Quaternion()),v=new THREE.Vector3(0,0,1).applyQuaternion(now.multiply(item.headRest.clone().invert()));return Math.hypot(v.x,v.z)<.2?0:Math.atan2(v.x,v.z)},
    fit(padding=1.25,front=!framed){if(!items.length)return;api.resize();const bounds=new THREE.Box3();for(const item of items){item.root.updateMatrixWorld(true);item.root.traverseVisible(o=>{if(o.isMesh&&!o.userData.isOutline)bounds.union(new THREE.Box3().setFromObject(o,true))})}if(bounds.isEmpty())return;const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());radius=Math.max(size.x,size.y,size.z,.01);const distance=Math.max(size.y,size.x/Math.max(camera.aspect,.1))/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)))*padding;const reach=Math.max(distance,radius),offset=front||!framed?new THREE.Vector3(0,size.y*.03,reach).applyAxisAngle(new THREE.Vector3(0,1,0),front?api.facing():0):camera.position.clone().sub(controls.target).normalize().multiplyScalar(reach);camera.position.copy(center).add(offset);controls.target.copy(center);camera.near=radius/1000;camera.far=radius*1000;camera.updateProjectionMatrix();controls.minDistance=radius*.1;controls.maxDistance=radius*20;controls.update();framed=true},
    resize(){const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()},
    index(){return items.indexOf(api.active)},
    moveTo(){},
    zoomBy(factor){const offset=camera.position.clone().sub(controls.target);offset.multiplyScalar(Math.max(controls.minDistance/offset.length(),Math.min(controls.maxDistance/offset.length(),factor)));camera.position.copy(controls.target).add(offset);controls.update()},
    // Screen-space box of a character, in CSS pixels relative to the canvas.
    // `anchor` is the point the character scales and turns around (its feet).
    screenBounds(item=api.active){
      if(!item)return null;item.root.updateMatrixWorld(true);camera.updateMatrixWorld();
      const w=canvas.clientWidth,h=canvas.clientHeight,v=new THREE.Vector3();let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      const add=()=>{v.project(camera);if(v.z>1)return false;const sx=(v.x+1)/2*w,sy=(1-v.y)/2*h;minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);return true};
      if(item.bones.length>3){
        // Follow the skeleton so the frame tracks the animated pose cheaply.
        const used=new Set();item.model.traverseVisible(o=>{if(o.isSkinnedMesh&&!o.userData.isOutline)for(const b of o.skeleton.bones)used.add(b)});for(const bone of used.size>3?used:item.bones){v.setFromMatrixPosition(bone.matrixWorld);if(!add())return null}
        const pad=(maxY-minY)*.035;minX-=pad;maxX+=pad;minY-=pad*1.5;maxY+=pad*.5;
      }else{
        const box=new THREE.Box3().setFromObject(item.root);if(box.isEmpty())return null;
        for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){v.set(x,y,z);if(!add())return null}
      }
      v.copy(item.root.position).project(camera);return{x:minX,y:minY,width:maxX-minX,height:maxY-minY,anchor:{x:(v.x+1)/2*w,y:(1-v.y)/2*h}}},
    // Turn the selected character so it faces the camera in its current pose.
    faceCamera(){const item=api.active;if(!item)return;const yaw=Math.atan2(camera.position.x-controls.target.x,camera.position.z-controls.target.z);api.transform({rotation:Math.round(THREE.MathUtils.radToDeg(yaw-api.facing(item))+item.transform.rotation)})},
    // Direct manipulation used by the selection handles.
    moveStart(e){const item=api.active;if(!item)return;plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),item.root.position);const p=point(e);handleGrab=p?{point:p,position:item.root.position.clone()}:null;controls.enabled=false},
    moveDrag(e){if(!handleGrab||!api.active)return;const p=point(e);if(p){const pos=handleGrab.position.clone().add(p.sub(handleGrab.point));api.transform({x:pos.x,y:pos.y,z:pos.z});api.onTransform?.()}},
    moveEnd(){handleGrab=null;controls.enabled=tool==='view'},
    key(key){const offset=camera.position.clone().sub(controls.target),spherical=new THREE.Spherical().setFromVector3(offset);if(key==='ArrowLeft')spherical.theta-=.12;if(key==='ArrowRight')spherical.theta+=.12;if(key==='ArrowUp')spherical.phi-=.12;if(key==='ArrowDown')spherical.phi+=.12;if(key==='+'||key==='=')spherical.radius/=1.15;if(key==='-')spherical.radius*=1.15;spherical.makeSafe();camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));controls.update()}
  };
  function ray(e){const rect=canvas.getBoundingClientRect();pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera)}
  function point(e){ray(e);return raycaster.ray.intersectPlane(plane,new THREE.Vector3())}
  function hit(e){scene.updateMatrixWorld(true);camera.updateMatrixWorld();ray(e);for(const h of raycaster.intersectObjects(items.map(i=>i.root),true)){if(h.object.userData.isOutline)continue;let o=h.object,visible=true;while(o){if(!o.visible)visible=false;o=o.parent}if(!visible)continue;const item=items.find(i=>{let p=h.object;while(p){if(p===i.root)return true;p=p.parent}return false});if(item)return item}return null}
  // Move tool (capture: before the orbit controls): a gizmo handle or a character takes the drag, empty space orbits
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0||tool!=='move')return;
    const handle=api.active&&gizmo.pick(e);
    if(handle){if(gizmo.start(handle,e)){e.stopImmediatePropagation();canvas.setPointerCapture(e.pointerId);drag={gizmo:true,id:api.active.id,from:api.active.transform}}return}
    const target=hit(e);if(!target)return;
    e.stopImmediatePropagation();api.select(target.id);api.onSelect?.(target);
    // slide in the level plane through the point grabbed (seen almost level, in the upright plane facing the camera)
    const item=api.active,grab=raycaster.intersectObject(item.root,true).find(h=>!h.object.userData.isOutline)?.point||item.root.position.clone();
    const look=camera.getWorldDirection(new THREE.Vector3());
    plane.setFromNormalAndCoplanarPoint(Math.abs(look.y)>.2?new THREE.Vector3(0,1,0):new THREE.Vector3(look.x,0,look.z).normalize(),grab);const p=point(e);
    if(p){slide={point:p,position:item.root.position.clone(),id:item.id};canvas.setPointerCapture(e.pointerId)}},{capture:true});
  // Ctrl (or Cmd) while moving snaps to a 5 % grid
  const grid=(v,e)=>e.ctrlKey||e.metaKey?Math.round(v*20)/20:v;
  canvas.addEventListener('pointermove',e=>{if(tool!=='move')return;
    if(drag?.gizmo&&api.active?.id===drag.id){const pos=gizmo.move(e);if(pos){api.transform({x:grid(pos.x,e),y:grid(pos.y,e),z:grid(pos.z,e)});api.onTransform?.()}return}
    if(slide&&api.active?.id===slide.id){const p=point(e);if(p){const pos=slide.position.clone().add(p.sub(slide.point));api.transform({x:grid(pos.x,e),z:grid(pos.z,e)});api.onTransform?.()}return}
    if(!e.buttons)gizmo.hover(e)});
  canvas.addEventListener('pointerup',()=>{if(tool!=='move')return;if(drag?.gizmo){gizmo.end();drag=null}slide=null});
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;const target=hit(e);click={x:e.clientX,y:e.clientY,id:target?.id};if(tool==='view'||tool==='move'||!api.active)return;if(target){api.select(target.id);api.onSelect?.(target)}const item=api.active;plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),item.root.position);const p=point(e);if(p){drag={point:p,position:item.root.position.clone(),id:item.id,x:e.clientX,y:e.clientY,initial:{...item.transform}};canvas.setPointerCapture(e.pointerId)}});
  canvas.addEventListener('pointermove',e=>{if(!drag||drag.gizmo||api.active?.id!==drag.id)return;
    if(tool==='move'){const p=point(e);if(p){const pos=drag.position.clone().add(p.sub(drag.point));api.transform({x:pos.x,y:pos.y,z:pos.z})}}
    if(tool==='rotate')api.transform({rotation:drag.initial.rotation+(e.clientX-drag.x)*.6});
    if(tool==='scale')api.transform({scale:Math.max(.1,Math.min(4,drag.initial.scale*Math.exp(((e.clientX-drag.x)-(e.clientY-drag.y))*.006)))});api.onTransform?.();
  });
  canvas.addEventListener('pointerup',e=>{if(click&&Math.hypot(e.clientX-click.x,e.clientY-click.y)<5){if(click.id){api.select(click.id);api.onSelect?.(api.active)}else if(tool==='view')api.onSelect?.(null)}drag=null;click=null});
  for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{drag=null;click=null;slide=null;gizmo.end()});
  if(/[?&]debug(=|&|$)/.test(location.search)){window.__three=api;api._camera=camera;api._renderer=renderer;api._scene=scene;api._light=light;api._renderDepth=renderDepth;api._controls=controls}api.resize();return api;
}
