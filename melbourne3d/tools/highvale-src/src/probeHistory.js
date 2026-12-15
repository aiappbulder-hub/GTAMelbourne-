// All materials in this WebGL world see the same pair of complete captures.
// A third cube is write-only until the last face and its mip chain are ready.
const history={priorEnvironment:{value:null},environmentMix:{value:1}}

export function publishHistory(previous,weight){
  history.priorEnvironment.value=previous
  history.environmentMix.value=weight
}

export function bindHistory(shader){
  Object.assign(shader.uniforms,history)
  shader.fragmentShader=`
    uniform samplerCube priorEnvironment;
    uniform float environmentMix;
    vec3 probeRadiance(samplerCube currentMap,vec3 direction,float level){
      vec3 current=textureLod(currentMap,direction,level).rgb;
      if(environmentMix>=1.)return current;
      vec3 prior=textureLod(priorEnvironment,direction,level).rgb;
      return mix(prior,current,environmentMix);
    }
  `+shader.fragmentShader
}
