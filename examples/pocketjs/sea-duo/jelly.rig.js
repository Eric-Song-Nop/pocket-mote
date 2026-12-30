const duration = 2.4;
const bones = [
  {name:"root", pivot:[0,0.15,0]},
  {name:"bell", parent:"root", pivot:[0,0.2,0]},
  {name:"tentA1", parent:"root", pivot:[-0.34,-0.18,0]},
  {name:"tentA2", parent:"tentA1", pivot:[-0.42,-0.52,0]},
  {name:"tentB1", parent:"root", pivot:[-0.18,-0.2,0]},
  {name:"tentB2", parent:"tentB1", pivot:[-0.2,-0.55,0]},
  {name:"tentC1", parent:"root", pivot:[0.0,-0.2,0]},
  {name:"tentC2", parent:"tentC1", pivot:[0.0,-0.58,0]},
  {name:"tentD1", parent:"root", pivot:[0.2,-0.2,0]},
  {name:"tentD2", parent:"tentD1", pivot:[0.22,-0.55,0]},
  {name:"tentE1", parent:"root", pivot:[0.4,-0.18,0]},
  {name:"tentE2", parent:"tentE1", pivot:[0.45,-0.5,0]}
];
function smooth(a,b,x){const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);}
function weights(x,y,z,r,g,b){
  const face = smooth(0.2,0.45,z) * smooth(0.05,0.3,y);
  const headW = smooth(-0.1,0.12,y) + (1-smooth(-0.1,0.12,y))*0.0;
  const h = Math.min(1, Math.max(0, smooth(-0.12,0.14,y)));
  const tent = 1-h;
  // distribute tent weight among the 5 tentacle bones by x
  const t = tent;
  const wA = t * (1-smooth(-0.38,-0.22,x));
  const wB = t * smooth(-0.38,-0.22,x)*(1-smooth(-0.16,0.0,x));
  const wC = t * smooth(-0.16,0.0,x)*(1-smooth(0.0,0.16,x));
  const wD = t * smooth(0.0,0.16,x)*(1-smooth(0.22,0.38,x));
  const wE = t * smooth(0.22,0.38,x);
  const low = smooth(-0.38,-0.66,y);
  return {
    bell: Math.max(0.0001,h*(1-low*0)) ,
    tentA1: wA*(1-low), tentA2: wA*low,
    tentB1: wB*(1-low), tentB2: wB*low,
    tentC1: wC*(1-low), tentC2: wC*low,
    tentD1: wD*(1-low), tentD2: wD*low,
    tentE1: wE*(1-low), tentE2: wE*low
  };
}
function pose(t){
  const w = Math.PI*2;
  const s = Math.sin(w*t), c = Math.cos(w*t), s2 = Math.sin(w*2*t), c2=Math.cos(w*2*t);
  const out = {};
  out.bell = {p:[0,0.022*s,0], r:[0.03*s, 0.045*Math.sin(w*t+0.4), 0.035*c]};
  const names = ["tentA","tentB","tentC","tentD","tentE"];
  names.forEach((n,i)=>{
    const ph = i*0.7;
    const a1 = 0.22*Math.sin(w*t+ph) + 0.08*Math.sin(w*2*t+ph);
    const a2 = 0.36*Math.sin(w*t+ph-0.8) + 0.14*Math.sin(w*2*t+ph-0.5);
    const curl = (i%2===0?1:-1);
    out[n+"1"] = {r:[0.10*curl*Math.sin(w*t+ph+0.5), 0.06*Math.cos(w*t+ph), a1]};
    out[n+"2"] = {r:[0.22*curl*Math.sin(w*2*t+ph), 0.10*Math.sin(w*t+ph), a2]};
  });
  return out;
}