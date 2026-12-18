import * as T from "three";

// Shaded in object space so the weave travels with the airframe.
export function finish(root, engine, rotors) {
  const palette = {
    "Carbon twill": ["#364353", 0.44, 0.39],
    Graphite: ["#304055", 0.47, 0.34],
    "Soft rubber": ["#192433", 0.06, 0.73],
    "Machined aluminium": ["#bbc9d8", 0.81, 0.31],
    Composite: ["#26394a", 0.21, 0.46],
    "Copper windings": ["#c66832", 0.68, 0.31],
    "Anodized orange": ["#f45b1e", 0.36, 0.32],
    ENIG: ["#e7ab52", 0.64, 0.29],
    "Solder resist": ["#12615c", 0.18, 0.42],
    Ceramic: ["#e1e8ea", 0.13, 0.37],
  };
  root.traverse((o) => {
    if (!o.material) return;
    const m = o.material,
      values = palette[m.name];
    if (values) {
      m.color.set(values[0]);
      m.metalness = values[1];
      m.roughness = values[2];
    }
    if (m.name === "Carbon twill") {
      m.customProgramCacheKey = () => "woven-carbon";
      m.onBeforeCompile = (s) => {
        s.vertexShader =
          "varying vec3 grain;\n" +
          s.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\n grain=position;",
          );
        s.fragmentShader =
          "varying vec3 grain;\n" +
          s.fragmentShader.replace(
            "#include <color_fragment>",
            `#include <color_fragment>
 vec2 uvTw=vec2(grain.x+grain.z,grain.x-grain.z+grain.y)*83.;
 float fadeTw=1.-smoothstep(.22,.95,length(fwidth(uvTw)));
 float strand=sin(uvTw.x*3.14159)*cos(uvTw.y*3.14159);
 diffuseColor.rgb *= 1.+fadeTw*.32*strand;`,
          );
      };
    }
  });
  new T.TextureLoader().load("field.jpg", (v) => {
    v.colorSpace = T.SRGBColorSpace;
    v.mapping = T.EquirectangularReflectionMapping;
    engine.scene.environment = v;
    engine.scene.environmentIntensity = 0.72;
    engine.requestRender();
  });
  const key = new T.DirectionalLight(0xffe1c5, 2.1);
  key.position.set(-4, 5, 4);
  engine.scene.add(key);
  engine.hemi.intensity = 2.5;
  const rims = [];
  for (let i = 0; i < 8; i += 2) {
    const rotor = rotors[i],
      disk = new T.Mesh(
        new T.RingGeometry(0.12, 1.08, 80),
        new T.MeshBasicMaterial({
          color: 0xb3ccdb,
          transparent: true,
          opacity: 0.1,
          side: 2,
          depthWrite: false,
        }),
      );
    disk.rotation.x = -Math.PI / 2;
    disk.position.copy(rotor.position);
    disk.position.y += 0.44;
    rotor.parent.add(disk);
    rims.push(disk);
  }
  for (const o of rotors) {
    o.material.transparent = true;
    o.material.depthWrite = false;
  }
  return (v) => {
    for (const m of rims) m.material.opacity = v * 0.095;
    for (const m of rotors) m.material.opacity = 1 - 0.66 * v;
  };
}
