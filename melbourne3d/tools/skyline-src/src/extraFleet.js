// Traffic rig dimensions in metres, measured in each model's local axle frame.
// tail, head and plate are [lateral offset, height, longitudinal offset].
function coupe(name,l,w,h,z,track,r,tail,head,plate,paint){
  return {name,l,w,h,z,track,r:r[0],radius:r,wb:z[1]-z[0],tail,head,plate,paint};
}
export const extraFleet=[
 coupe('centenario',4.98,2.2,1.16,[-1.227,1.466],[.864,.86],[.355,.377],[.66,.69,2.35],[.68,.523,-2.14],[0,.49,2.391],0xe2b22b),
 coupe('katana',4.75,2.14,1.01,[-1.213,1.358],[.858,.88],[.295,.316],[.66,.665,1.955],[.672,.46,-2.03],[0,.486,2.031],0xd3351b),
 coupe('turbo',4.56,2.04,1.306,[-1.26,1.19],[.795,.806],[.34,.359],[.606,.78,2.097],[.68,.697,-1.82],[0,.476,2.24],0x225695), // GTA Melbourne: stands in for m8 (that model's licence forbids redistribution)
 coupe('turbo',4.56,2.04,1.306,[-1.26,1.19],[.795,.806],[.34,.359],[.606,.78,2.097],[.68,.697,-1.82],[0,.476,2.24],0xc3c3bf),
 coupe('rosso',4.74,2.115,1.128,[-1.162,1.493],[.85,.839],[.322,.357],[.759,.718,2.193],[.78,.497,-1.939],[0,.485,2.279],0x18181a), // GTA Melbourne: stands in for escalade (that model's licence forbids redistribution)
 coupe('rosso',4.74,2.115,1.128,[-1.162,1.493],[.85,.839],[.322,.357],[.759,.718,2.193],[.78,.497,-1.939],[0,.485,2.279],0xe50b05),
 coupe('katana',4.75,2.14,1.01,[-1.213,1.358],[.858,.88],[.295,.316],[.66,.665,1.955],[.672,.46,-2.03],[0,.486,2.031],0xe77219), // GTA Melbourne: stands in for supra (that model's licence forbids redistribution)
 coupe('turbo',4.56,2.04,1.306,[-1.26,1.19],[.795,.806],[.34,.359],[.606,.78,2.097],[.68,.697,-1.82],[0,.476,2.24],0xb4b8c2), // GTA Melbourne: stands in for gtr (that model's licence forbids redistribution)
 coupe('centenario',4.98,2.2,1.16,[-1.227,1.466],[.864,.86],[.355,.377],[.66,.69,2.35],[.68,.523,-2.14],[0,.49,2.391],0x20459c), // GTA Melbourne: stands in for skyline (that model's licence forbids redistribution)
 coupe('katana',4.75,2.14,1.01,[-1.213,1.358],[.858,.88],[.295,.316],[.66,.665,1.955],[.672,.46,-2.03],[0,.486,2.031],0x454750), // GTA Melbourne: stands in for furai (that model's licence forbids redistribution)
 coupe('rosso',4.74,2.115,1.128,[-1.162,1.493],[.85,.839],[.322,.357],[.759,.718,2.193],[.78,.497,-1.939],[0,.485,2.279],0xcae1cc), // GTA Melbourne: stands in for veneno (that model's licence forbids redistribution)
 ...['gray','blue','green','red'].map((color,i)=>{
   const blue=i===1,round=i===3;
   const spec=coupe(i?'zhiguli-'+color:'zhiguli',[4.13,4.38,4.24,4.24][i],1.81,1.43,
     [-1.399,1.072],[.704,.704],[.304,.304],blue?[.702,.658,2.019]:[.514,.595,2.049],
     round?[.597,.618,-1.989]:[.574,.615,-1.956],[0,blue?.677:.599,blue?2.032:2.033],0xaaa6a5);
   spec.map='zhiguli-'+color+(round?'.jpg':'.png');
   return spec;
 })
];
