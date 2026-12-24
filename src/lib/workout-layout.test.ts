import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'

it('distinguishes complete, ambiguous partial, current and preview Athletic sessions without moving saved sets', () => {
  const db = new DatabaseSync(':memory:')
  const migrate = (name: string) => db.exec(readFileSync(`src-tauri/migrations/${name}.sql`, 'utf8'))
  try {
    migrate('001_initial_schema')
    migrate('002_security_hardening')
    migrate('014_add_block_cycle')
    db.exec(`INSERT INTO program_templates (id,name,author,description,days_per_week) VALUES ('531-athletic-v1','Athletic','','',1);
      INSERT INTO programs (id,name,source_template_id) VALUES ('p','Test','531-athletic-v1');
      INSERT INTO days (id,program_id,day_index,name) VALUES ('d','p',0,'Day');
      INSERT INTO exercises (id,day_id,exercise_index,exercise_key,name,category,is_wave) VALUES ('e','d',0,'bench','Bench','absolute',1);
      INSERT INTO wave_configs (id,exercise_id,base_max) VALUES ('w','e',180);
      INSERT INTO wave_warmups (id,wave_config_id,set_index,reps,percentage) VALUES ('a','w',0,5,0.4),('b','w',1,5,0.5),('c','w',2,3,0.6);
      INSERT INTO workout_logs (id,program_id,day_id,block_num,week_index,started_at) VALUES ('full','p','d',1,0,'2000'),('partial','p','d',1,1,'2001'),('preview','p','d',1,2,'2002');
      INSERT INTO set_logs (id,workout_log_id,exercise_id,set_index,weight,reps,is_completed) VALUES ('f','full','e',5,180,1,1),('s','partial','e',2,110,3,1)`)
    migrate('018_workout_layout')
    db.exec("INSERT INTO workout_logs (id,program_id,day_id,block_num,week_index) VALUES ('new','p','d',1,3)")
    expect(db.prepare('SELECT athletic_warmups AS count FROM workout_logs ORDER BY week_index').all())
      .toEqual([{ count: 3 }, { count: null }, { count: 2 }, { count: 2 }])
    expect(db.prepare('SELECT set_index,weight FROM set_logs ORDER BY id').all())
      .toEqual([{ set_index: 5, weight: 180 }, { set_index: 2, weight: 110 }])
    db.exec("INSERT INTO set_logs (id,workout_log_id,exercise_id,set_index,weight,reps,is_completed) VALUES ('draft','preview','e',1,100,5,0)")
    const dates = db.prepare('SELECT started_at FROM workout_logs WHERE id = ?')
    expect(dates.get('preview')?.started_at).toBe('2002')
    db.exec("INSERT OR REPLACE INTO set_logs (id,workout_log_id,exercise_id,set_index,weight,reps,is_completed) VALUES ('draft','preview','e',1,100,5,1),('m','partial','e',3,125,5,1)")
    expect(dates.get('preview')?.started_at).not.toBe('2002')
    expect(dates.get('partial')?.started_at).toBe('2001')
    db.exec(`DELETE FROM set_logs WHERE workout_log_id = 'full';
      INSERT INTO set_logs (id,workout_log_id,exercise_id,set_index,weight,reps,is_completed)
        VALUES ('replacement','full','e',5,185,1,1)`)
    expect(dates.get('full')?.started_at).toBe('2000')
    db.exec(`INSERT INTO set_logs (id, workout_log_id, exercise_id, set_index, weight, reps, is_completed) VALUES
      ('empty','new','e',0,NULL,NULL,0),('bw','new','e',1,0,NULL,0),('reps','new','e',2,NULL,8,0),
      ('weight','new','e',3,175,NULL,0),('completed','new','e',4,NULL,NULL,1)`)
    migrate('019_empty_set_drafts')
    expect(db.prepare("SELECT id FROM set_logs WHERE workout_log_id = 'new' ORDER BY set_index").all())
      .toEqual([{ id: 'bw' }, { id: 'reps' }, { id: 'weight' }, { id: 'completed' }])
    expect(dates.get('partial')?.started_at).toBe('2001')
  } finally {
    db.close()
  }
})
