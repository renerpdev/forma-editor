import type { CanvasSettings } from './canvasSettings';

// Linear-RGB matrices at severities 0.6 and 1 from Machado, Oliveira & Fernandes (2009), doi:10.1109/TVCG.2009.113.
const matrices = {
  protanomaly: [0.38545, 0.769005, -0.154455, 0.100526, 0.829802, 0.069673, -0.007442, -0.02219, 1.029632],
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranomaly: [0.498864, 0.674741, -0.173604, 0.205199, 0.754872, 0.039929, -0.011131, 0.030969, 0.980162],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanomaly: [1.104996, -0.046633, -0.058363, -0.032137, 0.971635, 0.060503, 0.001336, 0.317922, 0.680742],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

export function visionFilter(id: string, vision: CanvasSettings['vision'], xray: boolean) {
  let effect = '';
  if (vision === 'blur') effect = 'blur(2px)';
  else if (vision === 'achromatopsia') effect = 'grayscale(1)';
  else if (vision === 'achromatomaly') effect = 'grayscale(.65)';
  else if (vision !== 'none') effect = 'url(#' + id + ')';
  if (xray) effect += ' grayscale(1)';
  return effect.trim() || 'none';
}

export function CanvasVision({ id, vision }: { id: string; vision: CanvasSettings['vision'] }) {
  if (!Object.hasOwn(matrices, vision)) return null;
  const m = matrices[vision as keyof typeof matrices];
  const values = [m[0],m[1],m[2],0,0, m[3],m[4],m[5],0,0, m[6],m[7],m[8],0,0, 0,0,0,1,0].join(' ');
  return <svg className="canvas-filter-definitions" width="0" height="0" aria-hidden="true" focusable="false">
    <defs><filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="linearRGB">
      <feColorMatrix type="matrix" values={values} />
    </filter></defs>
  </svg>;
}
