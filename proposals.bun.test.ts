import { test, expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import { proposals } from './proposals';

test('[AUTHOR-026] save multiple applications in one turn, revise one and read historical text', () => {
  using db = new Database(':memory:');
  const p = proposals(db);
  const runs = ['first','edit'];
  const draft = {title:'账本',content:'周一开始'};
  const base = p.save('first', runs, draft);
  expect(p.save('first',runs,draft)).toEqual(base);
  const other = p.save('first',runs,{title:'书单',content:'按日期排序'});
  expect(p.list(runs).map(x=>x.title)).toEqual(['书单','账本']);
  const revision = {...base,...draft,content:'周日开始',feedback:'改为周日',changes:'周一 → 周日'};
  expect(() => p.save('outside',['outside'],revision)).toThrow('not found');
  const next = p.save('edit',runs,revision);
  expect(p.save('edit',runs,revision)).toEqual(next);
  expect(() => p.save('edit',runs,{...revision,content:'周六开始'})).toThrow('Another revision');
  const restored = proposals(db);
  expect(restored.read(base,runs).content).toBe('周一开始');
  expect(restored.review(runs)).toMatchObject({...next,content:'周日开始',feedback:'改为周日'});
  expect(restored.review(runs,other.id).content).toBe('按日期排序');
  expect(restored.list(['outside'])).toEqual([]);
});

test('[AUTHOR-026] project history is independent of proposals and scoped to the conversation', () => {
  using db = new Database(':memory:');
  const p = proposals(db);
  const original = {name:'ledger',path:'/work/ledger'};
  const renamed = {...original,name:'daily',release:'packages/v1',materialDigest:'a'.repeat(64)};
  p.record('first',original);
  p.record('later',renamed);
  expect(p.projects(['outside'])).toEqual([]);
  expect(p.projects(['first','later'])).toEqual([renamed,original]);
});
