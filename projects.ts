import type { Database } from 'bun:sqlite';
type Project = { name: string; path: string; release?: string; materialDigest?: string };
export function projectHistory(db: Database) {
  db.run('CREATE TABLE IF NOT EXISTS project_events (run TEXT NOT NULL, detail TEXT NOT NULL)');
  function record(run: string, project: Project) {
    db.run('INSERT INTO project_events VALUES (?,?)', [run, JSON.stringify(project)]);
  }
  function projects(runs: string[]): Project[] {
    return db.query<{ detail: string }, [string]>(`SELECT detail FROM project_events
      WHERE run IN (SELECT value FROM json_each(?)) ORDER BY rowid DESC`).all(JSON.stringify(runs)).map(row => JSON.parse(row.detail));
  }
  // Pre-split installations stored project events and proposals in this same resource.
  function history(runs: string[], ref?: {id:string; version:number}) {
    const result = {projects: projects(runs)};
    if (!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='proposals'").get()) return {...result, items:[]};
    const scope = JSON.stringify(runs);
    const items = db.query(`SELECT id,version,title FROM proposals p
      WHERE run IN (SELECT value FROM json_each(?)) AND version=(SELECT max(version) FROM proposals WHERE id=p.id)
      ORDER BY rowid DESC`).all(scope);
    const draft = ref && db.query(`SELECT id,version,title,content,changes,feedback FROM proposals
      WHERE id=? AND version=? AND run IN (SELECT value FROM json_each(?))`).get(ref.id, ref.version, scope);
    return {...result, items, ...(draft ? {draft} : {})};
  }
  return {record, projects, history};
}
