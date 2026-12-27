import * as THREE from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {SSRPass} from 'three/addons/postprocessing/SSRPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {AfterimagePass} from 'three/addons/postprocessing/AfterimagePass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {pbrMaps} from './textures.js';

const $=id=>document.getElementById(id), V=THREE.Vector3;
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(50,innerWidth/innerHeight,.1,200);
camera.layers.enable(1);

// Procedural HDR sky: values above 1 act as light sources
const sky=new THREE.Scene();
sky.add(new THREE.Mesh(new THREE.SphereGeometry(50,32,16),new THREE.ShaderMaterial({side:THREE.BackSide,
  vertexShader:'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 p;void main(){vec3 c=mix(vec3(.5,.14,.1),vec3(.03,.02,.09),smoothstep(-.1,.6,p.y));
  c+=vec3(12.,5.,2.)*pow(max(dot(p,normalize(vec3(-.5,.35,-.8))),0.),200.);
  c+=vec3(.6,.4,1.5)*pow(max(dot(p,normalize(vec3(.8,.5,.3))),0.),12.);gl_FragColor=vec4(c,1.);}`})));
const env=new THREE.PMREMGenerator(renderer).fromScene(sky).texture;
scene.environment=env;scene.background=env;scene.fog=new THREE.FogExp2(0x1b0f26,.018);

const sun=new THREE.DirectionalLight(0xffb37a,2.5);sun.position.set(-10,18,-8);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);sun.shadow.radius=4;sun.shadow.bias=-.0004;
Object.assign(sun.shadow.camera,{left:-22,right:22,top:22,bottom:-22});
scene.add(sun,new THREE.HemisphereLight(0x8870ff,0x301010,.6));

const tex=pbrMaps();
const pbr=(color,metal=.3,rough=.6,extra={})=>new THREE.MeshStandardMaterial({color,metalness:metal,roughness:rough,...tex,...extra});
// Translucent crystal with a back-light term approximating subsurface scattering
const crystal=color=>{
  const m=new THREE.MeshPhysicalMaterial({color,roughness:.2,transmission:.4,thickness:1,attenuationColor:color,attenuationDistance:1,clearcoat:1});
  m.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <emissivemap_fragment>',
    `#include <emissivemap_fragment>
    totalEmissiveRadiance+=diffuse*pow(1.-abs(dot(normalize(vViewPosition),normal)),2.)*1.2;`)};
  return m;
};
const mesh=(geo,mat,x=0,y=0,z=0,parent=scene)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;parent.add(m);return m};

// Floor over a planar mirror. Layer 1 keeps the floor out of its own reflection.
const mirror=new Reflector(new THREE.CircleGeometry(20,64),{textureWidth:1024,textureHeight:1024,color:0x777777});
mirror.rotation.x=-Math.PI/2;mirror.position.y=-.02;scene.add(mirror);
const floor=mesh(new THREE.CircleGeometry(20,64),pbr(0x3a2d48,.4,.55,{transparent:true,opacity:.8}));
floor.rotation.x=-Math.PI/2;floor.castShadow=false;floor.layers.set(1);

const reflective=[], shafts=[];
for(let i=0;i<10;i++){
  const a=i/10*Math.PI*2,x=Math.cos(a)*18,z=Math.sin(a)*18;
  reflective.push(mesh(new THREE.CylinderGeometry(.6,.9,4+i%3*1.5,8),pbr(0x8a7a90,.9,.25),x,2+i%3*.75,z));
  if(i%2)continue;
  const s=new THREE.Mesh(new THREE.CylinderGeometry(.3,3,16,24,1,true),new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    uniforms:{t:{value:0}},
    vertexShader:'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform float t;varying vec2 u;void main(){float a=u.y*u.y*.09*(.7+.3*sin(u.x*44.+t));gl_FragColor=vec4(1.,.65,.4,a);}'}));
  s.position.set(x*.75,8,z*.75);scene.add(s);shafts.push(s);
}

// Particles
const N=700,pos=new Float32Array(N*3).fill(-99),col=new Float32Array(N*3),vel=[...Array(N)].map(()=>new V()),life=new Float32Array(N);let pi=0;
const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));pg.setAttribute('color',new THREE.BufferAttribute(col,3));
const points=new THREE.Points(pg,new THREE.PointsMaterial({size:.18,vertexColors:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));
points.frustumCulled=false;scene.add(points);
function burst(p,color,n,speed=6){const c=new THREE.Color(color);while(n--){const i=pi++%N;pos.set([p.x,p.y,p.z],i*3);col.set([c.r*2,c.g*2,c.b*2],i*3);
  vel[i].randomDirection().multiplyScalar(speed*Math.random());life[i]=1}}

// Original characters
function figure(color,shape,scale){
  const g=new THREE.Group(),m=pbr(color,.7,.4),c=crystal(color);
  const body={monk:new THREE.CapsuleGeometry(.5,.8,6,16),colossus:new THREE.DodecahedronGeometry(.85),
    courier:new THREE.ConeGeometry(.55,1.7,5),sage:new THREE.OctahedronGeometry(.8)}[shape];
  mesh(body,m,0,1.1,0,g);
  mesh(new THREE.IcosahedronGeometry(.32,1),c,0,2.3,0,g);
  g.userData.orbit=[0,1,2].map(()=>mesh(new THREE.TetrahedronGeometry(.22),c,0,1.4,0,g));
  g.scale.setScalar(scale);scene.add(g);return g;
}
const hero=figure(0x7b2fd0,'sage',1.15);
[-.25,0,.25].forEach((x,i)=>mesh(new THREE.ConeGeometry(.08,i==1?.7:.45,4),pbr(0xf0b44c,1,.2),x,2.75,0,hero));

const roster=[
  ['Mara Tidewarden',0x1fa7b8,'sage','Tide: more health'],
  ['Brother Cinder',0xe8602c,'monk','Cinder: stronger bolts'],
  ['Quartz Colossus',0xd8c7e8,'colossus','Quartz: take less damage'],
  ['Pip Galerunner',0xa8e05f,'courier','Gale: move faster'],
  ['The Lantern Widow',0xf2d14a,'monk','Lantern: fire faster'],
  ['Thornmother Ysolde',0x3f9b52,'courier','Thorn: heal on hit'],
  ['Orrin Starwright',0x4a6cf0,'sage','Star: triple bolts'],
  ['The First Dawn',0xfff0d0,'colossus','Dawn: the world is yours']];

let P,foe,wave,shots=[],state='menu',keys={},aim=new V(),firing=false,touch=null,shake=0;
function spawn(){
  const [name,color,shape]=roster[wave],hp=100+wave*70;
  const g=figure(color,shape,1+wave*.09);g.position.set(0,0,-11);
  foe={g,hp,max:hp,color,name,cd:2,n:0};burst(g.position.clone().setY(1.5),color,90);
}
function clearShots(){shots.forEach(s=>scene.remove(s.m));shots=[]}
function start(){
  if(foe)scene.remove(foe.g);clearShots();
  P={hp:100,max:100,dmg:10,rate:.28,speed:8,armor:1,leech:0,multi:1,cd:0,nova:0,dash:0,got:[]};
  wave=0;hero.position.set(0,0,8);spawn();state='play';$('screen').style.display='none';
}
$('start').onclick=start;
function end(title,msg){state='end';firing=false;$('title').textContent=title;$('msg').textContent=msg;$('start').textContent='Play again';$('screen').style.display='grid'}
function absorb(){
  burst(foe.g.position.clone().setY(1.5),foe.color,300,11);scene.remove(foe.g);clearShots();
  P.got.push(roster[wave][3]);P.max+=20;P.dmg+=2;
  [()=>P.max+=30,()=>P.dmg+=6,()=>P.armor=.7,()=>P.speed+=2.5,()=>P.rate=.18,()=>P.leech=2,()=>P.multi=3,()=>{}][wave]();
  P.hp=P.max;shake=.5;
  if(++wave==roster.length){foe=null;return end('The world is yours','All eight champions have fallen. Vesper reigns.')}
  spawn();
}
function shoot(from,dir,color,mine,dmg){
  const m=new THREE.Mesh(new THREE.SphereGeometry(mine?.18:.28,12,8),new THREE.MeshBasicMaterial({color:new THREE.Color(color).multiplyScalar(3)}));
  m.position.copy(from).setY(1.3);scene.add(m);shots.push({m,v:dir.clone().multiplyScalar(mine?24:8+wave*.5),color,mine,dmg,t:2.5});
}
const spread=(d,a)=>d.clone().applyAxisAngle(new V(0,1,0),a);
function hurt(d){P.hp-=d*P.armor;shake=.25;burst(hero.position.clone().setY(1.3),0xff3050,20);if(P.hp<=0){P.hp=0;end('The champions hold','Vesper has fallen. Rise and try again.')}}
function nova(){if(P.nova>0||state!='play')return;P.nova=6;shake=.4;burst(hero.position.clone().setY(1),0xb060ff,200,14);
  shots=shots.filter(s=>{if(!s.mine&&s.m.position.distanceTo(hero.position)<7){scene.remove(s.m);return false}return true});
  if(foe.g.position.distanceTo(hero.position)<7)foe.hp-=P.dmg*5}

const ray=new THREE.Raycaster(),ground=new THREE.Plane(new V(0,1,0),-1.3),mouse=new THREE.Vector2();
addEventListener('keydown',e=>{keys[e.code]=true;
  if(e.code=='Space'){e.preventDefault();nova()}
  if(e.code=='KeyR')ssr.enabled=!(render.enabled=ssr.enabled);
  if(e.code=='KeyB')blur.enabled=!blur.enabled});
addEventListener('keyup',e=>keys[e.code]=false);
renderer.domElement.addEventListener('pointerdown',e=>{if(e.pointerType=='touch')touch={x:e.clientX,y:e.clientY,dx:0,dy:0};else firing=true});
addEventListener('pointerup',()=>{firing=false;touch=null});addEventListener('pointercancel',()=>{firing=false;touch=null});
addEventListener('pointermove',e=>{mouse.set(e.clientX/innerWidth*2-1,-e.clientY/innerHeight*2+1);
  if(touch){touch.dx=e.clientX-touch.x;touch.dy=e.clientY-touch.y}});

// Post processing
const composer=new EffectComposer(renderer);
const render=new RenderPass(scene,camera);render.enabled=false;
const ssr=new SSRPass({renderer,scene,camera,width:innerWidth,height:innerHeight,groundReflector:null,selects:reflective});
ssr.maxDistance=8;ssr.opacity=.6;
const blur=new AfterimagePass(.55);
const grade=new ShaderPass({uniforms:{tDiffuse:{value:null}},
  vertexShader:'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`uniform sampler2D tDiffuse;varying vec2 u;void main(){vec3 c=texture2D(tDiffuse,u).rgb;
  float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.15);c*=mix(vec3(.92,.95,1.12),vec3(1.08,1.,.9),l);
  c=(c-.5)*1.06+.5;c*=1.-.7*dot(u-.5,u-.5);gl_FragColor=vec4(c,1.);}`});
[render,ssr,new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.5,.4,.9),blur,new OutputPass(),grade].forEach(p=>composer.addPass(p));
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight)});

const clock=new THREE.Clock();let time=0;
const clamp=p=>{if(Math.hypot(p.x,p.z)>16)p.setLength(16)};
function update(dt){
  const move=new V((keys.KeyD?1:0)-(keys.KeyA?1:0),0,(keys.KeyS?1:0)-(keys.KeyW?1:0));
  if(touch)move.set(touch.dx/50,0,touch.dy/50);
  if(move.length()>1)move.normalize();
  P.cd-=dt;P.nova-=dt;P.dash-=dt;
  if((keys.ShiftLeft||keys.ShiftRight)&&P.dash<=0&&move.lengthSq()){hero.position.addScaledVector(move,4);P.dash=1.2;burst(hero.position.clone().setY(1),0xb060ff,40)}
  hero.position.addScaledVector(move,P.speed*dt);clamp(hero.position);
  if(touch)aim.copy(foe.g.position);else{ray.setFromCamera(mouse,camera);ray.ray.intersectPlane(ground,aim)}
  const d=aim.clone().sub(hero.position).setY(0).normalize();hero.rotation.y=Math.atan2(d.x,d.z);
  if((firing||touch)&&P.cd<=0){P.cd=P.rate;for(let i=0;i<P.multi;i++)shoot(hero.position,spread(d,(i-(P.multi-1)/2)*.15),0xb060ff,true,P.dmg)}

  const to=hero.position.clone().sub(foe.g.position).setY(0),dist=to.length();to.normalize();
  const side=new V(-to.z,0,to.x).multiplyScalar(Math.sin(time*.7));
  foe.g.position.addScaledVector(to.clone().multiplyScalar(dist>8?1:-.5).add(side),(2.5+wave*.35)*dt);clamp(foe.g.position);
  foe.g.rotation.y=Math.atan2(to.x,to.z);
  if((foe.cd-=dt)<=0){foe.cd=1.6-wave*.1;foe.n++;
    if(wave>1&&foe.n%4==0)for(let i=0;i<10+wave;i++)shoot(foe.g.position,spread(to,i/(10+wave)*Math.PI*2),foe.color,false,8+wave);
    else{const k=1+Math.floor(wave/2);for(let i=0;i<k;i++)shoot(foe.g.position,spread(to,(i-(k-1)/2)*.22),foe.color,false,8+wave*1.5)}}

  for(let i=shots.length-1;i>=0;i--){
    const s=shots[i];if(!s)continue;
    s.m.position.addScaledVector(s.v,dt);s.t-=dt;burst(s.m.position,s.color,1,1);
    const target=s.mine?foe.g:hero,p=s.m.position;
    const hit=Math.hypot(p.x-target.position.x,p.z-target.position.z)<(s.mine?.9:.6);
    if(!hit&&s.t>0)continue;
    scene.remove(s.m);s.m.geometry.dispose();s.m.material.dispose();shots.splice(i,1);
    if(!hit)continue;
    if(s.mine){foe.hp-=s.dmg;P.hp=Math.min(P.max,P.hp+P.leech);burst(p,foe.color,12)}else hurt(s.dmg);
    if(state!='play')return;
  }
  if(foe.hp<=0)absorb();
}
function frame(){
  const dt=Math.min(clock.getDelta(),.05);time+=dt;
  if(state=='play')update(dt);
  for(const g of [hero,foe?.g])g?.userData.orbit.forEach((o,i)=>{const a=time*2+i*2.09;o.position.set(Math.cos(a),1.4+Math.sin(a*2)*.2,Math.sin(a));o.rotation.x=a});
  shafts.forEach(s=>s.material.uniforms.t.value=time);
  burst(new V((Math.random()-.5)*30,Math.random()*3,(Math.random()-.5)*30),0xff8040,1,.8);
  for(let i=0;i<N;i++){if(life[i]<=0)continue;life[i]-=dt*1.4;vel[i].y+=dt;
    pos[i*3]+=vel[i].x*dt;pos[i*3+1]+=vel[i].y*dt;pos[i*3+2]+=vel[i].z*dt;
    if(life[i]<=0)pos[i*3+1]=-99;}
  pg.attributes.position.needsUpdate=pg.attributes.color.needsUpdate=true;
  shake*=.9;const h=hero.position,far=camera.aspect<1?1.6:1;
  camera.position.set(h.x*.6+(Math.random()-.5)*shake,14*far,h.z*.6+15*far);camera.lookAt(h.x*.6,0,h.z*.6-2);
  if(P){$('stats').textContent=`Vesper  |  ${P.got.at(-1)??'No stolen powers yet'}  |  Nova ${P.nova>0?Math.ceil(P.nova)+'s':'ready'}`;
    $('hp').style.width=P.hp/P.max*100+'%';
    if(foe){$('name').textContent=`${foe.name} (${wave+1} of 8)`;$('foe').style.width=Math.max(0,foe.hp/foe.max*100)+'%'}}
  composer.render();
}
renderer.setAnimationLoop(frame);
