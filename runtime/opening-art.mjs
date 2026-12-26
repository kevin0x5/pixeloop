// Self-contained illustrations for an otherwise text-only opening. The SVG
// never incorporates the prompt; editors can move or replace it like any image.
const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');

function coffee() {
  return `<defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#79b3ad"/><stop offset=".61" stop-color="#ffdeb1"/></linearGradient>
    <linearGradient id="porcelain"><stop stop-color="#ccab86"/><stop offset=".26" stop-color="#fff2d8"/><stop offset=".62" stop-color="#f7e3be"/><stop offset="1" stop-color="#bc9877"/></linearGradient>
    <clipPath id="window"><path d="M65 460V262a235 235 0 1 1 470 0v198Z"/></clipPath>
  </defs>
  <g clip-path="url(#window)">
    <path fill="url(#sky)" d="M60 16h480v450H60z"/>
    <circle cx="388" cy="159" r="79" fill="#ffedbe"/>
    <path fill="#83a79b" d="M40 268L179 143l80 79 103-41 87 86 66-70 52 47v240H40Z"/>
    <path fill="#437c74" d="M14 284l160-60 190 110 145-106 91 46v200H14Z"/>
    <path fill="#204943" d="M11 291q109-11 236 65 156 78 301-63v180H11Z"/>
    ${repeat(16,i=>`<path fill="#193d38" d="M${58+i*33} 451v-${80+Math.round(45*Math.cos(i*.4))}l-18 62h36l-18-62"/>`)}
  </g>
  <ellipse cx="300" cy="474" rx="280" ry="60" fill="#71422d"/>
  <ellipse cx="300" cy="460" rx="280" ry="56" fill="#bc7042"/>
  <ellipse cx="311" cy="451" rx="193" ry="40" fill="#512f24"/>
  <ellipse cx="288" cy="441" rx="183" ry="38" fill="#fcdeb2"/>
  <path d="M383 330q104-29 75 42-15 39-84 36" fill="none" stroke="#ebc896" stroke-width="22"/>
  <path fill="url(#porcelain)" d="M167 317h241l-19 92c-9 59-189 59-200 0Z"/>
  <ellipse cx="287" cy="317" rx="121" ry="25" fill="#fff3da"/>
  <ellipse cx="287" cy="321" rx="106" ry="17" fill="#743822"/>
  <path d="M287 255v68" stroke="#56261a" stroke-width="5"/>
  <ellipse cx="287" cy="323" rx="22" ry="4" fill="none" stroke="#e7af70" stroke-width="2"/>
  <path d="M149 144h276l-84 123H233Z" fill="#b35131"/>
  ${repeat(9,i=>`<path d="M${166+i*30} 153l${(4-i)*18} 108" fill="none" stroke="#fbb476" stroke-width="6"/>`)}
  <ellipse cx="287" cy="144" rx="139" ry="25" fill="#fff3da"/>
  <ellipse cx="287" cy="145" rx="117" ry="16" fill="#543126"/>
  <path d="M217 267h140" stroke="#803d27" stroke-width="13" stroke-linecap="round"/>
  <path d="M254 119c-21-39 23-39 2-75m42 76c-17-22 20-41 5-57m37 48q-9-14 5-25" fill="none" stroke="#fff8de" stroke-linecap="round" stroke-width="6"/>
  ${[[-28,121,498],[21,180,525],[44,470,469]].map(([r,x,y])=>`<g transform="translate(${x} ${y}) rotate(${r})"><ellipse rx="28" ry="16" fill="#46251c"/><path d="M-24 0Q-14-7 0 0T24 0" fill="none" stroke="#cf8352" stroke-width="3"/></g>`).join('')}`;
}

function vinyl() {
  return `<defs><linearGradient id="vinyl"><stop stop-color="#14202d"/><stop offset=".55" stop-color="#394658"/><stop offset="1" stop-color="#101929"/></linearGradient></defs>
  <rect x="32" y="54" width="536" height="492" rx="40" fill="#ac4330"/>
  <rect x="32" y="38" width="536" height="485" rx="40" fill="#ef8052"/>
  <circle cx="266" cy="271" r="209" fill="url(#vinyl)" stroke="#111f30" stroke-width="6"/>
  ${repeat(26,i=>`<circle cx="266" cy="271" r="${83+i*4.7}" fill="none" stroke="#a2bed7" stroke-opacity="${i%5===0?.4:.13}" stroke-width="1.8"/>`)}
  <path d="M266 271L108 146a202 202 0 0 1 97-67L327 463a202 202 0 0 1-110-1Z" fill="#fffdd7" opacity=".1"/>
  <circle cx="266" cy="271" r="75" fill="#fcd38c"/><path d="M191 271a75 75 0 0 1 150 0" fill="#e75342"/>
  <circle cx="266" cy="271" r="10" fill="#192d37"/>
  <g stroke="#1b2c37" stroke-width="8"><circle cx="504" cy="112" r="34" fill="#ffe9be"/>
  <path d="M504 112v177l-97 80" fill="none" stroke-width="24"/><path d="M504 112v177l-97 80" fill="none" stroke="#fff4d7" stroke-width="13"/>
  <rect x="378" y="350" width="66" height="30" rx="6" fill="#70bfaa" transform="rotate(-40 411 365)"/>
  <circle cx="506" cy="461" r="22" fill="#ffdfac"/></g>`;
}

function telescope() {
  return `<defs><linearGradient id="night" x2="0" y2="1"><stop stop-color="#101339"/><stop offset=".6" stop-color="#484683"/><stop offset="1" stop-color="#fe9477"/></linearGradient></defs>
  <circle cx="300" cy="300" r="286" fill="url(#night)"/>
  ${repeat(66,i=>`<circle cx="${300+Math.round(Math.cos(i*2.4)*Math.sqrt(i)*33)}" cy="${300+Math.round(Math.sin(i*2.4)*Math.sqrt(i)*33)}" r="${i%7?1.6:3.3}" fill="#ffe4ae"/>`)}
  <path d="M161 102a73 73 0 1 0 93 95 73 73 0 0 1-93-95" fill="#ffdf91"/>
  <g stroke="#f2c7a0" stroke-width="13" stroke-linecap="round" fill="none">
    <path d="M300 320L201 520M300 320l99 200M300 320v239"/></g>
  <g transform="rotate(-35 300 285)">
    <path d="M113 272h127v26H113z" fill="#16203a"/><rect x="174" y="243" width="306" height="84" rx="20" fill="#81d6d2"/>
    <path d="M174 282h306v26H174z" fill="#4399aa"/>
    <rect x="452" y="226" width="42" height="118" rx="9" fill="#fbb684"/>
    <rect x="263" y="236" width="39" height="98" rx="8" fill="#1b2a43"/>
  </g>
  <circle cx="300" cy="320" r="36" fill="#1d2748"/><circle cx="300" cy="320" r="20" fill="#f8bf89"/>`;
}

const motifs = [
  [/咖啡|手冲|浓缩意式|\b(?:coffee|espresso|pour[- ]over)\b/i, 'coffee', '手冲咖啡', 'linen', coffee],
  [/黑胶|音乐节|唱片|爵士乐|\b(?:vinyl|music festival|jazz)\b/i, 'vinyl', '黑胶唱机', 'gallery', vinyl],
  [/天文|观星|望远镜|星空|\b(?:stargazing|astronomy|telescope|star party)\b/i, 'telescope', '星空观测', 'cinema35', telescope],
];

export function openingIllustration({creative, director, scenes}) {
  const first = scenes[0];
  if (!['brand','story'].includes(director.topic) || first.layout !== 'title' || first.asset ||
      [...first.title].length > 14 || (first.lines?.[0]?.length ?? 0) > 22) return;
  if (/纯文字|只用文字|仅文字|不要|无图|不使用|不需要|text[- ]only|without |no (?:image|art|graphic)/i.test(creative.brief)) return;
  const subject = `${director.hero} ${first.lines?.[0] ?? ''}`;
  const motif = motifs.find(([pattern]) => pattern.test(subject));
  return drawMotif(motif);
}

// A template can reference a built-in illustration by name. The file path
// and SVG are always constructed locally from the corresponding motif.
const motifByPath = new Map(motifs.map(motif=>[`assets/opening-${motif[1]}.svg`,motif]));
export const isOpeningIllustration = path => motifByPath.has(path);
export const restoreIllustration = path => drawMotif(motifByPath.get(path));

function drawMotif(motif) {
  if (!motif) return;
  const [, id, label, style, draw] = motif;
  return { style, path:`assets/opening-${id}.svg`, name:`${label}插画.svg`,
    svg:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">${draw()}</svg>` };
}
