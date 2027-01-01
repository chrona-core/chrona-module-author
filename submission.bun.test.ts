import {Database} from 'bun:sqlite';
import {expect,test} from 'bun:test';
import {submissions,type Submission,type Health} from './submission';

const input:Submission = {operation:'stage',name:'app',materialDigest:'a'.repeat(64),files:[{path:'app.bin',bytes:Buffer.from([0,255]),executable:true}]};
const owner = {moduleId:'gate',hash:'b'.repeat(64)};
const row:Health = {module:'gate',moduleId:'gate',configuredStatus:'active',activeHash:owner.hash,registration:{state:'ready',keys:{'author.submission-set':['check']}}};

test('[AUTHOR-029] no extension, unready, wrong identity, replacement and pause',async()=>{
  using db = new Database(':memory:');
  let rows:Health[] = [];
  const invoked:unknown[]=[];
  const registry = submissions(db,async (target,args)=>{
    if(target==='module-callback.describe') return {...owner,readOnly:args.callbackId!=='writable'};
    invoked.push(args.callbackId);return {ok:true};
  },async()=>rows);
  await registry.check(input);
  rows=[row];
  await expect(registry.check(input)).rejects.toThrow('not ready');
  await expect(registry.register({...owner,moduleId:'other'},'one')).rejects.toThrow('own');
  await expect(registry.register({...owner,hash:'old'},'one')).rejects.toThrow('own');
  await expect(registry.register(owner,'writable')).rejects.toThrow('own');
  expect(db.query('SELECT * FROM checks').all()).toEqual([]);
  for(const id of ['one','one','two']) {
    expect(await registry.register(owner,id)).toEqual({ok:true,registrationKey:'check'});
  }
  expect(db.query('SELECT * FROM checks').all()).toEqual([{owner:owner.moduleId,hash:owner.hash,callback:'two'}]);
  await registry.check(input);
  rows=[{...row,configuredStatus:'paused'}];await registry.check(input);
  rows=[{...row,activeHash:'new'}];await expect(registry.check(input)).rejects.toThrow('not ready');
  rows=[{...row,moduleId:'replacement'}];await expect(registry.check(input)).rejects.toThrow('not ready');
  expect(invoked).toEqual(['two']);
});

test('[AUTHOR-029] no receipt when the registration write is rejected',async()=>{
  using db = new Database(':memory:');
  const registry = submissions(db,async()=>({...owner,readOnly:true}),async()=>[row]);
  db.run('CREATE TRIGGER skip BEFORE INSERT ON checks BEGIN SELECT RAISE(IGNORE); END');
  await expect(registry.register(owner,'one')).rejects.toThrow('not registered');
  db.run('PRAGMA query_only = ON');
  await expect(registry.register(owner,'one')).rejects.toThrow('readonly');
  await expect(registry.check(input)).rejects.toThrow('not ready');
});

test('[AUTHOR-029] exact file bytes, rejection, lost response and invalid result never replay',async()=>{
  using db = new Database(':memory:');
  const invoked:unknown[]=[];
  let rows=[row];
  const registry = submissions(db,async(target,request)=>{
    if(target==='module-callback.describe') return {...owner,readOnly:true};
    invoked.push(request.args);
    switch(invoked.length){case 1:return {ok:false,reason:'missing test'};case 2:throw Error('disconnect');case 3:return {};default: rows=[];return {ok:true};}
  },async()=>rows);
  await registry.register(owner,'one');
  for(const error of ['missing test','unknown','unknown','changed']) await expect(registry.check(input)).rejects.toThrow(error);
  expect(invoked).toHaveLength(4);
  expect(invoked[0]).toMatchObject({tested:false,files:[{path:'app.bin',base64:'AP8=',executable:true}]});
});
