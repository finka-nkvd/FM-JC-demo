/* Геометрическое ядро: координаты и площади в метрах; без DOM и округления. */
(function(root,factory){const c=factory();if(typeof module==='object'&&module.exports)module.exports=c;else root.Calc=c})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  const E=1e-8, N=256;
  const dims=z=>({w:z.boundsM[2]-z.boundsM[0],h:z.boundsM[3]-z.boundsM[1]});
  const obs=(z,h)=>z.observations?.find(o=>o.hour===h)||null;
  const load=z=>z.existingShadeM2>0?z.people/z.existingShadeM2:z.people>0?Infinity:0;
  const deficit=(z,a,s=z.existingShadeM2)=>Math.max(0,z.people*a-s);
  const rect=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
  const circle=(x,y,r)=>Array.from({length:N},(_,i)=>[x+r*Math.cos(i*2*Math.PI/N),y+r*Math.sin(i*2*Math.PI/N)]);
  const shift=(height,sun)=>{const a=sun.azimuthDeg*Math.PI/180,L=height/Math.tan(sun.elevationDeg*Math.PI/180);return [-L*Math.sin(a),-L*Math.cos(a)];};
  const base=(z)=>{const {w,h}=dims(z);return rect(0,0,Math.min(w,z.existingShadeM2/h),h)};
  const radius=(o,stage)=>stage==='year5'?o.radiusYear5:o.radiusAtPlanting;
  const footprint=(o,stage)=>o.type==='canopy'?rect(o.x,o.y,o.width,o.depth):circle(o.x,o.y,radius(o,stage));
  const shadow=(o,sun,stage)=>{const [dx,dy]=shift(o.height,sun);return footprint(o,stage).map(([x,y])=>[x+dx,y+dy])};
  function clip(poly,w,h){
    const cuts=[p=>p[0],p=>w-p[0],p=>p[1],p=>h-p[1]];
    for(const side of cuts){const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],u=side(a),v=side(b);
      if(u>=-E)out.push(a);if((u>=-E)!==(v>=-E)){const t=u/(u-v);out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}}
      poly=out;if(!poly.length)break;
    }return poly;
  }
  // Вертикальные сечения выпуклых полигонов. Между вершинами и пересечениями
  // границ длина объединения сечений линейна; интеграл по каждому интервалу точен.
  function unionArea(polys){
    polys=polys.filter(p=>p.length>2);if(!polys.length)return 0;
    const edges=polys.map(p=>p.map((a,i)=>[a,p[(i+1)%p.length]]));
    const xs=polys.flatMap(p=>p.map(a=>a[0]));
    for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++)for(const [a,b] of edges[i])for(const [c,d] of edges[j]){
      if(Math.max(a[0],b[0])+E<Math.min(c[0],d[0])||Math.max(c[0],d[0])+E<Math.min(a[0],b[0])||Math.max(a[1],b[1])+E<Math.min(c[1],d[1])||Math.max(c[1],d[1])+E<Math.min(a[1],b[1]))continue;
      const u=[b[0]-a[0],b[1]-a[1]],v=[d[0]-c[0],d[1]-c[1]],q=[c[0]-a[0],c[1]-a[1]],det=u[0]*v[1]-u[1]*v[0];if(Math.abs(det)<E)continue;
      const t=(q[0]*v[1]-q[1]*v[0])/det,s=(q[0]*u[1]-q[1]*u[0])/det;if(t>0&&t<1&&s>0&&s<1)xs.push(a[0]+t*u[0]);
    }
    xs.sort((a,b)=>a-b);const ux=xs.filter((x,i)=>!i||x-xs[i-1]>E);
    let area=0;for(let i=1;i<ux.length;i++){const x=(ux[i-1]+ux[i])/2,intervals=[];
      for(const set of edges){const ys=[];for(const [a,b] of set){if((a[0]<=x&&x<b[0])||(b[0]<=x&&x<a[0]))ys.push(a[1]+(x-a[0])*(b[1]-a[1])/(b[0]-a[0]));}if(ys.length>1)intervals.push([Math.min(...ys),Math.max(...ys)]);}
      intervals.sort((a,b)=>a[0]-b[0]);let len=0,lo=0,hi=0;for(let n=0;n<intervals.length;n++){const [a,b]=intervals[n];if(!n){lo=a;hi=b;}else if(a>hi){len+=hi-lo;lo=a;hi=b;}else hi=Math.max(hi,b);}if(intervals.length)len+=hi-lo;area+=len*(ux[i]-ux[i-1]);
    }return area;
  }
  function evaluate(z,objects,sun,stage,a){const {w,h}=dims(z),newP=objects.map(o=>shadow(o,sun,stage)),inside=newP.map(p=>clip(p,w,h));
    const gross=unionArea(newP),inArea=unionArea(inside),s=unionArea([base(z),...inside]);
    const k=Math.min(z.people,Math.floor((s+E)/a));
    return {area:s,gain:Math.max(0,s-z.existingShadeM2),loss:Math.max(0,gross-inArea),overlap:Math.max(0,z.existingShadeM2+inArea-s),capacity:k,sun:z.people-k,deficit:deficit(z,a,s),goal:s+E>=z.people*a};
  }
  function cost(objects,rates){const lines=objects.map(o=>{const canopy=o.type==='canopy',n=canopy?o.width*o.depth:1,r=canopy?rates.canopy.rubPerM2:rates.tree.rubEach,annualRate=canopy?rates.canopy.annualRubPerM2:rates.tree.annualRubEach;
    return {id:o.id,type:o.type,n,unit:canopy?'м²':'шт.',rate:r,initial:n*r,annual:n*annualRate,water:canopy?0:n*rates.tree.waterM3PerSeasonEach};});
    return lines.reduce((t,l)=>({...t,initial:t.initial+l.initial,annual:t.annual+l.annual,water:t.water+l.water}),{lines,initial:0,annual:0,water:0});
  }
  function validateObject(o,z){const {w,h}=dims(z);if(!o||!['canopy','tree'].includes(o.type)||typeof o.id!=='string'||!o.id)return 'Некорректный объект или ID';
    if(!['x','y','height'].every(k=>Number.isFinite(o[k]))||o.height<=0)return 'Координаты конечны, высота положительна';
    if(o.x<0||o.y<0||o.x>w||o.y>h)return 'Точка вне зоны';
    if(o.type==='canopy'&&(![o.width,o.depth].every(x=>Number.isFinite(x)&&x>0)||o.x+o.width>w+E||o.y+o.depth>h+E))return 'Навес должен целиком помещаться в зоне';
    if(o.type==='tree'&&(o.radiusAtPlanting!==1||o.radiusYear5!==3))return 'Радиусы кроны фиксированы: 1 и 3 м';return '';
  }
  return {dims,obs,load,deficit,rect,circle,shift,base,radius,footprint,shadow,clip,unionArea,evaluate,cost,validateObject};
});
