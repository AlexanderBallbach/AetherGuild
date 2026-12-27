/**
 * A throwaway Postgres with the Guild's real rules in it, and a small stand-in for the API in front (PostgREST).
 * Needs Postgres 15 or newer on this machine (initdb, pg_ctl, psql). Never touches the Guild's own database.
 */
const { execFileSync, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PG = fs.existsSync('/usr/lib/postgresql') ? fs.readdirSync('/usr/lib/postgresql').map(v => `/usr/lib/postgresql/${v}/bin`).sort().pop() : null;
exports.available = Boolean(PG);
const root = process.getuid?.() === 0;
const as = (cmd, args) => (root ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]] : [cmd, args]);

// What Supabase gives every database: its roles, auth.uid(), and grants on everything new.
const SUPABASE = `
set client_min_messages = warning;
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`;

exports.start = function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guild-pg-'));
    if (root) execFileSync('chown', ['postgres', dir]);
    const run = (cmd, args, options) => { const [c, a] = as(cmd, args); return execFileSync(c, a, { cwd: '/', stdio: ['pipe', 'pipe', 'pipe'], ...options }); };
    run(`${PG}/initdb`, ['-A', 'trust', '-U', 'postgres', '-E', 'UTF8', '--locale=C', '-D', `${dir}/data`]);
    run(`${PG}/pg_ctl`, ['-D', `${dir}/data`, '-o', `-k ${dir} -c listen_addresses='' -c fsync=off`, '-l', `${dir}/log`, '-w', 'start'], { stdio: 'ignore' });
    const psql = ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-h', dir, '-U', 'postgres', 'postgres'];
    const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
    const files = [read('merino.sql'), read('../server/guild.sql'), read('../server/experiences.sql'), read('../server/witness.sql')];
    run(`${PG}/psql`, psql, { input: [SUPABASE, ...files, ...files].join('\n') });       // twice: every file says it is safe to run again

    /** Runs one statement as a visitor (uid null) or an account, and gives back its rows. A refusal has the SQL state in .code. */
    function query(sql, uid, role = uid ? 'authenticated' : 'anon') {
        const set = role === 'postgres' ? '' : `set local role ${role}; set local request.jwt.claim.sub = '${uid || ''}';`;
        const wrapped = `begin; ${set}\n${sql};\ncommit;`;
        return new Promise((ok, no) => {
            const [c, a] = as(`${PG}/psql`, psql);
            const child = execFile(c, a, { cwd: '/', maxBuffer: 1e8 }, (err, out, bad) => {
                if (!err) return ok(out.trim());
                const m = /ERROR:\s+(\w{5}): (.*)/.exec(bad) || [];
                no(Object.assign(new Error(m[2] || bad), { code: m[1] }));
            });
            child.stdin.end(wrapped);
        });
    }
    const rows = async (sql, uid, role) => JSON.parse(await query(`select coalesce(json_agg(x), '[]') from (${sql}) x`, uid, role));
    const person = async () => { const id = crypto.randomUUID(); await query(`insert into auth.users values ('${id}', '')`, null, 'postgres'); return id; };
    return { query, rows, person, stop() { try { run(`${PG}/pg_ctl`, ['-D', `${dir}/data`, '-m', 'immediate', 'stop'], { stdio: 'ignore' }); } finally { fs.rmSync(dir, { recursive: true, force: true }); } } };
};

const lit = exports.lit = v => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const value = v => (v !== null && typeof v === 'object' ? lit(JSON.stringify(v)) : lit(v));
const name = n => { if (!/^\w+$/.test(n)) throw new Error('name ' + n); return `"${n}"`; };

/** Turns the requests the pages make into SQL: enough of PostgREST for them, and no more. Gives [status, data]. */
exports.rest = async function (db, method, url, body, uid) {
    const what = url.pathname.split('/').pop(), q = url.searchParams;
    try {
        if (url.pathname.includes('/rpc/')) {
            const out = await db.query(`select to_json(public.${name(what)}(${Object.entries(body || {}).map(([k, v]) => `${name(k)} => ${value(v)}`).join(', ')}))`, uid);
            return [200, out ? JSON.parse(out) : null];
        }
        const cols = (q.get('select') || '*').split(',').map(c => (c === '*' ? c : name(c))).join(', ');
        const where = [...q].filter(([k]) => !['select', 'order', 'limit', 'offset', 'apikey'].includes(k)).map(([k, v]) => {
            const [op, ...rest] = v.split('.');
            if (op === 'eq') return `${name(k)} = ${lit(rest.join('.'))}`;
            throw new Error('filter ' + v);
        }).join(' and ') || 'true';
        const table = `public.${name(what)}`;
        if (method === 'GET') {
            const order = q.get('order') ? ' order by ' + q.get('order').split(',').map(o => { const [c, d] = o.split('.'); return name(c) + (d === 'desc' ? ' desc' : ''); }).join(', ') : '';
            return [200, await db.rows(`select ${cols} from ${table} where ${where}${order} limit ${Number(q.get('limit') || 1000)} offset ${Number(q.get('offset') || 0)}`, uid)];
        }
        const set = Object.entries(body || {});
        if (method === 'POST') { await db.query(`insert into ${table} (${set.map(([k]) => name(k)).join(', ')}) values (${set.map(([, v]) => value(v)).join(', ')})`, uid); return [201, null]; }
        const act = method === 'DELETE' ? `delete from ${table} where ${where}` : `update ${table} set ${set.map(([k, v]) => `${name(k)} = ${value(v)}`).join(', ')} where ${where}`;
        const out = await db.query(`with x as (${act} returning ${cols}) select coalesce(json_agg(x), '[]') from x`, uid);
        return [200, JSON.parse(out)];
    } catch (e) {
        if (!e.code) throw e;
        const http = /^PT(\d{3})$/.exec(e.code);
        return [http ? Number(http[1]) : e.code === '42501' ? 403 : e.code === '23505' ? 409 : 400, { code: e.code, message: e.message }];
    }
};
