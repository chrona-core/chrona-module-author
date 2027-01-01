import { test, expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import {projectHistory} from './projects';

test('[AUTHOR-026] project history is independent of proposals and scoped to the conversation', () => {
  using db = new Database(':memory:');
  const p = projectHistory(db);
  const original = {name:'ledger',path:'/work/ledger'};
  const renamed = {...original,name:'daily',release:'packages/v1',materialDigest:'a'.repeat(64)};
  p.record('first',original);
  p.record('later',renamed);
  expect(p.projects(['outside'])).toEqual([]);
  expect(p.projects(['first','later'])).toEqual([renamed,original]);
  db.run(`CREATE TABLE proposals(id,version,run,title,content,changes,feedback)`);
  db.run(`INSERT INTO proposals VALUES ('old',1,'first','Old','original','',''),('old',2,'later','New','updated','edit','ok')`);
  const ref = {id:'old',version:1};
  expect(p.history(['outside'],ref)).toEqual({projects:[],items:[]});
  expect(p.history(['first','later'])).toEqual({projects:[renamed,original],items:[{id:'old',version:2,title:'New'}]});
  expect(p.history(['first','later'],ref)).toMatchObject({draft:{...ref,content:'original'}});
});
