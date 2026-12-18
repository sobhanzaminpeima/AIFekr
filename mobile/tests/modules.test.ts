import {describe,expect,it} from 'vitest';
import {readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {categories,effectiveInterests,homePriority,interests,modules,rankForInterests,recommended,searchModules,webUrl} from '../src/modules';

const root=join(__dirname,'..','..');
const dashboard=join(root,'src','app','(dashboard)');

describe('module catalog',()=>{
 it('has unique ids, valid categories/interests and all three languages',()=>{
  const ids=modules.map(m=>m.id);
  expect(new Set(ids).size).toBe(ids.length);
  for(const m of modules){
   expect(categories).toContain(m.category);
   expect(m.interests.length).toBeGreaterThan(0);
   for(const i of m.interests)expect(interests).toContain(i);
   for(const lang of ['fa','en','tr'] as const){expect(m.name[lang].trim()).not.toBe('');expect(m.blurb[lang].trim()).not.toBe('');}
   expect(m.web.startsWith('/')).toBe(true);
  }
 });

 it('points every web path at a page that exists in the web app',()=>{
  // /industry and /fitness live outside the (dashboard) group.
  const exists=(path:string)=>{const clean=path.split('?')[0].replace(/^\//,'');const candidates=[join(dashboard,clean),join(dashboard,'(business)',clean),join(root,'src','app',clean)];return candidates.some(dir=>existsSync(join(dir,'page.tsx')))||/^industry\//.test(clean)&&existsSync(join(root,'src','app','industry','[slug]','page.tsx'))||/^assistants\//.test(clean)&&existsSync(join(dashboard,'assistants'));};
  const missing=modules.filter(m=>!exists(m.web)).map(m=>`${m.id} -> ${m.web}`);
  expect(missing).toEqual([]);
 });

 it('covers every top-level dashboard feature page',()=>{
  const ignore=new Set(['home','settings','checkout','payments','plans','create','organization','assistants','tools','image','gallery','music','complete-phone']);
  const groups=[...readdirSync(dashboard,{withFileTypes:true}).filter(d=>d.isDirectory()&&!d.name.startsWith('(')).map(d=>d.name),...readdirSync(join(dashboard,'(business)'),{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name)];
  const covered=new Set(modules.map(m=>m.web.split(/[/?]/)[1]));
  const uncovered=groups.filter(g=>!ignore.has(g)&&!covered.has(g));
  expect(uncovered).toEqual([]);
 });

 it('keeps the four Home priorities in order and resolvable',()=>{
  expect([...homePriority]).toEqual(['chat','live','voice-studio','image']);
  for(const id of homePriority)expect(modules.some(m=>m.id===id)).toBe(true);
 });
});

describe('searchModules',()=>{
 it('finds modules by Persian, English and keyword text',()=>{
  expect(searchModules('املاک','fa').map(m=>m.id)).toContain('real-estate');
  expect(searchModules('crm','fa').map(m=>m.id)).toContain('crm');
  expect(searchModules('voice studio','en').map(m=>m.id)).toContain('voice-studio');
  expect(searchModules('Instagram','tr').map(m=>m.id)).toContain('instagram');
 });
 it('normalises Arabic yeh/kaf so Persian keyboards still match',()=>{
  // "ي" (Arabic yeh) instead of Persian "ی" in "ویدیو".
  expect(searchModules('ويديو','fa').map(m=>m.id)).toContain('video');
 });
 it('returns everything for an empty query and nothing for nonsense',()=>{
  expect(searchModules('  ','en')).toHaveLength(modules.length);
  expect(searchModules('zzqqxx','en')).toEqual([]);
 });
});

describe('personalisation',()=>{
 it('reorders but never removes modules',()=>{
  const ranked=rankForInterests(['fitness']);
  expect(ranked).toHaveLength(modules.length);
  expect(ranked[0].interests).toContain('fitness');
 });
 it('recommends interest matches without repeating Home priorities',()=>{
  const rec=recommended(['student'],homePriority as readonly string[]);
  expect(rec.length).toBeGreaterThan(0);
  expect(rec.every(m=>m.interests.includes('student'))).toBe(true);
  expect(rec.some(m=>(homePriority as readonly string[]).includes(m.id))).toBe(false);
 });
 it('falls back to native modules when nothing is selected',()=>{
  expect(recommended([],[]).every(m=>m.native)).toBe(true);
 });
 it('seeds interests from the first-run purpose until the user saves a choice',()=>{
  expect(effectiveInterests(undefined,'realestate')).toEqual(['realestate']);
  expect(effectiveInterests([],'student')).toEqual([]);
  expect(effectiveInterests(undefined,undefined)).toEqual([]);
 });
});

describe('webUrl',()=>{
 it('builds site-relative URLs and rejects anything else',()=>{
  expect(webUrl('/seo','https://aifekr.com')).toBe('https://aifekr.com/seo');
  expect(()=>webUrl('https://evil.example','https://aifekr.com')).toThrow();
  expect(()=>webUrl('//evil.example','https://aifekr.com')).toThrow();
 });
});
