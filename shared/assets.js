// Erlaubte externe Assets. Der Server (Node oder Cloudflare) leitet /ext/<pfad> nur hierhin weiter.
export const KHRONOS_COMMIT = 'e124e8d8d7330a5372bc2b4d00d39a4a9d7997ea';

export function externalAssetUrl(p) {
  // Automodell "Car Concept" (Khronos glTF Sample Assets, CC-BY 4.0)
  if (p === 'car.glb') return `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/${KHRONOS_COMMIT}/Models/CarConcept/glTF-Binary/CarConcept.glb`;
  // Poly-Haven-Texturen (CC0), 1k- oder 2k-JPGs
  const m = /^ph\/([a-z0-9_]+)\/([a-z0-9_]+_(1k|2k)\.jpg)$/.exec(p);
  if (m && m[2].startsWith(m[1] + '_')) return `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/${m[3]}/${m[1]}/${m[2]}`;
  return null;
}
