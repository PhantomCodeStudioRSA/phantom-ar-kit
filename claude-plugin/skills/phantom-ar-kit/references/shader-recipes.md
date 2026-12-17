# Shader recipes for camera effects

Every recipe is a fragment body for `fx.material({fragmentShader})`. The variables `vUv`, `sampleCamera()`, `screenToVideo()`, `uTime` and `uResolution` are already available. Add `${glsl.NOISE}` for `snoise(vec2|vec3)`, and `${glsl.PALETTE}` plus a `uPalette` (4 x THREE.Color) uniform for `paletteAt(t)`.

## Mirror split
```glsl
float onMirror = step(vUv.x, 0.5);
vec2 src = onMirror > 0.5 ? vec2(1.0 - vUv.x, vUv.y) : vUv;
gl_FragColor = sampleCamera(src);
```

## Ripple height field (gradient = refraction offset)
Sum `sin((d - age*speed)*freq) * exp(-age*decay) * smoothstep(front+0.02, front-0.05, d)` over the ripple sources. Sample the field at p, p+dx and p+dy, then offset the camera uv by the gradient times the amount. Add a `length(grad)` term as a crest highlight. See `src/effects/mirror-ripple`.

## Feedback / trails (ping-pong)
```js
const pp = fx.createPingPong(0.5, {type: THREE.HalfFloatType})
fx.onFrame(() => {
  mat.uniforms.tPrev.value = pp.read.texture
  fx.renderPass(mat, pp.write)
  pp.swap()
  outMat.uniforms.tState.value = pp.read.texture
})
```
In the shader, use `mix(sampleCamera(vUv), texture2D(tPrev, vUv - drift), keep)`.

## Cheap optical flow (Lucas-Kanade, 3x3)
Keep the previous frame's luminance in a target. For each tap, compute the spatial gradient (Ix, Iy) and the temporal difference It. Solve the 2x2 system for the flow. See `src/effects/liquid-smear` (FLOW pass). Use the flow to advect feedback buffers, which gives melts, datamosh, trails and paint smears.

## Segmentation-masked effects
```glsl
vec2 v = screenToVideo(vUv);
float person = smoothstep(0.35, 0.65, texture2D(tMask, v).r);
gl_FragColor = vec4(mix(sampleCamera(vUv).rgb, effect, person), 1.0);
```
Update the uniform every frame with `uniforms.tMask.value = mp.maskTexture`. Soften the 256 px mask with a 5-tap blur, and dilate it with `max()` taps for effects that should leak past the silhouette.

## Keep real lighting under a texture
`col = tex * mix(1.0, 0.35 + lum * 1.6, shade)`, where `lum` is the camera's luminance.

## Glitch / RGB split
```glsl
float n = step(0.97, fract(sin(floor(vUv.y * 40.0) + floor(uTime * 12.0)) * 43758.5));
vec2 o = vec2(n * 0.03, 0.0);
gl_FragColor = vec4(sampleCamera(vUv + o).r, sampleCamera(vUv).g, sampleCamera(vUv - o).b, 1.0);
```

## Liquid chrome on 3D meshes
Use MeshPhysicalMaterial (metalness 1, roughness about 0.05, iridescence) with an environment from `createEnvironment(renderer, 'brand')`. Patch it with `onBeforeCompile`: add noise displacement along the normal in `begin_vertex`, add normal wobble after `normal_fragment_maps`, and for skin-toned chrome mix in `sampleCamera(gl_FragCoord.xy / uResolution + normal.xy * k)` before `opaque_fragment`. See `src/effects/face-material`.

## Colour spaces (a common bug)
Full-screen camera shaders output the camera's sRGB values directly, so pass colours with `rawColor(hex)` or `hexToRgb(hex)`. A plain `new THREE.Color(hex)` is linear and will look too dark. Inside three.js lit materials, convert camera samples with `pow(c, vec3(2.2))` before mixing them with lighting, or the result looks washed out.

## Matching a reference
Put clean footage in `public/test-media/`, run the demo with `?sim=/test-media/clip.mp4` under `npm run dev` (it uses real MediaPipe tracking), screenshot it headlessly, and compare side by side with reference frames. Adjust one group of settings at a time (colour, then shape, then motion).

## Performance
- Render heavy passes at 0.5 scale. Use HalfFloat targets for flow and state.
- Keep sample loops at 12 or fewer iterations and avoid dependent loops on budget Android phones.
- Run MediaPipe at 20 to 30 fps. Running hands and segmentation together halves each one's rate.
