const S=window.spine,pathURL=p=>p.split('/').map(encodeURIComponent).join('/');
export function createSpineViewer(canvas){
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL is unavailable. Try enabling hardware acceleration.');
  const renderer=new S.SceneRenderer(canvas,gl),items=[];let activeId=null,serial=0,units=1,framed=false,tool='view',drag=null,moveGrab=null;
  const pointers=new Map();let pinch=null;
  function transform(item){const t=item.transform,n=1000/item.height;item.skeleton.scaleX=item.skeleton.scaleY=n*t.scale;item.skeleton.x=t.x*1000-item.baseX*n*t.scale;item.skeleton.y=t.y*1000-item.baseY*n*t.scale}
  function clearRotation(item){if(item.rotationApplied){item.skeleton.bones[0].rotation-=item.rotationApplied;item.rotationApplied=0}}
  function pose(item,dt){clearRotation(item);if(dt&&item.entry){item.skeleton.update(dt);item.state.update(dt)}item.state.apply(item.skeleton);transform(item);item.skeleton.bones[0].rotation+=item.transform.rotation;item.rotationApplied=item.transform.rotation;item.skeleton.updateWorldTransform(dt?S.Physics.update:S.Physics.pose);item.time=item.entry?(item.loop?item.entry.trackTime%(item.duration||1):Math.min(item.entry.trackTime,item.duration)):0}
  const scale=()=>units*renderer.camera.zoom;
  function toWorld(clientX,clientY){const rect=canvas.getBoundingClientRect(),camera=renderer.camera,k=scale();return{x:camera.position.x+(clientX-rect.left-rect.width/2)*k,y:camera.position.y-(clientY-rect.top-rect.height/2)*k}}
  function toScreen(x,y){const camera=renderer.camera,k=scale();return{x:(x-camera.position.x)/k+canvas.clientWidth/2,y:canvas.clientHeight/2-(y-camera.position.y)/k}}
  function zoomAt(clientX,clientY,factor){const camera=renderer.camera,before=toWorld(clientX,clientY);camera.zoom=Math.max(.1,Math.min(10,camera.zoom*factor));const after=toWorld(clientX,clientY);camera.position.x+=before.x-after.x;camera.position.y+=before.y-after.y}
  function hit(e){
    const {x,y}=toWorld(e.clientX,e.clientY);
    const side=(ax,ay,bx,by,cx,cy)=>(ax-cx)*(by-cy)-(bx-cx)*(ay-cy);
    for(let n=items.length-1;n>=0;n--){const item=items[n];for(const slot of item.skeleton.drawOrder){if(!slot.bone.active||slot.color.a<.01)continue;const a=slot.getAttachment();let vertices,triangles;
      if(a instanceof S.RegionAttachment){vertices=new Float32Array(8);a.computeWorldVertices(slot,vertices,0,2);triangles=[0,1,2,2,3,0]}
      else if(a instanceof S.MeshAttachment){vertices=new Float32Array(a.worldVerticesLength);a.computeWorldVertices(slot,0,a.worldVerticesLength,vertices,0,2);triangles=a.triangles}else continue;
      for(let j=0;j<triangles.length;j+=3){const p=triangles[j]*2,q=triangles[j+1]*2,r=triangles[j+2]*2;
        const d1=side(x,y,vertices[p],vertices[p+1],vertices[q],vertices[q+1]),d2=side(x,y,vertices[q],vertices[q+1],vertices[r],vertices[r+1]),d3=side(x,y,vertices[r],vertices[r+1],vertices[p],vertices[p+1]);
        if(Math.abs(side(vertices[p],vertices[p+1],vertices[q],vertices[q+1],vertices[r],vertices[r+1]))>1e-6&&!((d1<0||d2<0||d3<0)&&(d1>0||d2>0||d3>0)))return item;
      }
    }}return null;
  }
  const api={items,onTransform:null,onSelect:null,
    get active(){return items.find(i=>i.id===activeId)||null},
    async load(asset,loadToken,currentToken,append=false){
      const [atlasText,binary]=await Promise.all([fetch(pathURL(asset.atlas)).then(r=>{if(!r.ok)throw Error('Atlas file could not be loaded');return r.text()}),fetch(pathURL(asset.skeleton)).then(r=>{if(!r.ok)throw Error('Skeleton file could not be loaded');return r.arrayBuffer()})]);
      const atlas=new S.TextureAtlas(atlasText),textures=[];
      try{
        await Promise.all(atlas.pages.map(async page=>{const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Texture page could not be loaded: '+page.name));img.src=new URL(page.name,new URL(asset.atlas,location.href)).href});const texture=new S.GLTexture(gl,img);textures.push(texture);page.setTexture(texture)}));
        const data=new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(binary));
        if(loadToken!==currentToken()){textures.forEach(t=>t.dispose());return null}
        const skeleton=new S.Skeleton(data),state=new S.AnimationState(new S.AnimationStateData(data));state.data.defaultMix=.12;
        if(data.skins.length){skeleton.setSkinByName(data.skins[0].name);skeleton.setSlotsToSetupPose()}
        const old=api.active,offset=append?Math.ceil(items.length/2)*.6*(items.length%2?1:-1):0;
        const item={id:'spine-'+(++serial),asset,data,skeleton,state,textures,entry:null,animation:'',skin:data.skins[0]?.name||'',loop:true,duration:0,time:0,rotationApplied:0,
          animations:data.animations,expressions:data.skins.map(s=>s.name),parts:[],height:1000,baseX:0,baseY:0,
          transform:append||!old?{x:offset,y:0,z:0,scale:1,rotation:0}:{...old.transform}};
        if(!append&&old){const index=items.indexOf(old);old.textures.forEach(t=>t.dispose());items.splice(index,1,item)}else items.push(item);
        activeId=item.id;const initial=data.animations.find(a=>/^idle/i.test(a.name))||data.animations.find(a=>/idle|wait|stand/i.test(a.name))||data.animations[0];api.setAnimation(initial?.name||'',true);
        // Measure the initial pose once so different atlas sizes share a ground
        // level and a common height in the composition.
        clearRotation(item);skeleton.scaleX=skeleton.scaleY=1;skeleton.x=skeleton.y=0;skeleton.updateWorldTransform(S.Physics.reset);
        const off=new S.Vector2(),size=new S.Vector2();skeleton.getBounds(off,size);
        if(!isFinite(size.x)||!isFinite(size.y)||size.y<=0){off.set(data.x||0,data.y||0);size.set(data.width||1000,data.height||1800)}
        item.height=Math.max(size.y,1);item.baseX=off.x+size.x/2;item.baseY=off.y;pose(item,0);if(!framed)api.fit();return item;
      }catch(error){textures.forEach(t=>t.dispose());throw error}
    },
    select(id){if(items.some(i=>i.id===id))activeId=id},
    remove(){const item=api.active;if(!item)return;const index=items.indexOf(item);item.textures.forEach(t=>t.dispose());items.splice(index,1);activeId=items[Math.min(index,items.length-1)]?.id||null},
    transform(values){if(api.active){Object.assign(api.active.transform,values);pose(api.active,0)}},
    order(direction){const item=api.active,index=items.indexOf(item),next=Math.max(0,Math.min(items.length-1,index+direction));if(item&&index!==next){items.splice(index,1);items.splice(next,0,item)}},
    // Position of the selected character in the overlap order (0 = furthest back).
    index(){return items.indexOf(api.active)},
    moveTo(index){const item=api.active,from=items.indexOf(item);if(!item||from<0)return;items.splice(from,1);items.splice(Math.max(0,Math.min(items.length,index)),0,item)},
    setTool(value){tool=value;drag=null},
    setMoving(value){api.setTool(value?'move':'view')},
    setAnimation(name,loop=true){const item=api.active;if(!item)return 0;clearRotation(item);item.state.clearTracks();item.skeleton.setToSetupPose();item.animation=name;item.loop=loop;item.time=0;item.entry=name?item.state.setAnimation(0,name,loop):null;item.duration=item.entry?.animation.duration||0;item.state.apply(item.skeleton);pose(item,0);return item.duration},
    setExpression(name){const item=api.active;if(!item)return;clearRotation(item);if(name)item.skeleton.setSkinByName(name);item.skeleton.setSlotsToSetupPose();item.skin=name;pose(item,0)},
    setLoop(value){const item=api.active;if(item){item.loop=value;if(item.entry)item.entry.loop=value}},
    seek(time){const item=api.active;if(item?.entry){clearRotation(item);item.skeleton.setToSetupPose();item.entry.trackTime=time;pose(item,0)}},
    update(dt){for(const item of items)pose(item,dt);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);renderer.begin();for(const item of items)renderer.drawSkeleton(item.skeleton,false);renderer.end();return api.active?.time||0},
    resize(){const dpr=Math.min(2,devicePixelRatio||1),w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);gl.viewport(0,0,canvas.width,canvas.height);renderer.camera.setViewport(w*units,h*units)},
    fit(padding=1.18){if(!items.length)return;let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const item of items){pose(item,0);const off=new S.Vector2(),size=new S.Vector2();item.skeleton.getBounds(off,size);if(isFinite(size.x)&&isFinite(size.y)){minX=Math.min(minX,off.x);minY=Math.min(minY,off.y);maxX=Math.max(maxX,off.x+size.x);maxY=Math.max(maxY,off.y+size.y)}}if(!isFinite(minX))return;units=Math.max((maxX-minX)/Math.max(1,canvas.clientWidth),(maxY-minY)/Math.max(1,canvas.clientHeight),.001)*padding;renderer.camera.position.x=(minX+maxX)/2;renderer.camera.position.y=(minY+maxY)/2;renderer.camera.zoom=1;api.resize();framed=true},
    key(key){const c=renderer.camera,k=units*40*c.zoom;if(key==='ArrowLeft')c.position.x-=k;if(key==='ArrowRight')c.position.x+=k;if(key==='ArrowUp')c.position.y+=k;if(key==='ArrowDown')c.position.y-=k;if(key==='+'||key==='=')c.zoom=Math.max(.1,c.zoom/1.15);if(key==='-')c.zoom=Math.min(10,c.zoom*1.15)},
    zoomBy(factor){const r=canvas.getBoundingClientRect();zoomAt(r.left+r.width/2,r.top+r.height/2,factor)},
    // Screen-space box of a character, in CSS pixels relative to the canvas.
    // `anchor` is the point the character scales and turns around (its feet).
    screenBounds(item=api.active){if(!item)return null;const off=new S.Vector2(),size=new S.Vector2();item.skeleton.getBounds(off,size);if(!isFinite(size.x)||!isFinite(size.y))return null;const a=toScreen(off.x,off.y+size.y),b=toScreen(off.x+size.x,off.y),anchor=toScreen(item.transform.x*1000,item.transform.y*1000);return{x:a.x,y:a.y,width:b.x-a.x,height:b.y-a.y,anchor}},
    // Direct manipulation used by the selection handles.
    moveStart(e){const item=api.active;if(!item)return;const p=toWorld(e.clientX,e.clientY);moveGrab={x:p.x,y:p.y,tx:item.transform.x,ty:item.transform.y}},
    moveDrag(e){const item=api.active;if(!item||!moveGrab)return;const p=toWorld(e.clientX,e.clientY);api.transform({x:moveGrab.tx+(p.x-moveGrab.x)/1000,y:moveGrab.ty+(p.y-moveGrab.y)/1000});api.onTransform?.()},
    moveEnd(){moveGrab=null},
    faceCamera(){}
  };
  canvas.addEventListener('pointerdown',e=>{
    if(!items.length||(e.pointerType==='mouse'&&e.button!==0))return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);
    if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y)||1,x:(a.x+b.x)/2,y:(a.y+b.y)/2};drag=null;return}
    if(pointers.size>2)return;
    const target=hit(e);if(tool!=='view'&&target){api.select(target.id);api.onSelect?.(target)}
    drag={x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,id:activeId,target:target?.id,initial:{...api.active?.transform}};
  });
  canvas.addEventListener('pointermove',e=>{
    if(pointers.has(e.pointerId))pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&pointers.size===2){const [a,b]=[...pointers.values()],distance=Math.hypot(a.x-b.x,a.y-b.y)||1,x=(a.x+b.x)/2,y=(a.y+b.y)/2,k=scale();renderer.camera.position.x-=(x-pinch.x)*k;renderer.camera.position.y+=(y-pinch.y)*k;zoomAt(x,y,pinch.distance/distance);pinch={distance,x,y};return}
    if(!drag)return;const k=scale(),dx=(e.clientX-drag.x)*k,dy=(e.clientY-drag.y)*k;
    if(tool!=='view'&&api.active?.id===drag.id){if(tool==='move')api.transform({x:api.active.transform.x+dx/1000,y:api.active.transform.y-dy/1000});if(tool==='rotate')api.transform({rotation:drag.initial.rotation+(e.clientX-drag.sx)*.6});if(tool==='scale')api.transform({scale:Math.max(.1,Math.min(4,drag.initial.scale*Math.exp(((e.clientX-drag.sx)-(e.clientY-drag.sy))*.006)))});api.onTransform?.()}
    else{renderer.camera.position.x-=dx;renderer.camera.position.y+=dy}drag.x=e.clientX;drag.y=e.clientY;
  });
  function release(e){pointers.delete(e.pointerId);if(pointers.size<2)pinch=null}
  canvas.addEventListener('pointerup',e=>{release(e);if(drag&&Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy)<5){if(drag.target){api.select(drag.target);api.onSelect?.(api.active)}else if(tool==='view')api.onSelect?.(null)}drag=null});
  for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{release(e);drag=null});
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoomAt(e.clientX,e.clientY,Math.exp(e.deltaY*(e.ctrlKey?.01:.0012)))},{passive:false});
  api.resize();return api;
}
