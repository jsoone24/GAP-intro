import { useState } from "react";
import { Airframe } from "./RollPanel";

const gravity = 9.81;
const rate = .06;

function Projection({angle, enlarged=false}:{angle:number;enlarged?:boolean}) {
  const deg = angle*180/Math.PI;
  const a = enlarged ? angle*8 : angle;
  const sn = Math.sin(a), cs = Math.cos(a);
  const y = 125*sn, z = 125*cs;
  const blue = "var(--gap-believed)", orange = "var(--gap-computed)";
  return <svg viewBox="0 0 320 230" className="mx-auto block w-full max-w-[23rem]" role="img"
    aria-label={`Rear view at ${deg.toFixed(2)} degrees of roll. The magnitude of gravity along body y is ${(gravity*Math.sin(angle)).toFixed(2)} metres per second squared.`}>
    <g transform="translate(151 67)" fill="none">
      <path d="M-139 0H141" stroke="currentColor" opacity=".28" strokeDasharray="5 4"/>
      <g transform={`rotate(${a*180/Math.PI})`}>
        {!enlarged && <Airframe half={62}/>}
        <path d="M0 0H145l-9 -4m9 4l-9 4" stroke={blue} strokeWidth="2"/>
        <path d="M0 0V144l-4 -9m4 9l4 -9" stroke={orange} strokeWidth="2"/>
        {angle>0 && <>
          <path d={`M${y} 0V${z}H0`} stroke="currentColor" strokeDasharray="4 3" opacity=".55"/>
          <path d={`M0 0H${y}`} stroke={blue} strokeWidth="5"/>
          <path d={`M0 0V${z}`} stroke={orange} strokeWidth="4"/>
          {enlarged && y>12 && <path d={`M${y-8} 0V8H${y}`} stroke={blue} strokeWidth="1.5"/>}
        </>}
      </g>
      <path d="M0 0V125l-5 -10m5 10l5 -10" stroke="currentColor" strokeWidth="2.5"/>
      <circle r="4" fill="currentColor"/>
      <g fontSize="15" fontWeight="600">
        <text x={enlarged ? 146 : cs*136} y={sn*136-(enlarged ? 29 : 15)} textAnchor="end" fill={blue}>Body y</text>
        <text x={-sn*139-10} y={cs*139+9} textAnchor="end" fill={orange}>Body z</text>
        <text x="10" y="130" fill="currentColor">g = 9.81 m/s²</text>
        {enlarged && angle>.008 && <>
          <path d={`M0 50 A50 50 0 0 1 ${-sn*50} ${cs*50}`} stroke="currentColor" strokeWidth="1.6"/>
          <text x="-9" y="71" textAnchor="end" fill="currentColor">φ</text>
          <text x="-82" y="42" textAnchor="middle" fill={orange}>g cos φ</text>
          <path d={`M46 -18L${y*.5*cs} ${y*.5*sn-4}`} stroke={blue}/>
          <text x="46" y="-25" textAnchor="middle" fill={blue}>g sin φ</text>
        </>}
      </g>
    </g>
  </svg>;
}

export function Sizing(){
  const [t,setT]=useState(1);
  const angle=rate*t;
  const gy=gravity*Math.sin(angle);
  return <section className="mt-5 border-t border-gap-rule pt-5">
    <h4 className="m-0 text-xl font-semibold">Why compare 0.06 rad/s with 0.6 m/s²?</h4>
    <ul className="gap-notes">
      <li>Gyroscopes measure angular velocity and accelerometers measure linear acceleration. There is no direct conversion between the two.</li>
      <li>We compared their effects after <strong>one second</strong>, using the component of gravity along the drone’s y-axis.</li>
    </ul>
    <div className="mt-4 grid gap-4 lg:grid-cols-3">
      {[["Level", "Gravity is perpendicular to y."],["Rolled", "The y-axis tilts toward gravity."],["Vector components","Angle enlarged 8× for clarity."]].map(([label,desc],i)=>
        <div key={label} className="rounded-lg border border-gap-rule bg-background p-3">
          <p className="m-0 text-lg font-semibold">{label}</p>
          <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
          <Projection angle={i===0?0:angle} enlarged={i===2}/>
          <p className="m-0 text-center text-base font-semibold tabular-nums">{i===0?"φ = 0° · |gᵧ| = 0":i===1?"φ = "+(angle*180/Math.PI).toFixed(2)+"°":"|gᵧ| = "+gy.toFixed(2)+" m/s²"}</p>
        </div>)}
    </div>
    <label className="mt-4 flex flex-wrap items-center gap-4 text-base">
      <span className="tabular-nums">Roll time · {t.toFixed(2)} s</span>
      <input className="min-w-32 flex-1 accent-current" type="range" min="0" max="1" step=".01" value={t} onChange={e=>setT(e.currentTarget.valueAsNumber)}/>
      <strong className="tabular-nums">9.81 × sin({angle.toFixed(3)}) = {gy.toFixed(2)} m/s²</strong>
    </label>
    <ul className="gap-notes">
      <li>A gyro bias of <strong>0.06 rad/s</strong> produces a roll angle error of 0.06 rad (3.44°) after one second.</li>
      <li>At that angle, gravity contributes <strong>0.59 m/s²</strong> along the y-axis. We rounded this to <strong>0.6 m/s²</strong> for the accelerometer bias.</li>
    </ul>
  </section>;
}
