import * as THREE from 'three';
const hash=(x,y)=>{const s=Math.sin(x*127.1+y*311.7)*43758.5453;return s-Math.floor(s)};
function noise(x,y,p){ // tileable value noise
  const xi=Math.floor(x),yi=Math.floor(y),f=x-xi,g=y-yi,u=f*f*(3-2*f),v=g*g*(3-2*g);
  const h=(a,b)=>hash(a%p,b%p);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(h(xi,yi),h(xi+1,yi),u),THREE.MathUtils.lerp(h(xi,yi+1),h(xi+1,yi+1),u),v);
}
const fbm=(x,y)=>{let s=0,a=.5,f=8;for(let i=0;i<5;i++){s+=a*noise(x*f,y*f,f);f*=2;a*=.5}return s};
export function pbrMaps(size=256){
  const H=new Float32Array(size*size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)H[y*size+x]=fbm(x/size,y/size);
  const at=(x,y)=>H[((y+size)%size)*size+((x+size)%size)];
  const make=(fn,srgb)=>{
    const d=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++)d.set([...fn(x,y),255],(y*size+x)*4);
    const t=new THREE.DataTexture(d,size,size);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;
    t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=4;
    if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;return t;
  };
  const gray=v=>{const c=Math.max(0,Math.min(255,v*255));return[c,c,c]};
  return{
    map:make((x,y)=>gray(.45+at(x,y)*.55),true),
    normalMap:make((x,y)=>{const n=new THREE.Vector3((at(x-1,y)-at(x+1,y))*5,(at(x,y-1)-at(x,y+1))*5,1).normalize();
      return[(n.x*.5+.5)*255,(n.y*.5+.5)*255,(n.z*.5+.5)*255]}),
    roughnessMap:make((x,y)=>gray(.3+at(x,y)*.8)),
    aoMap:make((x,y)=>{let m=0;for(const[a,b]of[[6,0],[-6,0],[0,6],[0,-6]])m+=at(x+a,y+b);
      return gray(1-Math.max(0,m/4-at(x,y))*5)})
  };
}
