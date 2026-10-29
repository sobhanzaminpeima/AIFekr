import {describe,expect,it} from 'vitest';
import {estimatedSeconds,voiceCredits} from '../src/voice';
describe('voice studio estimate',()=>{
 it('matches the server formula for Persian and English text',()=>{
  expect(estimatedSeconds('سلام دنیا',"fa")).toBeCloseTo(Math.max(1,2*60/95,9/9));
  expect(estimatedSeconds('one two three four five six',"en")).toBeCloseTo(Math.max(1,6*60/110,27/12));
 });
 it('rounds up to whole billing intervals',()=>{
  expect(voiceCredits(1,{creditsPerInterval:5,billingInterval:10})).toBe(5);
  expect(voiceCredits(10.1,{creditsPerInterval:5,billingInterval:10})).toBe(10);
  expect(voiceCredits(0,{creditsPerInterval:5,billingInterval:10})).toBe(0);
 });
});
