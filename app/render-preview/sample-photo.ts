import sharp from "sharp";

/**
 * A stand-in for a user's photo on /render-preview: a drawn, wide team scene
 * (a window, a table, three figures), so the frames can be judged without a
 * real person's picture in the repo. Drawn off-centre on purpose: the crop
 * must find the figures, not the middle of the frame.
 */
export async function samplePhoto(): Promise<Buffer> {
  const figure = (x: number, shirt: string) => `
    <circle cx="${x}" cy="520" r="62" fill="#E8B894"/>
    <path d="M${x - 120} 900 Q${x - 110} 640 ${x} 630 Q${x + 110} 640 ${x + 120} 900 Z" fill="${shirt}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
    <defs><linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3E3CF"/><stop offset="1" stop-color="#D9B99A"/></linearGradient>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9CC7E8"/><stop offset="1" stop-color="#E6F1F8"/></linearGradient></defs>
    <rect width="1600" height="1100" fill="url(#wall)"/>
    <rect x="80" y="120" width="460" height="520" rx="10" fill="url(#sky)" stroke="#8A6A4E" stroke-width="18"/>
    <line x1="310" y1="120" x2="310" y2="640" stroke="#8A6A4E" stroke-width="12"/>
    <rect x="1240" y="180" width="220" height="300" rx="8" fill="#5E8C61"/><rect x="1270" y="210" width="160" height="240" fill="#CFE3C8"/>
    ${figure(760, "#2F5D8A")}${figure(1010, "#B5523B")}${figure(1250, "#3E7A5E")}
    <rect x="560" y="840" width="900" height="70" rx="12" fill="#6B4A33"/><rect x="600" y="910" width="30" height="190" fill="#5A3D2A"/><rect x="1390" y="910" width="30" height="190" fill="#5A3D2A"/>
    <rect x="840" y="760" width="240" height="90" rx="8" fill="#2B2B2B"/><rect x="820" y="840" width="280" height="14" rx="6" fill="#444"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}
