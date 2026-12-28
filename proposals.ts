import type { Database } from 'bun:sqlite';
import { AuthorError } from './contracts';

export type Reference = { id: string; version: number };
export type Draft = { title: string; content: string };
export type Revision = Draft & Reference & { changes: string; feedback: string };
type Project = { name: string; path: string; release?: string; materialDigest?: string };

export function proposals(db: Database) {
  // Keep existing versions readable. Old decision/work tables and accepted flags are not used.
  db.run(`CREATE TABLE IF NOT EXISTS proposals (
    id TEXT, version INTEGER, run TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
    changes TEXT NOT NULL, feedback TEXT NOT NULL, PRIMARY KEY (id, version))`);
  db.run('CREATE INDEX IF NOT EXISTS proposal_run ON proposals(run)');
  db.run('CREATE TABLE IF NOT EXISTS project_events (run TEXT NOT NULL, detail TEXT NOT NULL)');

  function list(runs: string[]) {
    return db.query<Reference & { title: string }, [string]>(`SELECT id,version,title FROM proposals p
      WHERE run IN (SELECT value FROM json_each(?)) AND version=(SELECT max(version) FROM proposals WHERE id=p.id)
      ORDER BY rowid DESC`).all(JSON.stringify(runs));
  }
  function read(ref: Reference, runs: string[]) {
    const row = db.query<Revision & { run: string }, [string, number]>(`SELECT id,version,run,title,content,changes,feedback
      FROM proposals WHERE id=? AND version=?`).get(ref.id, ref.version);
    if (!row || !runs.includes(row.run)) throw new AuthorError('not_found', 'Proposal version not found in this conversation. Use author.proposals.');
    const { run, ...plan } = row;
    return plan;
  }
  function review(runs: string[], proposalId?: string) {
    const items = list(runs);
    const ref = proposalId ? items.find(item => item.id === proposalId) : items[0];
    if (!ref) throw new AuthorError('not_found', 'No matching proposal in this conversation.');
    return { ...read(ref, runs), items };
  }
  const save = db.transaction((run: string, runs: string[], draft: Draft | Revision) => {
    const revision = 'id' in draft ? draft : undefined;
    const { title, content } = draft;
    const changes = revision?.changes ?? '', feedback = revision?.feedback ?? '';
    const version = (revision?.version ?? 0) + 1;
    if (revision) read(revision, runs);
    const prior = db.query<Reference, [string, string, string, string, string, number, string | null]>(`SELECT id,version FROM proposals
      WHERE run=? AND title=? AND content=? AND changes=? AND feedback=? AND version=? AND id=coalesce(?,id)`)
      .get(run, title, content, changes, feedback, version, revision?.id ?? null);
    if (prior) return prior;
    const id = revision?.id ?? crypto.randomUUID();
    if (revision && db.query('SELECT 1 FROM proposals WHERE id=? AND version=?').get(id, version))
      throw new AuthorError('conflict', 'Another revision exists. Read it before merging changes.');
    db.run('INSERT INTO proposals (id,version,run,title,content,changes,feedback) VALUES (?,?,?,?,?,?,?)',
      [id, version, run, title, content, changes, feedback]);
    return { id, version };
  });
  function record(run: string, project: Project) {
    db.run('INSERT INTO project_events VALUES (?,?)', [run, JSON.stringify(project)]);
  }
  function projects(runs: string[]): Project[] {
    return db.query<{ detail: string }, [string]>(`SELECT detail FROM project_events
      WHERE run IN (SELECT value FROM json_each(?)) ORDER BY rowid DESC`).all(JSON.stringify(runs)).map(row => JSON.parse(row.detail));
  }
  return { save, read, list, review, record, projects };
}
