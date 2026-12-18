import { symbols } from "../../src/lib/gap/symbols";
const paths=new Map();
export function icon(g,name,x,y,size,color) {
  if(!paths.has(name)) paths.set(name,new Path2D(symbols[name]));
  g.save();
  g.translate(x,y);
  g.scale(size/24,size/24);
  g.strokeStyle=color;
  g.lineWidth=1.95;
  g.lineJoin=g.lineCap="round";
  g.stroke(paths.get(name));
  g.restore();
}

// Centre the symbol and the title together without moving subtitle alignment.
export function iconTitle(g,txt,symbol,title,cx,baseline,width,size,color,weight=660) {
  if(!symbol) return txt(title,cx,baseline,color,size,"center",weight,width);
  const side=Math.min(size,24), gap=6;
  const room=width-side-gap;
  g.save();
  g.font=weight+" "+size+"px system-ui";
  const textWidth=Math.min(room,g.measureText(title).width);
  g.restore();
  const left=cx-(textWidth+gap+side)/2;
  icon(g,symbol,left,baseline-.86*side,side,color);
  txt(title,left+side+gap,baseline,color,size,"left",weight,room);
}
