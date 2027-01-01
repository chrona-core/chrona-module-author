import type { Database } from 'bun:sqlite';
import { AuthorError, object } from './contracts';
import type { MaterialFile } from './files';

export type Submission = {
  operation: 'stage' | 'deliver'; name: string; materialDigest: string; files: MaterialFile[];
  projectDigest?: string; project?: MaterialFile[];
};
type Owner = { moduleId: string; hash: string };
export type Health = { moduleId: string; module: string; configuredStatus: string; activeHash?: string;
  registration?: { state: string; keys?: Record<string, string[]> } };
type Call = (target: string, args: Record<string, unknown>) => Promise<unknown>;

const registrationKey = 'check';

function encode({path, bytes, executable}: MaterialFile) {
  return {path, base64: Buffer.from(bytes).toString('base64'), executable: Boolean(executable)};
}

export function submissions(db: Database, call: Call, health: () => Promise<Health[]>) {
  db.run('CREATE TABLE IF NOT EXISTS checks (owner TEXT, hash TEXT, callback TEXT NOT NULL, PRIMARY KEY(owner,hash))');
  async function register(owner: Owner, callbackId: string) {
    const mount = await call('module-callback.describe', {callbackId}) as Owner & {readOnly: boolean};
    if (mount.moduleId !== owner.moduleId || mount.hash !== owner.hash || mount.readOnly !== true)
      throw new AuthorError('forbidden', 'Mount your own read-only submission check for Author.');
    const {changes} = db.run('INSERT OR REPLACE INTO checks VALUES (?,?,?)', [owner.moduleId, owner.hash, callbackId]);
    if (changes !== 1) throw new AuthorError('failed', 'Submission check was not registered.');
    return {ok:true, registrationKey};
  }
  async function active() {
    const routes = [];
    for (const row of await health()) {
      const keys = row.registration?.keys?.['author.submission-set'];
      if (row.configuredStatus !== 'active' || !keys) continue;
      const saved = row.activeHash && db.query<{callback:string},[string,string]>(
        'SELECT callback FROM checks WHERE owner=? AND hash=?').get(row.moduleId,row.activeHash);
      if (keys.length !== 1 || keys[0] !== registrationKey || row.registration?.state !== 'ready' || !saved)
        throw new AuthorError('conflict', `${row.module}: submission check not ready`);
      routes.push({owner:row.moduleId, hash:row.activeHash, module:row.module, callbackId:saved.callback});
    }
    return routes.sort((a,b) => a.owner.localeCompare(b.owner));
  }
  async function check(input: Submission) {
    const routes = await active();
    if (!routes.length) return;
    const args = {...input, tested:input.operation==='deliver', files:input.files.map(encode), project:input.project?.map(encode)};
    const errors:string[] = [];
    let unknown = false;
    for (const route of routes) {
      try {
        const reply = object(await call('module-callback.invoke',{callbackId:route.callbackId,args}), ['ok','reason'], ['ok']);
        if (reply.ok === true && reply.reason === undefined) continue;
        if (reply.ok !== false || typeof reply.reason !== 'string' || !reply.reason.trim()) throw new Error('Invalid check result');
        errors.push(`${route.module}: ${reply.reason}`);
      } catch {
        unknown = true;
        errors.push(`${route.module}: submission check result unknown`);
      }
    }
    if (errors.length) throw new AuthorError(unknown ? 'failed':'invalid', errors.join('\n'));
    if (JSON.stringify(routes) !== JSON.stringify(await active()))
      throw new AuthorError('conflict','Submission checks changed during validation.');
  }
  return { register, check };
}
