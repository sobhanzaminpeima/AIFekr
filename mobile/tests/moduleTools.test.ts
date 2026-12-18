import {describe,expect,it} from 'vitest';
import {tradePlanCheck} from '../src/trade';
import {modules,presetPrompts} from '../src/modules';

describe('tradePlanCheck',()=>{
 it('accepts a valid long plan and computes reward:risk',()=>{expect(tradePlanCheck('buy',100,95,110)).toEqual({ok:true,rr:2});});
 it('accepts a valid short plan',()=>{expect(tradePlanCheck('sell',100,105,90)).toEqual({ok:true,rr:2});});
 it('rejects a stop on the wrong side',()=>{expect(tradePlanCheck('buy',100,105,110).ok).toBe(false);});
 it('rejects non-positive or missing numbers',()=>{expect(tradePlanCheck('buy',NaN,95,110).ok).toBe(false);expect(tradePlanCheck('buy',0,0,1).ok).toBe(false);});
});

describe('mobile coverage of web modules',()=>{
 it('every preset module has a prompt in all three languages',()=>{
  for(const def of modules.filter(d=>d.native==='preset')){const p=presetPrompts[def.id];expect(p,def.id).toBeTruthy();expect(p.fa&&p.en&&p.tr).toBeTruthy();}
 });
 it('paper trading is in the catalog as a native tool',()=>{expect(modules.find(d=>d.id==='trade')?.native).toBe('tool:trade');});
});

describe('no web-only modules left',()=>{
 it('every catalog module has a native target',()=>{expect(modules.filter(d=>!d.native).map(d=>d.id)).toEqual([]);});
});
