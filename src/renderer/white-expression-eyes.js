import { EYE_ARTWORK } from '../shared/gaze.js';
import { createPrayerBlink, whiteEyeResolution } from './white-blink.js';

const TAU = 2 * Math.PI;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = t => t * t * (3 - 2 * t);
const area = 224;
const middle = area / 2;

function surface(width, height) {
  return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
}

function readCrop(image, x, y, w, h) {
  const ctx = surface(w, h);
  ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

// The full clean patch may also contain reconstructed blush or hair pixels.
// Use only the former eye footprint, including its antialiased edge and shadow.
function cleanEye(art, rect, outline) {
  const ctx = surface(rect.width, rect.height);
  const path = new Path2D();
  outline.forEach(([x, top], index) => {
    if (index === 0) path.moveTo(x - rect.x, top - rect.y);
    else path.lineTo(x - rect.x, top - rect.y);
  });
  for (let i = outline.length - 1; i >= 0; i--) {
    const [x, , , bottom] = outline[i];
    path.lineTo(x - rect.x, bottom - rect.y);
  }
  path.closePath();
  ctx.fillStyle = ctx.strokeStyle = ctx.shadowColor = '#fff';
  ctx.shadowBlur = 3;
  ctx.lineWidth = 13;
  ctx.lineJoin = 'round';
  ctx.fill(path);
  ctx.stroke(path);
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = 'source-in';
  ctx.drawImage(art.whiteBlinkClean, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return ctx.canvas;
}

// Unwrap an actual strip of this hairstyle's closed lash. Along each curved
// stroke, fibres run lengthwise and its upper/lower rim remains visible.
function eyelashBrush(image, columns) {
  const strip = surface(96, 24);
  const xmin = columns[0][0], xmax = columns.at(-1)[0];
  let i = 0;
  for (let u = 0; u < strip.canvas.width; u++) {
    const x = mix(xmin, xmax, .19 + .62 * u / (strip.canvas.width - 1));
    while (i < columns.length - 2 && columns[i + 1][0] < x) i++;
    const a = columns[i], b = columns[i+1], t = (x - a[0]) / (b[0] - a[0]);
    const top = mix(a[1], b[1], t), bottom = mix(a[2], b[2], t);
    strip.drawImage(image, Math.round(x), top, 1, Math.max(1, bottom-top+1), u, 0, 1, 24);
  }
  return strip.getImageData(0, 0, 96, 24);
}

// Rasterize a swept stroke once. The nearest point gives lengthwise and
// crosswise texture coordinates continuously around bends and rounded ends.
function materialStroke(points, radius, brush) {
  const ctx = surface(area, area);
  const pixels = ctx.createImageData(area, area);
  const best = new Float32Array(area * area).fill(Infinity);
  let arc = 0;
  for (let s = 1; s < points.length; s++) {
    const [x0, y0] = points[s-1], [x1, y1] = points[s];
    const dx = x1-x0, dy = y1-y0, length = Math.hypot(dx, dy);
    if (!length) continue;
    const r = radius + 1;
    for (let y= Math.max(0, Math.floor(Math.min(y0,y1)-r)); y<=Math.min(area-1, Math.ceil(Math.max(y0,y1)+r)); y++) {
      for (let x=Math.max(0, Math.floor(Math.min(x0,x1)-r)); x<=Math.min(area-1, Math.ceil(Math.max(x0,x1)+r)); x++) {
        const px = x+.5-x0, py = y+.5-y0;
        const along = clamp((px*dx + py*dy) / (length*length), 0, 1);
        const distance = Math.hypot(px-along*dx, py-along*dy);
        const index = y*area+x;
        if (distance >= best[index] || distance > r) continue;
        best[index] = distance;
        const across = (py*dx-px*dy)/length;
        // Mirroring the ends of the strip avoids a seam when the brush repeats.
        const u = Math.round(arc + along*length) % (2*(brush.width-1));
        const v = Math.round(clamp(.5+across/(2*radius),0,1)*(brush.height-1));
        const sample = 4*(v*brush.width + Math.min(u,2*(brush.width-1)-u));
        const out = 4*index;
        pixels.data[out] = brush.data[sample];
        pixels.data[out+1] = brush.data[sample+1];
        pixels.data[out+2] = brush.data[sample+2];
        pixels.data[out+3] = 255*clamp(radius+.5-distance,0,1);
      }
    }
    arc += length;
  }
  ctx.putImageData(pixels,0,0);
  return ctx.canvas;
}

function curve(steps, sample) {
  return Array.from({length:steps+1}, (_, i) => {
    const [x,y] = sample(i/steps);
    return [middle+x,middle+y];
  });
}

// Draw neutral whites from the same face texture, retaining the paper grain
// or yarn weave. The same texture supplies a pink heart without covering the
// original iris rim, lash or upper reflection.
function materialFill(context, clip, material, iris = null) {
  const rgba = material.data;
  const pixels = context.createImageData(area,area);
  for (let i=0;i<rgba.length;i+=4) {
    let shade = .21*rgba[i]+.72*rgba[i+1]+.07*rgba[i+2]-226;
    if (iris) {
      // Local relief preserves the actual iris fibres without copying a second
      // bright reflection or tinting a custom-colour iris into the pink motif.
      const x = (i / 4) % area, y = Math.floor(i / 4 / area);
      if (x > 5 && x < area-6 && y > 5 && y < area-6) {
        const green = iris.data;
        const mean = (green[i+1-20]+green[i+1+20]+green[i+1-area*20]+green[i+1+area*20])/4;
        shade += clamp(green[i+1]-mean,-25,25)*.85;
      }
    }
    const height = Math.floor(i/4/area)/area;
    pixels.data[i]   = (iris?248:249) + shade*(iris?.70:.62);
    pixels.data[i+1] = (iris?205-42*height:246) + shade*(iris?.92:.65);
    pixels.data[i+2] = (iris?225-24*height:251) + shade*(iris?.86:.60);
    pixels.data[i+3] = 255;
  }
  context.putImageData(pixels,0,0);
  context.globalCompositeOperation = 'destination-in';
  context.fill(clip);
  context.globalCompositeOperation = 'source-over';
}

function symbolFor(name, eye) {
  const {right, brush, skin} = eye;
  if (name === 'spiral-eyes') {
    const radius = right ? 80 : 75;
    return materialStroke(curve(174,t=>{
      const r = mix(2,radius,t), a = t*TAU*2.37;
      return [r*Math.cos(a),r*Math.sin(a)];
    }),right?7.6:7.1,brush);
  }
  if (name === 'omurice') {
    // The two branches meet at the same rounded corner, as on the original.
    const mirror=right?-1:1;
    return materialStroke(curve(70,t=>{
      const u=t<.5?t*2:(1-t)*2;
      return [mirror*(-64+126*u), t<.5?(-53+53*u-.9*4*u*(1-u)):(50-50*u-5*4*u*(1-u))];
    }),right?12:11.5,brush);
  }
  const ctx = surface(area,area);
  if (name === 'heart') {
    const p = new Path2D();
    p.moveTo(112,90);
    p.bezierCurveTo(90,66,62,87,79,111);
    p.bezierCurveTo(89,126,104,135,112,142);
    p.bezierCurveTo(121,135,136,125,146,108);
    p.bezierCurveTo(158,84,132,68,112,90);
    materialFill(ctx,p,skin,eye.iris);
    if (eye.style !== 'original') {
      const edge = ctx.createLinearGradient(0,78,0,142);
      edge.addColorStop(0,eye.style==='enamel'?'#fff0c4':'#ffedf1');
      edge.addColorStop(.48,'#ffc5d4');
      edge.addColorStop(1,eye.style==='enamel'?'#9b7356':'#c7869f');
      ctx.strokeStyle=edge;
      ctx.lineWidth=eye.style==='enamel'?2.1:1.25;
      ctx.stroke(p);
    }
    return ctx.canvas;
  }
  const rx=right?72:66, ry=right?74:68;
  const disk=new Path2D();
  disk.ellipse(middle,middle,rx,ry,0,0,TAU);
  materialFill(ctx,disk,skin);
  ctx.drawImage(materialStroke(curve(144,t=>[rx*Math.cos(t*TAU),ry*Math.sin(t*TAU)]),7.8,brush),0,0);
  return ctx.canvas;
}

function columnsOf(pixels) {
  const {width,height,data}=pixels;
  const top=new Int16Array(width).fill(height), bottom=new Int16Array(width).fill(-1);
  let left=width,right=-1;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    if(data[4*(y*width+x)+3]<3) continue;
    top[x]=Math.min(top[x],y); bottom[x]=y;
    left=Math.min(left,x); right=Math.max(right,x);
  }
  return {pixels,top,bottom,left,right};
}

// Extract only the lash plus its antialiasing. Straight bangs and cheek skin
// are supplied by the per-hairstyle clean plate and stay stationary.
function closedInk(art,eye,closed) {
  const pixels=readCrop(art.whiteBlink,eye.x,eye.y,eye.width,eye.height);
  const skin=readCrop(art.whiteBlinkClean,eye.x,eye.y,eye.width,eye.height);
  const first=closed[0][0], last=closed.at(-1)[0];
  let j=0;
  for(let x=0;x<eye.width;x++){
    const ax=x+eye.x;
    while(j<closed.length-2&&closed[j+1][0]<ax)j++;
    const a=closed[j],b=closed[j+1],t=clamp((ax-a[0])/(b[0]-a[0]),0,1);
    const top=mix(a[1],b[1],t)-eye.y-2,bottom=mix(a[2],b[2],t)-eye.y+2;
    for(let y=0;y<eye.height;y++){
      const i=4*(y*eye.width+x);
      if(ax<first-1||ax>last+1||y<top||y>bottom){pixels.data[i+3]=0;continue;}
      const diff=Math.max(Math.abs(pixels.data[i]-skin.data[i]),
        Math.abs(pixels.data[i+1]-skin.data[i+1]),Math.abs(pixels.data[i+2]-skin.data[i+2]));
      const alpha=Math.min(1,diff/20);
      if(alpha>0&&alpha<1) for(let c=0;c<3;c++)pixels.data[i+c]=skin.data[i+c]+(pixels.data[i+c]-skin.data[i+c])/alpha;
      pixels.data[i+3]*=alpha;
    }
  }
  return columnsOf(pixels);
}

// Each vertical section of the closed lash opens into one section of the
// final mark. Both silhouettes share their boundaries throughout the change.
// A normal iris is never visible behind the spiral or the chevron.
function openSymbol(ctx,closed,target,t,eye) {
  const frame=ctx.createImageData(eye.width,eye.height), data=frame.data, w=eye.width;
  const left=mix(closed.left,target.left,t),right=mix(closed.right,target.right,t);
  for(let x=Math.ceil(left);x<=Math.floor(right);x++){
    const u=(x-left)/Math.max(1,right-left);
    const ax=Math.round(mix(closed.left,closed.right,u)), bx=Math.round(mix(target.left,target.right,u));
    const at=closed.top[ax],ab=closed.bottom[ax], bt=target.top[bx],bb=target.bottom[bx];
    if(ab<at||bb<bt)continue;
    const top=mix(at,bt,t),bot=mix(ab,bb,t);
    for(let y=Math.ceil(top);y<=bot;y++){
      const v=(y-top)/Math.max(1,bot-top);
      const a=4*(Math.round(mix(at,ab,v))*w+ax), b=4*(Math.round(mix(bt,bb,v))*w+bx);
      const ai=closed.pixels.data, bi=target.pixels.data;
      const wa=(1-t)*ai[a+3], wb=t*bi[b+3], alpha=wa+wb, i=4*(y*w+x);
      if(!alpha)continue;
      for(let c=0;c<3;c++)data[i+c]=(wa*ai[a+c]+wb*bi[b+c])/alpha;
      data[i+3]=alpha;
    }
  }
  ctx.putImageData(frame,0,0);
}

export class WhiteExpressionEyes {
  constructor(art) {
    this.art=art;
    this.eyes=EYE_ARTWORK.eyes.map((rect,index)=>{
      const {closed,open}=art.whiteBlinkShape[index];
      const right=Boolean(index);
      const x=right?833:487,y=right?752:735;
      const skinCtx=surface(area,area);
      skinCtx.drawImage(art,x-middle,y-middle,area,area,0,0,area,area);
      skinCtx.drawImage(art.whiteBlinkClean,x-middle,y-middle,area,area,0,0,area,area);
      return {rect,right,x,y,style:art.dataset?.whiteArtStyle ?? 'original',
        iris:readCrop(art,x-middle,y-middle,area,area),
        clean:cleanEye(art,rect,open),skin:skinCtx.getImageData(0,0,area,area),brush:eyelashBrush(art.whiteBlink,closed),
        closed:closedInk(art,rect,closed),symbols:new Map(),ctx:surface(rect.width,rect.height)};
    });
  }

  draw(context,name,amount,time,displayWidth) {
    if(amount<=0)return;
    if(name!=='heart'&&amount<=.42){
      const scale=whiteEyeResolution(displayWidth,EYE_ARTWORK.width);
      if(!this.blink||this.scale!==scale){
        this.scale=scale;
        this.blink=createPrayerBlink(this.art,EYE_ARTWORK.eyes,scale);
      }
      this.blink(context,ease(amount/.42));
      return;
    }
    if(name!=='heart'){
      for(const {rect,clean} of this.eyes) context.drawImage(clean,rect.x,rect.y);
    }
    for(const eye of this.eyes){
      const {ctx,rect,x,y,right}=eye;
      if(!eye.symbols.has(name))eye.symbols.set(name,symbolFor(name,eye));
      const stamp=eye.symbols.get(name);
      ctx.clearRect(0,0,rect.width,rect.height);
      ctx.save();
      ctx.translate(x-rect.x,y-rect.y);
      if(name==='heart'){
        const phase=time/920*TAU-(right?.09:0);
        ctx.translate(0,5+2*Math.sin(phase));
        ctx.rotate((right?.07:-.07)+.025*Math.sin(phase));
        const s=(right?1:.93)*(1+.053*Math.sin(phase));
        ctx.scale(s,s);
        ctx.globalAlpha=amount;
      }else if(name==='spiral-eyes')ctx.rotate(time/1410*TAU-.3+(right?.28:0));
      else if(name==='omurice')ctx.rotate(right?.10:-.07);
      ctx.drawImage(stamp,-middle,-middle);
      ctx.restore();
      if(name!=='heart'&&amount<1){
        const target=columnsOf(ctx.getImageData(0,0,rect.width,rect.height));
        openSymbol(ctx,eye.closed,target,ease((amount-.42)/.58),rect);
      }
      context.drawImage(ctx.canvas,rect.x,rect.y);
    }
  }
}
