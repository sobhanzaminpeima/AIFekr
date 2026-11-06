import {describe,expect,it} from 'vitest';
import {formatNumber} from '../src/format';
import {planLabel} from '../src/plans';

describe('formatNumber',()=>{
 it('uses Persian digits and separator for fa',()=>{
  expect(formatNumber('fa',1000325)).toBe('۱٬۰۰۰٬۳۲۵');
  expect(formatNumber('fa',0)).toBe('۰');
  expect(formatNumber('fa',-2.5)).toBe('-۲٫۵');
 });
 it('keeps Latin digits for en and tr',()=>{
  expect(formatNumber('en',1000325)).toBe('1,000,325');
  expect(formatNumber('tr',1000325)).toBe('1.000.325');
  expect(formatNumber('en',12.75)).toBe('12.75');
 });
 it('never prints NaN',()=>{expect(formatNumber('fa',Number.NaN)).toBe('—');});
});

describe('planLabel',()=>{
 it('maps plan codes to names instead of raw codes',()=>{
  expect(planLabel('STUDENT_QUARTERLY','fa')).toBe('دانشجویی ۳ ماهه');
  expect(planLabel('PRO_USD','en')).toBe('Pro');
  expect(planLabel('FREE','tr')).toBe('Ücretsiz');
 });
 it('turns unknown codes into readable words',()=>{
  expect(planLabel('ENTERPRISE_GOLD','en')).toBe('Enterprise Gold');
  expect(planLabel('ENTERPRISE_GOLD','fa')).not.toContain('_');
 });
});
