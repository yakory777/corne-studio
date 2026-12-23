// Target HID host is independent of the OS on which Studio is running.
let target='windows';
export function hostPlatform() {
  const p=globalThis.window?.cs?.platform || globalThis.navigator?.platform || '';
  return /darwin|mac/i.test(p)?'macos':'windows';
}
export function setTargetPlatform(value) {
  target=value==='macos'||value==='windows'?value:hostPlatform();
  return target;
}
export const getTargetPlatform=()=>target;
export const isMac=()=>target==='macos';
export function formatShortcut(s, os=target) {
  return os==='macos'?String(s).replace(/\b(?:Win|GUI|AltGr|Alt)\b/g,m=>m==='Win'||m==='GUI'?'⌘ Cmd':'⌥ Option'):String(s);
}
export function canonicalCombo(s) {
  const aliases={ctrl:'Ctrl',control:'Ctrl','⌃':'Ctrl',win:'Win',gui:'Win',cmd:'Win',command:'Win','⌘':'Win',shift:'Shift','⇧':'Shift',alt:'Alt',option:'Alt',opt:'Alt','⌥':'Alt',altgr:'Alt'};
  const mods=new Set(String(s).split('+').map(v=>aliases[v.trim().toLowerCase()]));
  return ['Ctrl','Win','Shift','Alt'].filter(v=>mods.has(v)).join('+');
}
export const MAC_SHORTCUTS=[
  'LG(C)','LG(V)','LG(X)','LG(Z)','LG(LS(Z))','LG(S)','LG(LS(S))','LG(A)','LG(F)','LG(N)','LG(O)','LG(P)','LG(W)','LG(T)','LG(LS(T))',
  'LG(SPACE)','LG(TAB)','LG(GRAVE)','LG(Q)','LG(H)','LG(M)','LG(COMMA)','LG(LS(N3))','LG(LS(N4))','LG(LS(N5))',
  'LG(LA(ESC))','LC(LG(Q))','LC(UP)','LC(DOWN)','LG(LS(G))','LG(BSPC)','LG(LS(N))','LG(LEFT)','LG(RIGHT)','LA(LEFT)','LA(RIGHT)','LA(BSPC)',
  'LG(LS(P))','LG(LS(F))','LG(LS(E))','LG(FSLH)','LA(LS(F))'
];
