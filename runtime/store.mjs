import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, openSync, closeSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Invalid, reflectionKey } from './domain.mjs';

const NOW = () => new Date().toISOString();

export class Store {
  constructor(root) {
    this.root = root;
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.lock = join(root, 'process.lock');
    this.#takeLock();
    try {
      this.db = new DatabaseSync(join(root, 'pixeloop.sqlite'));
      this.db.exec(`
        PRAGMA journal_mode=WAL;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS jobs (
          id TEXT PRIMARY KEY, parent_id TEXT REFERENCES jobs(id), input TEXT NOT NULL, state TEXT NOT NULL,
          generation INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL, error TEXT
        );
        CREATE TABLE IF NOT EXISTS events (
          cursor INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL REFERENCES jobs(id),
          at TEXT NOT NULL, payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS events_job ON events(job,cursor);
        CREATE TABLE IF NOT EXISTS checkpoints (
          job TEXT NOT NULL REFERENCES jobs(id), key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(job,key)
        );
        CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, name TEXT NOT NULL, sha TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS creation_settings (session TEXT PRIMARY KEY, data TEXT NOT NULL);
      `);
      for (const row of this.db.prepare("SELECT id,generation FROM jobs WHERE state='running'").all()) {
        this.move(row.id,row.generation,'paused','进程关闭后已保留验收检查点。');
      }
    } catch (error) {
      this.close();
      throw error;
    }
  }

  #takeLock() {
    let fd;
    try {
      fd = openSync(this.lock, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let pid;
      try { pid = Number(JSON.parse(readFileSync(this.lock,'utf8')).pid); } catch {}
      if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Pixeloop 数据目录的锁文件无效。');
      try { process.kill(pid,0); throw new Error('Pixeloop 数据目录已由另一个进程使用。'); }
      catch (check) { if (check.code !== 'ESRCH') throw check; }
      unlinkSync(this.lock);
      fd = openSync(this.lock,'wx',0o600);
    }
    this.locked = true;
    try { writeFileSync(fd, JSON.stringify({pid:process.pid})); }
    finally { closeSync(fd); }
  }

  close() {
    if (this.db) { this.db.close(); this.db = null; }
    if (this.locked) { unlinkSync(this.lock); this.locked = false; }
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const out=fn(); this.db.exec('COMMIT'); return out; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  create(input, parentId = null, session = null) {
    if (parentId) this.get(parentId);
    if (input.audioId && !this.asset(input.audioId)) throw new Invalid('配乐不存在。');
    const id = randomUUID();
    this.transaction(() => {
      this.db.prepare('INSERT INTO jobs(id,parent_id,input,state,created,updated) VALUES(?,?,?,?,?,?)')
        .run(id,parentId,JSON.stringify(input),'queued',NOW(),NOW());
      this.#append(id,{phase:'queued',scope:'film',text:'作品已加入队列'});
      if(session) this.db.prepare('DELETE FROM creation_settings WHERE session=?').run(session);
    });
    return this.get(id);
  }

  get(id) {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (!row) throw new Invalid('作品不存在。',404);
    return { ...row, input:JSON.parse(row.input) };
  }

  list() {
    return this.db.prepare('SELECT * FROM jobs ORDER BY created DESC LIMIT 100').all()
      .map(row=>({...row,input:JSON.parse(row.input)}));
  }

  nextQueued() {
    return this.db.prepare("SELECT id FROM jobs WHERE state='queued' ORDER BY updated,created LIMIT 1").get();
  }

  #append(id, data) {
    this.db.prepare('INSERT INTO events(job,at,payload) VALUES(?,?,?)').run(id,NOW(),JSON.stringify(data));
  }

  isOwner(id, generation) {
    const row=this.get(id);
    return row.state==='running' && row.generation===generation;
  }

  start(id) {
    return this.transaction(() => {
      const row=this.get(id);
      if (!['queued','paused','blocked'].includes(row.state)) throw new Invalid('当前状态不能开始。',409);
      const generation=row.generation+1;
      this.db.prepare("UPDATE jobs SET state='running',generation=?,updated=?,error=NULL WHERE id=?").run(generation,NOW(),id);
      this.#append(id,{phase:'running',scope:'film',text:generation===1?'运行已开始':'从验收检查点继续',generation});
      return generation;
    });
  }

  event(id, generation, data) {
    if (!this.isOwner(id,generation)) return false;
    this.#append(id,{...data,generation});
    return true;
  }

  move(id,generation,state,reason=null) {
    return this.transaction(() => {
      const row=this.get(id);
      if (row.generation!==generation || !['queued','running','paused','blocked','review'].includes(row.state)) return false;
      this.db.prepare('UPDATE jobs SET state=?,updated=?,error=? WHERE id=?').run(state,NOW(),reason,id);
      this.#append(id,{phase:state,scope:'film',text:reason ?? ({passed:'成片已交付',paused:'已暂停',
        cancelled:'已取消',review:'粗剪已就绪，等待确认后继续制作'}[state] ?? state),generation});
      return true;
    });
  }

  approveStoryboard(id,version) {
    this.transaction(()=>{
      const row=this.get(id);
      const draft=this.checkpoint(id,'rough');
      if(row.state!=='review' || !draft || version!==draft.digest)
        throw new Invalid('粗剪版本已刷新，请重新查看当前版本。',409);
      this.db.prepare('INSERT INTO checkpoints(job,key,data) VALUES(?,?,?)')
        .run(id,'storyboardApproval',JSON.stringify({digest:version,at:NOW()}));
      this.db.prepare("UPDATE jobs SET state='queued',updated=?,error=NULL WHERE id=?").run(NOW(),id);
      this.#append(id,{phase:'approved',scope:'storyboard',text:'已确认粗剪，等待合成',generation:row.generation,version});
    });
  }

  checkpoint(id,key) {
    const result=this.db.prepare('SELECT data FROM checkpoints WHERE job=? AND key=?').get(id,key);
    return result ? JSON.parse(result.data) : null;
  }

  save(id,generation,key,data,event) {
    return this.updateCheckpoints(id,generation,[[key,data]],[],event);
  }

  updateCheckpoints(id,generation,entries,remove,event) {
    return this.transaction(() => {
      if (!this.isOwner(id,generation)) throw new Invalid('运行已切换，迟到结果已丢弃。',409);
      const drop=this.db.prepare('DELETE FROM checkpoints WHERE job=? AND key=?');
      for(const key of remove)drop.run(id,key);
      const put=this.db.prepare('INSERT INTO checkpoints(job,key,data) VALUES(?,?,?) ON CONFLICT(job,key) DO UPDATE SET data=excluded.data');
      for(const [key,data] of entries)put.run(id,key,JSON.stringify(data));
      if(event) this.#append(id,{...event,generation,...(entries.length===1&&{checkpoint:entries[0][0]})});
    });
  }

  deliver(id,generation,data) {
    this.transaction(() => {
      if (!this.isOwner(id,generation)) throw new Invalid('交付归属已失效。',409);
      this.db.prepare('INSERT INTO checkpoints(job,key,data) VALUES(?,?,?) ON CONFLICT(job,key) DO UPDATE SET data=excluded.data')
        .run(id,'delivery',JSON.stringify(data));
      this.db.prepare("UPDATE jobs SET state='passed',updated=?,error=NULL WHERE id=?").run(NOW(),id);
      this.#append(id,{phase:'passed',scope:'film',text:'成片已交付',generation,version:data.version});
    });
  }

  progress(id,after=0,tail=false) {
    const row=this.get(id);
    const checkpoints=this.db.prepare('SELECT key,data FROM checkpoints WHERE job=?').all(id);
    const eventRows=tail?this.db.prepare('SELECT cursor,at,payload FROM events WHERE job=? ORDER BY cursor DESC LIMIT 120').all(id).reverse():
      this.db.prepare('SELECT cursor,at,payload FROM events WHERE job=? AND cursor>? ORDER BY cursor LIMIT 400').all(id,after);
    const events=eventRows.map(r=>({cursor:r.cursor,at:r.at,...JSON.parse(r.payload)}));
    const audio=row.input.audioId?this.asset(row.input.audioId):null;
    return {job:row,events,checkpoints:Object.fromEntries(checkpoints.map(c=>[c.key,JSON.parse(c.data)])),
      ...(audio?{audio:{name:audio.name}}:{})};
  }

  shotEvents(id,shot) {
    this.get(id);
    return this.db.prepare(`SELECT cursor,at,payload FROM events WHERE job=? AND
      (json_extract(payload,'$.scope')=? OR json_extract(payload,'$.scope') LIKE ?)
      ORDER BY cursor DESC LIMIT 120`).all(id,shot,shot+'/%').reverse()
      .map(row=>({cursor:row.cursor,at:row.at,...JSON.parse(row.payload)}));
  }

  registerAsset(asset) {
    this.db.prepare('INSERT INTO assets VALUES(?,?,?)').run(asset.id,asset.name,asset.sha);
  }

  asset(id) { return this.db.prepare('SELECT * FROM assets WHERE id=?').get(id); }

  creationSettings(session) {
    const row=this.db.prepare('SELECT data FROM creation_settings WHERE session=?').get(session);
    return row?JSON.parse(row.data):null;
  }

  setCreationSettings(session,data) {
    if(data===null){
      this.db.prepare('DELETE FROM creation_settings WHERE session=?').run(session);
      return;
    }
    this.db.prepare('INSERT INTO creation_settings VALUES(?,?) ON CONFLICT(session) DO UPDATE SET data=excluded.data')
      .run(session,JSON.stringify(data));
  }

  globalReflections() {
    const rows=this.db.prepare(`
      WITH RECURSIVE lineage(id,root) AS (
        SELECT id,id FROM jobs WHERE parent_id IS NULL
        UNION ALL SELECT child.id,lineage.root FROM jobs child JOIN lineage ON child.parent_id=lineage.id
      )
      SELECT jobs.id,lineage.root,jobs.input,checkpoints.data
      FROM checkpoints JOIN jobs ON jobs.id=checkpoints.job JOIN lineage ON lineage.id=jobs.id
      WHERE checkpoints.key='reflection' AND jobs.state='passed'
      ORDER BY jobs.updated DESC
    `).all();
    const categories=new Map();
    for(const row of rows){
      const note=JSON.parse(row.data);
      if(!note.category || note.category==='other') continue;
      const key=reflectionKey(note.category,note.text);
      if(!key)continue;
      const sources=categories.get(key)?.sources??new Map();
      if(!sources.has(row.root))
        sources.set(row.root,{id:row.id,title:JSON.parse(row.input).title,note:note.text,events:note.sources});
      categories.set(key,{category:note.category,sources});
    }
    return [...categories.values()].filter(({sources})=>sources.size>=2)
      .map(({category,sources})=>({category,projects:sources.size,
        sources:[...sources.values()].slice(0,5),status:'requires-independent-replay'}));
  }
}
