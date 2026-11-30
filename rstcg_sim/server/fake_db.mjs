// A pretend database for trying the `duel` function away from Supabase: the tables in memory and the
// referee's database calls (rpc), mirroring server/supabase/migrations/*.sql. Keep the two in step.
//
//   const { db, RPC, progress } = makeDb({ now, uuid, onChange })
//   db.profiles / matches / secrets / moves      Maps, as the tables
//   RPC.duel_create({ p_host, ... }) ...         the functions, called with the arguments PostgREST passes
//   onChange(row)                                after a matches row changes (the browser tests' Realtime)
//   db.progress                                  the cloud save: user id -> { user_id, data, rev, created_at, updated_at }
//   db.bank / db.bankLog                         the bank (migration *_bank.sql): user id -> row; user id -> Map(ref -> line)
//   progress.load(who, since) / .save(who, data, rev)    what a player may do with it, as the policies and
//                                                progress_save() decide. who: { id, guest } from their token
//
// Used by server/test_local.mjs and server/fake_supabase.mjs. A database error is thrown as { status, text }.
export function makeDb({ now = () => Date.now(), uuid = () => crypto.randomUUID(), onChange = () => {} } = {}) {
  const db = { profiles: new Map(), matches: new Map(), secrets: new Map(), moves: new Map(), progress: new Map(), bank: new Map(), bankLog: new Map() };
  const J = JSON.stringify;
  const iso = () => new Date(now()).toISOString();
  const touch = (m) => { m.updated_at = iso(); onChange(m); };
  const DAY = 24 * 3600e3;
  // close rooms; the rematch offers that pointed at them go too
  function close(rooms) {
    const gone = new Set();
    for (const m of rooms) { m.status = 'cancelled'; touch(m); gone.add(m.id); }
    for (const x of db.matches.values()) if (x.next && gone.has(x.next)) { x.next = null; touch(x); }
  }
  const openRooms = (host) => [...db.matches.values()].filter((m) => m.host === host && m.status === 'waiting');

  const RPC = {
    duel_create({ p_host, p_code, p_version, p_entry }) {
      if (!db.profiles.has(p_host)) throw { status: 409, text: 'insert or update on table "matches" violates foreign key constraint' };
      close(openRooms(p_host));
      for (const m of db.matches.values()) if (m.code === p_code && m.status === 'waiting') throw { status: 409, text: '23505 duplicate key' };
      const id = uuid();
      const m = { id, kind: 'challenge', code: p_code, status: 'waiting', host: p_host, guest: null, seats: null, names: null, version: p_version,
        seq: 0, pending: null, deadline: null, strikes: [0, 0], result: null, next: null, created_at: iso(), started_at: null, ended_at: null, updated_at: iso() };
      db.matches.set(id, m);
      db.secrets.set(id, { match_id: id, host_entry: p_entry, guest_entry: null, setup: null });
      db.moves.set(id, []);
      onChange(m);
      return id;
    },
    duel_find({ p_code }) {
      for (const m of db.matches.values()) if (m.code === String(p_code).toUpperCase() && m.status === 'waiting')
        return { id: m.id, host: m.host, host_name: db.profiles.get(m.host).name, version: m.version, created_at: m.created_at };
      return null;
    },
    duel_room({ p_match }) {
      const m = db.matches.get(p_match);
      return m ? { id: m.id, host: m.host, guest: m.guest, status: m.status, host_name: db.profiles.get(m.host).name, version: m.version, created_at: m.created_at } : null;
    },
    duel_load({ p_match }) {
      const m = db.matches.get(p_match);
      return m ? JSON.parse(J({ match: m, secret: db.secrets.get(p_match), moves: db.moves.get(p_match).map((x) => x.move) })) : null;
    },
    duel_mine({ p_user }) {
      return [...db.matches.values()].filter((m) => (m.host === p_user || m.guest === p_user) && ['waiting', 'playing'].includes(m.status))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 5)
        .map((m) => ({ id: m.id, status: m.status, code: m.code, host: m.host === p_user }));
    },
    duel_start({ p_match, p_guest, p_entry, p_setup, p_seats, p_names, p_pending, p_deadline }) {
      const m = db.matches.get(p_match);
      if (!m || m.status !== 'waiting' || m.guest || m.host === p_guest || now() - Date.parse(m.created_at) > DAY) return false;
      Object.assign(m, { guest: p_guest, seats: p_seats, names: p_names, status: 'playing', pending: p_pending, deadline: p_deadline, started_at: iso() });
      Object.assign(db.secrets.get(p_match), { guest_entry: p_entry, setup: p_setup });
      touch(m);
      close(openRooms(p_guest));
      return true;
    },
    duel_append({ p_match, p_seq, p_move, p_pending, p_deadline, p_strikes, p_result }) {
      const m = db.matches.get(p_match);
      if (!m || m.seq !== p_seq || m.status !== 'playing') return false;
      Object.assign(m, { seq: p_seq + 1, pending: p_pending, deadline: p_deadline, strikes: p_strikes, result: p_result,
        status: p_result ? 'done' : 'playing', ended_at: p_result ? iso() : null });
      db.moves.get(p_match).push({ seq: p_seq, move: JSON.parse(J(p_move)) });
      if (p_result) payDuel(p_match, m.seats, p_result);
      touch(m);
      return true;
    },
    duel_cancel({ p_match, p_host }) {
      const m = db.matches.get(p_match);
      if (!m || m.host !== p_host || m.status !== 'waiting') return false;
      close([m]);
      return true;
    },
    duel_next({ p_match, p_user, p_next, p_version }) {
      const m = db.matches.get(p_match);
      if (!m || m.status !== 'done' || (m.host !== p_user && m.guest !== p_user)) return false;
      const r = m.next ? db.matches.get(m.next) : null;
      const free = !m.next || (r && (r.status === 'cancelled' || (r.status === 'waiting' && (r.version !== p_version || now() - Date.parse(r.created_at) > DAY))));
      if (!free) return false;
      m.next = p_next;
      touch(m);
      return true;
    },
  };
  // ---------- the bank (migration *_bank.sql) ----------
  const bankRow = (v) => JSON.parse(J({ gp: v.gp, coll: v.coll, packs: v.packs, free: v.free_pack, rev: v.rev, at: v.updated_at }));
  const addCards = (a, b) => {
    const out = { ...(a || {}) };
    for (const [k, n] of Object.entries(b || {})) out[k] = (out[k] || 0) + n;
    for (const k of Object.keys(out)) if (!(out[k] > 0)) delete out[k];
    return out;
  };
  const logOf = (u) => { if (!db.bankLog.has(u)) db.bankLog.set(u, new Map()); return db.bankLog.get(u); };
  Object.assign(RPC, {
    bank_get({ p_user }) { const v = db.bank.get(p_user); return v ? bankRow(v) : null; },
    bank_progress({ p_user }) { const r = db.progress.get(p_user); return r ? JSON.parse(J(r.data)) : null; },
    bank_open({ p_user, p_gp, p_coll, p_packs, p_free, p_how }) {
      if (!db.bank.has(p_user)) {
        db.bank.set(p_user, { user_id: p_user, gp: p_gp, coll: JSON.parse(J(p_coll)), packs: p_packs, free_pack: !!p_free, rev: 1, created_at: iso(), updated_at: iso() });
        logOf(p_user).set('open', { kind: p_how, gp: p_gp, cards: null, at: now() });
      }
      return bankRow(db.bank.get(p_user));
    },
    bank_apply({ p_user, p_ref, p_kind, p_gp, p_cards, p_packs, p_free }) {
      const v = db.bank.get(p_user);
      if (!v) return { ok: false, why: 'nobank' };
      const log = logOf(p_user), l = log.get(p_ref);
      if (l) return { ok: true, again: true, bank: bankRow(v), cards: l.cards };
      if (v.gp + p_gp < 0) return { ok: false, why: 'short', bank: bankRow(v) };
      if (p_free && v.free_pack) return { ok: false, why: 'free', bank: bankRow(v) };
      if (p_kind === 'bot' && [...log.values()].filter((x) => x.kind === 'bot' && x.at > now() - DAY).length >= 200) return { ok: false, why: 'cap', bank: bankRow(v) };
      Object.assign(v, { gp: v.gp + p_gp, coll: addCards(v.coll, p_cards), packs: v.packs + p_packs, free_pack: v.free_pack || !!p_free, rev: v.rev + 1, updated_at: iso() });
      log.set(p_ref, { kind: p_kind, gp: p_gp, cards: p_cards ? JSON.parse(J(p_cards)) : null, at: now() });
      return { ok: true, bank: bankRow(v), cards: p_cards ? JSON.parse(J(p_cards)) : null };
    },
    bank_story_refs({ p_user }) {                           // public.bank_story_refs (Story Mode)
      return [...logOf(p_user).entries()].filter(([ref, l]) => ['story', 'story-kept'].includes(l.kind) && ref.startsWith('story:')).map(([ref]) => ref).sort();
    },
    bank_kind_refs({ p_user, p_kind }) {                    // public.bank_kind_refs (colour themes, and any kind after)
      return [...logOf(p_user).entries()].filter(([ref, l]) => [p_kind, `${p_kind}-kept`].includes(l.kind) && ref.startsWith(`${p_kind}:`)).map(([ref]) => ref).sort();
    },
    bank_look_refs({ p_user }) {                            // public.bank_look_refs (player portraits)
      return [...logOf(p_user).entries()].filter(([ref, l]) => ['look', 'look-kept'].includes(l.kind) && ref.startsWith('look:')).map(([ref]) => ref).sort();
    },
    bank_set({ p_user, p_ref, p_kind, p_gp, p_coll, p_packs, p_free }) {
      const v = db.bank.get(p_user);
      const row = { user_id: p_user, gp: p_gp, coll: JSON.parse(J(p_coll)), packs: p_packs, free_pack: !!p_free, rev: v ? v.rev + 1 : 1, created_at: v ? v.created_at : iso(), updated_at: iso() };
      db.bank.set(p_user, row);
      if (!logOf(p_user).has(p_ref)) logOf(p_user).set(p_ref, { kind: p_kind, gp: p_gp, cards: null, at: now() });
      return bankRow(row);
    },
  });
  function payDuel(match, seats, result) {                 // public.bank_pay_duel
    const w = result.winner, quit = result.reason === 'concede' || result.reason === 'time';
    for (let i = 0; i < 2; i++) {
      const pay = w == null ? 50 : w === i ? 100 : quit ? 0 : 50;
      if (pay > 0 && seats && seats[i]) RPC.bank_apply({ p_user: seats[i], p_ref: `online:${match}`, p_kind: 'online', p_gp: pay, p_cards: null, p_packs: 0, p_free: false });
    }
  }
  // ---------- the cloud save (migrations *_accounts_progress*.sql) ----------
  // jsonb hands a document's keys back shortest first, then in byte order: so does this, to keep the page honest
  const jsonb = (x) => (Array.isArray(x) ? x.map(jsonb) : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x).sort((a, b) => Buffer.byteLength(a) - Buffer.byteLength(b) || Buffer.compare(Buffer.from(a), Buffer.from(b))).map((k) => [k, jsonb(x[k])])) : x);
  const SAVE_LIMIT = 400000;
  const progress = {
    // select ... where user_id = <me> and rev > since: guests see no rows
    load(who, since) {
      const row = who.guest ? null : db.progress.get(who.id);
      return row && row.rev > (since || 0) ? [JSON.parse(J({ data: row.data, rev: row.rev, updated_at: row.updated_at }))] : [];
    },
    // public.progress_save(p_data, p_rev)
    save(who, p_data, p_rev) {
      const check = () => {
        if (!p_data || typeof p_data !== 'object' || Array.isArray(p_data)) throw { status: 400, code: '23514', text: 'new row for relation "progress" violates check constraint "progress_is_object"' };
        if (Buffer.byteLength(J(p_data)) > SAVE_LIMIT) throw { status: 400, code: '23514', text: 'new row for relation "progress" violates check constraint "progress_size"' };
      };
      const row = who.guest ? null : db.progress.get(who.id);          // what the policies let this token see
      if (p_rev == null) {
        if (who.guest) throw { status: 403, code: '42501', text: 'new row violates row-level security policy for table "progress"' };
        if (!row) {
          check();
          const made = { user_id: who.id, data: jsonb(JSON.parse(J(p_data))), rev: 1, created_at: iso(), updated_at: iso() };
          db.progress.set(who.id, made);
          return { ok: true, rev: 1, at: made.updated_at };
        }
      } else if (row && row.rev === p_rev) {
        check();
        Object.assign(row, { data: jsonb(JSON.parse(J(p_data))), rev: row.rev + 1, updated_at: iso() });
        return { ok: true, rev: row.rev, at: row.updated_at };
      }
      return row ? { ok: false, rev: row.rev, at: row.updated_at, data: JSON.parse(J(row.data)) } : { ok: false, rev: null };
    },
  };
  return { db, RPC, progress };
}
