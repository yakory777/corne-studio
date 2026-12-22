import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { names as fxNames } from '../app/renderer/js/builtin.js';
import { hsv } from '../app/renderer/js/effects.js';
const source = readFileSync('app/renderer/js/app.js','utf8');
const block = (start,end) => {
  const pos=source.indexOf(start), last=source.indexOf(end,pos);
  assert.ok(pos>=0 && last>pos);
  return source.slice(pos,last);
};
const buttons=fxNames.map((_,i)=>({dataset:{efs:String(i)},setAttribute(k,v){this[k]=v}}));
const statusNode={};
const document={
  querySelector:q=>q==='#splitStatus' ? statusNode : q==='[data-efs]' ? buttons[0] : {style:{},classList:{toggle(){}}},
  querySelectorAll:q=>q==='[data-efs]' ? buttons : []
};
let calls=[],errors=[];
const ctx={document,fxNames,hsv,palette:null,state:{info:{}},demo:null,requireLink:()=>true,
  link:{connected:true,request:async c=>{calls.push(c);return 'OK RGB'},write:()=>{}},
  toast:m=>errors.push(m),stopStream(){},sideName:x=>x};
runInNewContext([source.match(/^const \$\$? = .*$/gm).join('\n'),
  block('function setConnected(', 'let infoTimer'),
  block('async function rgbCmd(', '/* ================= экран')].join('\n'),ctx);
ctx.renderInfo();
assert.ok(buttons.every(b=>b.disabled));
ctx.state.info={fw:'0.3.0',side:'left'};
ctx.renderInfo();
assert.equal(buttons.filter(b=>!b.disabled).length,4);
await ctx.rgbCmd('EFS 4');
assert.equal(calls.length,0);
await ctx.rgbCmd('EFS 3');
assert.deepEqual(calls,['RGB EFS 3']);
ctx.state.info={fw:'0.5.0',fx_count:'24',fx:'23',fx_h:'0',fx_s:'100',fx_b:'30'};
ctx.renderInfo();
assert.ok(buttons.every(b=>!b.disabled));
assert.equal(buttons[23]['aria-pressed'],'true');
Object.assign(ctx.state.info,{side:'left',rgb:'1',peer_rgb:'1',split_rgb:'1',peer_led:'1'});
ctx.renderInfo();
assert.match(statusNode.textContent,/Правая · кадр передан/);
Object.assign(ctx.state.info,{tx_ack:'12',tx_err:'0'});
ctx.renderInfo();
assert.match(statusNode.textContent,/подтверждений 12/);
ctx.state.info.tx_err='13';
ctx.renderInfo();
assert.match(statusNode.textContent,/ошибка BLE 13/);
ctx.state.info.peer_led='3';
ctx.renderInfo();
assert.match(statusNode.textContent,/ошибка включения питания/);
Object.assign(ctx.state.info,{host_led:'1',peer_rgb:'0',peer_led:'-1',tx_err:'-128'});
ctx.renderInfo();
assert.match(statusNode.textContent,/Правая · служба RGB недоступна по BLE .*128/);
Object.assign(ctx.state.info,{peer_rgb:'1',peer_led:'1',rgb_ack:'34',tx_err:'0'});
ctx.renderInfo();
assert.match(statusNode.textContent,/подтверждено кадров 34/);
await ctx.rgbCmd('EFS 23');
assert.equal(calls.at(-1),'RGB EFS 23');
ctx.link.request=async()=>{throw Error('ERR RGB failed')};
await ctx.rgbCmd('ON');
assert.match(errors.at(-1),/RGB ON.*0\.5\.0.*ERR RGB failed/);
console.log('PASS: renderInfo, old and new firmware, RGB command guard and error reporting');
