'use strict';
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const serverMod = require('../server');
const codexMod = require('../codex');

function makeDayDir(root, now, daysAgo = 0) {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  const dir = path.join(
    root,
    'sessions',
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeRollout(root, now, { id, lines, daysAgo = 0, ageMs = 2000, filename }) {
  const dir = makeDayDir(root, now, daysAgo);
  const name = filename || `rollout-2026-05-01T10-00-00-${id}.jsonl`;
  const file = path.join(dir, name);
  const text = lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
  fs.writeFileSync(file, text, 'utf8');
  const mtime = new Date(now - ageMs);
  fs.utimesSync(file, mtime, mtime);
  return file;
}

function metaLine(id, extra = {}) {
  return {
    timestamp: extra.timestamp || '2026-05-01T10:00:00.000Z',
    type: 'session_meta',
    payload: {
      id,
      cwd: extra.cwd || '/tmp/demo-project',
      originator: extra.originator || 'codex_vscode',
      source: extra.source || 'vscode',
      git: { branch: extra.branch || 'main' },
    },
  };
}

function turnCtxLine(extra = {}) {
  return {
    timestamp: extra.timestamp || '2026-05-01T10:00:01.000Z',
    type: 'turn_context',
    payload: {
      model: extra.model || 'gpt-5.3-codex',
      cwd: extra.cwd || '/tmp/demo-project',
      approval_policy: extra.approval_policy !== undefined ? extra.approval_policy : 'on-request',
    },
  };
}

function userMsg(text, ts = '2026-05-01T10:00:02.000Z') {
  return {
    timestamp: ts,
    type: 'response_item',
    payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
  };
}

function assistantMsg(text, ts = '2026-05-01T10:00:05.000Z') {
  return {
    timestamp: ts,
    type: 'response_item',
    payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
  };
}

describe('Codex session parsing and state derivation', () => {
  let tmp;
  let cx;
  const NOW = new Date(2026, 4, 10, 12, 0, 0, 0).getTime();

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'session-hub-codex-'));
    cx = codexMod.create(serverMod.HELPERS);
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('returns empty results without error when ~/.codex or sessions/ is missing', () => {
    const missing = path.join(tmp, 'does-not-exist');
    const r1 = cx.scan(NOW, missing);
    assert.deepEqual(r1.office, []);
    assert.deepEqual(r1.history, []);
    assert.deepEqual(r1.today, { tok: 0, out: 0, sessions: 0 });

    const noSessions = path.join(tmp, 'empty-codex');
    fs.mkdirSync(noSessions, { recursive: true });
    const r2 = cx.scan(NOW, noSessions);
    assert.deepEqual(r2.office, []);
    assert.deepEqual(r2.history, []);
  });

  it('derives working state when turn is open', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 30 * 1000,
      lines: [
        metaLine(id),
        turnCtxLine(),
        { timestamp: '2026-05-10T04:59:00.000Z', type: 'event_msg', payload: { type: 'task_started' } },
        userMsg('Kiểm tra file server.js'),
      ],
    });
    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.agent, 'codex');
    assert.equal(s.id, id);
    assert.equal(s.state, 'working');
    assert.equal(s.guess, true);
    assert.equal(s.live, null);
    assert.equal(s.project, 'demo-project');
    assert.equal(s.gitBranch, 'main');
    assert.equal(s.originator, 'codex_vscode');
    assert.equal(s.model, 'gpt-5.3-codex');
    assert.deepEqual(s.subagents, []);
    assert.equal(s.subagentTotal, 0);
  });

  it('derives done state when turn is completed without trailing question', () => {
    const id = '22222222-2222-4222-8222-222222222222';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 2000,
      lines: [
        metaLine(id),
        turnCtxLine(),
        { timestamp: '2026-05-10T04:59:00.000Z', type: 'event_msg', payload: { type: 'task_started' } },
        userMsg('Sửa lỗi giúp tôi'),
        assistantMsg('Đã sửa xong và chạy kiểm thử thành công.'),
        { timestamp: '2026-05-10T04:59:58.000Z', type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'Đã sửa xong và chạy kiểm thử thành công.' } },
      ],
    });
    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.state, 'done');
    assert.equal(s.guess, true);
    assert.match(s.why, /Codex/);
    assert.doesNotMatch(s.why, /Claude/);
    assert.equal(s.lastAnswer.text, 'Đã sửa xong và chạy kiểm thử thành công.');
  });

  it('derives needs-you state when completed turn ends with "?" and names Codex', () => {
    const id = '33333333-3333-4333-8333-333333333333';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 20 * 1000,
      lines: [
        metaLine(id),
        turnCtxLine(),
        { timestamp: '2026-05-10T04:59:00.000Z', type: 'event_msg', payload: { type: 'task_started' } },
        userMsg('Triển khai tính năng mới'),
        assistantMsg('Bạn muốn dùng PostgreSQL hay SQLite?'),
        { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', call_id: 'check' } },
        { type: 'response_item', payload: { type: 'function_call_output', call_id: 'check', output: 'OK' } },
        { type: 'event_msg', payload: { type: 'task_complete' } },
      ],
    });
    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.state, 'needs-you');
    assert.equal(s.guess, true);
    assert.match(s.why, /Codex/);
    assert.doesNotMatch(s.why, /Claude/);
    assert.equal(s.ask.kind, 'text');
    assert.equal(s.ask.title, 'Codex hỏi bro');
    assert.match(s.ask.text, /PostgreSQL hay SQLite\?/);
  });

  it('pending tool > PENDING_MS: needs-you with approval_policy on-request, not needs-you with never', () => {
    const idAsk = '44444444-4444-4444-8444-444444444444';
    const idNever = '55555555-5555-4555-8555-555555555555';
    const toolTs = new Date(NOW - serverMod.HELPERS.PENDING_MS - 1000).toISOString();
    const tool = {
      timestamp: toolTs,
      type: 'response_item',
      payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":"npm test"}', call_id: 'call_1' },
    };
    const file = writeRollout(tmp, NOW, {
      id: idAsk,
      lines: [metaLine(idAsk), turnCtxLine(), userMsg('Chạy test'), tool],
    });
    writeRollout(tmp, NOW, {
      id: idNever,
      lines: [metaLine(idNever), turnCtxLine({ approval_policy: 'never' }), userMsg('Chạy test'), tool],
    });

    const get = (id) => cx.scan(NOW, tmp).office.find((s) => s.id === id);
    const sAsk = get(idAsk);
    assert.equal(sAsk.state, 'needs-you');
    assert.equal(sAsk.ask.kind, 'permission');
    assert.match(sAsk.ask.text, /npm test/);
    assert.equal(get(idNever).state, 'working');

    // lượt đóng: tool chưa có output không còn chờ duyệt
    fs.appendFileSync(file, JSON.stringify({ type: 'event_msg', payload: { type: 'task_complete' } }) + '\n');
    fs.utimesSync(file, new Date(NOW - 20000), new Date(NOW - 20000));
    assert.equal(get(idAsk).state, 'done');
  });

  it('open turn with a tool waiting > PENDING_MS: needs-you (on-request), working (never)', () => {
    const idAsk = '77777777-7777-4777-8777-777777777777';
    const idNever = '88888888-8888-4888-8888-888888888888';
    const started = { timestamp: '2026-05-01T10:00:03.000Z', type: 'event_msg', payload: { type: 'task_started' } };
    const tool = {
      timestamp: new Date(NOW - serverMod.HELPERS.PENDING_MS - 1000).toISOString(),
      type: 'response_item',
      payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":"rm -rf build"}', call_id: 'call_9' },
    };
    writeRollout(tmp, NOW, { id: idAsk, lines: [metaLine(idAsk), turnCtxLine(), userMsg('Dọn build'), started, tool] });
    writeRollout(tmp, NOW, { id: idNever, lines: [metaLine(idNever), turnCtxLine({ approval_policy: 'never' }), userMsg('Dọn build'), started, tool] });
    const r = cx.scan(NOW, tmp);
    const sAsk = r.office.find((s) => s.id === idAsk);
    assert.equal(sAsk.state, 'needs-you');
    assert.match(sAsk.ask.text, /rm -rf build/);
    assert.equal(r.office.find((s) => s.id === idNever).state, 'working');
  });

  it('truncated tail without turn events on a cold scan: working', () => {
    const id = '99999999-9999-4999-8999-999999999999';
    const started = { timestamp: '2026-05-01T10:00:03.000Z', type: 'event_msg', payload: { type: 'task_started' } };
    const filler = Array.from({ length: 50 }, (_, i) => assistantMsg('đang làm bước ' + i + ' ' + 'x'.repeat(200)));
    writeRollout(tmp, NOW, { id, ageMs: 60000, lines: [metaLine(id), turnCtxLine({ approval_policy: 'never' }), userMsg('Việc dài'), started, ...filler] });
    const s = cx.scan(NOW, tmp, { tailBytes: 4096 }).office.find((x) => x.id === id);
    assert.equal(s.state, 'working');
  });

  it('derives working when log changed within WORKING_MS with no turn information', () => {
    const id = '66666666-6666-4666-8666-666666666666';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 2000,
      lines: [metaLine(id), userMsg('Xin chào')],
    });
    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    assert.equal(res.office[0].state, 'working');
    assert.equal(res.office[0].guess, true);
  });

  it('skips injected <environment_context and # AGENTS.md instructions user messages and developer messages for title', () => {
    const id = '77777777-7777-4777-8777-777777777777';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 20 * 1000,
      lines: [
        metaLine(id),
        {
          timestamp: '2026-05-10T04:59:00.000Z',
          type: 'response_item',
          payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'Developer instruction' }] },
        },
        userMsg('<environment_context>\n  <cwd>/tmp/demo</cwd>\n</environment_context>'),
        userMsg('# AGENTS.md instructions for /tmp/demo\nFollow rules.'),
        userMsg('Viết unit test cho codex.js'),
        userMsg('Thêm kiểm tra token'),
      ],
    });
    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.title, 'Viết unit test cho codex.js');
    assert.equal(s.aiTitle, null);
    assert.equal(s.lastPrompt, 'Thêm kiểm tra token');
  });

  it('prefers thread_name from session_index.jsonl over first human prompt', () => {
    const id = '88888888-8888-4888-8888-888888888888';
    fs.writeFileSync(
      path.join(tmp, 'session_index.jsonl'),
      [
        JSON.stringify({ id, thread_name: 'Tên cũ', updated_at: '2026-05-10T04:00:00Z' }),
        '{dòng json hỏng',
        JSON.stringify({ id, thread_name: 'Tích hợp Codex vào Session Hub', updated_at: '2026-05-10T04:50:00Z' }),
      ].join('\n') + '\n',
      'utf8',
    );
    writeRollout(tmp, NOW, {
      id,
      ageMs: 20 * 1000,
      lines: [metaLine(id), userMsg('Tin nhắn đầu tiên')],
    });
    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.title, 'Tích hợp Codex vào Session Hub');
    assert.equal(s.aiTitle, 'Tích hợp Codex vào Session Hub');
    assert.equal(s.firstPrompt, 'Tin nhắn đầu tiên');
    assert.equal(s.lastPrompt, 'Tin nhắn đầu tiên');
  });

  it('computes token and ctx numbers from last non-null token_count and adds to today totals', () => {
    const id = '99999999-9999-4999-8999-999999999999';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 20 * 1000,
      lines: [
        metaLine(id),
        turnCtxLine({ model: 'gpt-5.3-codex' }),
        {
          timestamp: '2026-05-10T04:59:10.000Z',
          type: 'event_msg',
          payload: {
            type: 'token_count',
            info: {
              total_token_usage: { input_tokens: 10000, cached_input_tokens: 6000, output_tokens: 1500, reasoning_output_tokens: 400, total_tokens: 11500 },
              last_token_usage: { input_tokens: 50000, cached_input_tokens: 10000, output_tokens: 500, total_tokens: 50500 },
              model_context_window: 200000,
            },
          },
        },
        // info: null sau đó phải bị bỏ qua, không xóa kết quả trước
        { timestamp: '2026-05-10T04:59:20.000Z', type: 'event_msg', payload: { type: 'token_count', info: null } },
      ],
    });

    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    // tok = input - cached + output = 10000 - 6000 + 1500 = 5500
    assert.deepEqual(s.tokens, { tok: 5500, out: 1500, cacheRead: 6000 });
    assert.deepEqual(s.ctx, { used: 50000, window: 200000, pct: 25 });
    assert.equal(res.today.tok, 5500);
    assert.equal(res.today.out, 1500);
    assert.equal(res.today.sessions, 1);

    assert.deepEqual(codexMod.extractTokens({
      last_token_usage: { input_tokens: 0 }, model_context_window: 1000,
    }).ctx, { used: 0, window: 1000, pct: 0 });

    // pct bị giới hạn tối đa 100 và null khi thiếu
    assert.deepEqual(
      codexMod.extractTokens({
        total_token_usage: { input_tokens: 500, cached_input_tokens: 100, output_tokens: 50 },
        last_token_usage: { input_tokens: 300000 },
        model_context_window: 200000,
      }).ctx,
      { used: 300000, window: 200000, pct: 100 },
    );
    assert.equal(
      codexMod.extractTokens({
        total_token_usage: { input_tokens: 500, cached_input_tokens: 0, output_tokens: 50 },
      }).ctx,
      null,
    );
  });

  it('skips malformed JSON lines and handles session_meta larger than head window via filename UUID and turn_context cwd', () => {
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const hugeMeta = JSON.stringify({
      timestamp: '2026-05-10T04:58:00.000Z',
      type: 'session_meta',
      payload: { id, cwd: '/wrong/should-be-skipped-by-small-head', base_instructions: { text: 'x'.repeat(5000) } },
    });
    writeRollout(tmp, NOW, {
      id,
      ageMs: 20 * 1000,
      lines: [
        hugeMeta,
        '{not valid json at all',
        'plain text garbage line',
        turnCtxLine({ cwd: '/tmp/from-turn-context', model: 'o3' }),
        userMsg('Hỏi sau dòng lỗi'),
        assistantMsg('Đã trả lời ổn thỏa.'),
        { timestamp: '2026-05-10T04:59:30.000Z', type: 'event_msg', payload: { type: 'task_complete' } },
      ],
    });

    // Dùng cửa sổ head nhỏ hơn dòng session_meta để giả lập session_meta vượt HEAD_MAX
    const res = cx.scan(NOW, tmp, { headBytes: 512, headMax: 512 });
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.id, id);
    assert.equal(s.cwd, '/tmp/from-turn-context');
    assert.equal(s.project, 'from-turn-context');
    assert.equal(s.model, 'o3');
    assert.equal(s.title, 'Hỏi sau dòng lỗi');
  });

  it('maps function_call, custom_tool_call, outputs, compacted, and keeps errorCount at 0', () => {
    const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    writeRollout(tmp, NOW, {
      id,
      ageMs: 20 * 1000,
      lines: [
        metaLine(id),
        turnCtxLine(),
        { timestamp: '2026-05-10T04:59:00.000Z', type: 'event_msg', payload: { type: 'task_started' } },
        userMsg('Sửa file và chạy test'),
        {
          timestamp: '2026-05-10T04:59:05.000Z',
          type: 'response_item',
          payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'node --test' }), call_id: 'c1' },
        },
        {
          timestamp: '2026-05-10T04:59:06.000Z',
          type: 'response_item',
          payload: { type: 'function_call_output', call_id: 'c1', output: 'Error: failed test output text' },
        },
        {
          timestamp: '2026-05-10T04:59:07.000Z',
          type: 'response_item',
          payload: {
            type: 'custom_tool_call',
            name: 'apply_patch',
            input: '*** Begin Patch\n*** Update File: src/app.js\n-old\n+new\n*** End Patch',
            call_id: 'c2',
          },
        },
        {
          timestamp: '2026-05-10T04:59:08.000Z',
          type: 'response_item',
          payload: { type: 'custom_tool_call_output', call_id: 'c2', output: 'Success. Updated 1 file.' },
        },
        { timestamp: '2026-05-10T04:59:09.000Z', type: 'compacted', payload: {} },
        { timestamp: '2026-05-10T04:59:10.000Z', type: 'response_item', payload: { type: 'reasoning', summary: [] } },
        { timestamp: '2026-05-10T04:59:11.000Z', type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'Xong.' } },
      ],
    });

    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 1);
    const s = res.office[0];
    assert.equal(s.toolCount, 2);
    assert.equal(s.errorCount, 0);
    assert.equal(s.steps.length, 2);
    assert.equal(s.steps[0].name, 'exec_command');
    assert.equal(s.steps[0].kind, 'term');
    assert.equal(s.steps[0].cmd, 'node --test');
    assert.equal(s.steps[0].done, true);
    assert.equal(s.steps[0].error, false);
    assert.equal(s.steps[1].name, 'apply_patch');
    assert.equal(s.steps[1].kind, 'edit');
    assert.equal(s.steps[1].file, 'src/app.js');
    assert.equal(s.steps[1].done, true);
    assert.ok(s.items.some((it) => it.role === 'system' && it.text.includes('compact')));

    // /api/session detail shape
    const det = cx.sessionDetail(id, tmp, NOW);
    assert.equal(det.id, id);
    assert.equal(det.cwd, '/tmp/demo-project');
    assert.equal(det.toolCount, 2);
    assert.equal(det.errorCount, 0);
    assert.ok(Array.isArray(det.items) && det.items.length > 0);
  });

  it('places idle sessions in history, scans only last 7 days, and ignores archived_sessions/', () => {
    const idOldIdle = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const idTooOld = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const idArchived = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

    writeRollout(tmp, NOW, {
      id: idOldIdle,
      daysAgo: 2,
      ageMs: serverMod.HELPERS.IDLE_MS + 60 * 1000,
      lines: [metaLine(idOldIdle), userMsg('Phiên cũ trong 7 ngày')],
    });
    writeRollout(tmp, NOW, {
      id: idTooOld,
      daysAgo: 8,
      ageMs: 8 * 24 * 3600 * 1000,
      lines: [metaLine(idTooOld), userMsg('Phiên quá 7 ngày')],
    });
    const archDir = path.join(tmp, 'archived_sessions');
    fs.mkdirSync(archDir, { recursive: true });
    fs.writeFileSync(
      path.join(archDir, `rollout-2026-05-10T10-00-00-${idArchived}.jsonl`),
      JSON.stringify(metaLine(idArchived)) + '\n',
      'utf8',
    );

    const res = cx.scan(NOW, tmp);
    assert.equal(res.office.length, 0);
    assert.equal(res.history.length, 1);
    assert.equal(res.history[0].id, idOldIdle);
    assert.equal(res.history[0].agent, 'codex');
  });

  it('bounds cold and appended tail reads while retaining previously observed state', () => {
    const reads = [];
    const { readRange, TAIL_BYTES } = serverMod.HELPERS;
    cx = codexMod.create({
      ...serverMod.HELPERS,
      readRange(file, start, length, raw) {
        if (raw) reads.push(length);
        return readRange(file, start, length, raw);
      },
    });
    const id = '12121212-1212-4212-8212-121212121212';
    const file = writeRollout(tmp, NOW, {
      id,
      lines: [
        metaLine(id), turnCtxLine({ model: 'model-A' }), userMsg('prompt 1'),
        turnCtxLine({ model: 'model-B' }),
        { type: 'event_msg', payload: { type: 'task_started' } },
        userMsg('prompt 2'),
      ],
    });
    const opts = { headBytes: 600, headMax: 600 };
    const check = () => {
      const [session] = cx.scan(NOW, tmp, opts).office;
      assert.equal(session.state, 'working');
      assert.equal(session.model, 'model-B');
      assert.equal(session.firstPrompt, 'prompt 1');
      assert.equal(session.lastPrompt, 'prompt 2');
    };
    check();
    reads.length = 0;

    const filler = JSON.stringify({ type: 'ignored', text: 'x'.repeat(1500) }) + '\n';
    fs.appendFileSync(file, filler.repeat(1500));
    const complete = JSON.stringify({ type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'Đã xong' } });
    const split = complete.indexOf('xong');
    fs.appendFileSync(file, complete.slice(0, split));
    fs.utimesSync(file, new Date(NOW), new Date(NOW));
    check();
    assert.deepEqual(reads, [TAIL_BYTES]);
    cx.clearCache();
    reads.length = 0;
    const [cold] = cx.scan(NOW + serverMod.HELPERS.WORKING_MS, tmp, opts).office;
    assert.deepEqual(reads, [TAIL_BYTES]);
    assert.equal(cold.model, 'model-A');
    assert.equal(cold.firstPrompt, 'prompt 1');
    // task_started nằm ngoài cửa sổ đuôi, task_complete chưa ghi xong: lượt vẫn đang chạy
    assert.equal(cold.state, 'working');

    fs.appendFileSync(file, complete.slice(split) + '\n');
    const [session] = cx.scan(NOW, tmp, opts).office;
    assert.equal(session.state, 'done');
    assert.equal(session.lastAnswer.text, 'Đã xong');
  });

  it('falls back to the rollout UUID and skips only malformed tool records', () => {
    const id = '14141414-1414-4414-8414-141414141414';
    writeRollout(tmp, NOW, {
      id,
      lines: [
        metaLine('invalid'),
        { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":[{"toString":null}]}' } },
        { type: 'response_item', payload: { type: 'function_call', name: { toString: null } } },
        { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":["node","--version"]}' } },
        { type: 'response_item', payload: {
          type: 'custom_tool_call', name: 'apply_patch',
          input: '*** Begin Patch\n*** Update File: a.js\n-a\n+A\n*** Update File: b.js\n-b\n+B\n*** End Patch',
        } },
        assistantMsg('Đã xong.'),
        { type: 'event_msg', payload: { type: 'task_complete' } },
      ],
    });
    const [session] = cx.scan(NOW, tmp).office;
    assert.equal(session.id, id);
    assert.equal(cx.sessionDetail(id, tmp, NOW).id, id);
    assert.equal(session.state, 'done');
    assert.deepEqual(session.steps.map((step) => step.cmd), ['node --version', 'Patch 2 tệp']);
    assert.equal(session.steps[1].kind, 'other');
    assert.equal(session.steps[1].file, undefined);
  });

  it('ignores notes and drops details for deleted or expired rollouts', () => {
    const id = '13131313-1313-4313-8313-131313131313';
    const lines = [metaLine(id), userMsg('Phiên thử')];
    writeRollout(tmp, NOW, { id, lines, filename: 'notes.jsonl' });
    assert.deepEqual(cx.scan(NOW, tmp).office, []);
    const file = writeRollout(tmp, NOW, { id, lines });
    assert.equal(cx.scan(NOW, tmp).office[0].id, id);
    fs.unlinkSync(file);
    assert.equal(cx.sessionDetail(id, tmp, NOW), null);

    writeRollout(tmp, NOW, { id, lines, daysAgo: 6 });
    assert.equal(cx.scan(NOW, tmp).office[0].id, id);
    const tomorrow = new Date(NOW);
    tomorrow.setDate(tomorrow.getDate() + 1);
    assert.deepEqual(cx.scan(+tomorrow, tmp).history, []);
    assert.equal(cx.sessionDetail(id, tmp, +tomorrow), null);
  });

  it('closeSession lookup ignores a registered Codex rollout without signaling a process', (t) => {
    const codexId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    t.mock.method(os, 'homedir', () => tmp);
    const kill = t.mock.method(process, 'kill', () => { throw new Error('Unexpected process.kill'); });
    const now = Date.now();
    writeRollout(path.join(tmp, '.codex'), now, { id: codexId, lines: [metaLine(codexId)] });
    assert.ok(serverMod.scan().office.some((s) => s.id === codexId && s.agent === 'codex'));
    assert.equal(serverMod.sessionDetail(codexId).id, codexId);
    assert.equal(serverMod.closeSession(codexId).code, 404);
    assert.equal(kill.mock.callCount(), 0);
  });

  it('preserves Claude wording in deriveState and askOf while using Codex wording for codex', () => {
    const now = NOW;
    const claudeQ = serverMod.deriveState(
      { agent: 'claude', live: null, lastActive: now - 20000, lastConv: { kind: 'assistant-text', text: 'Tiếp tục?' }, pendingTool: null },
      now,
    );
    assert.equal(claudeQ.state, 'needs-you');
    assert.equal(claudeQ.why, 'Claude vừa hỏi bro');

    const claudeAsk = serverMod.askOf(
      { agent: 'claude', live: null, lastConv: { kind: 'assistant-text', text: 'Tiếp tục?' }, pendingTool: null },
      { lastAnswer: { text: 'Tiếp tục?' } },
    );
    assert.equal(claudeAsk.title, 'Claude hỏi bro');

    const codexAsk = serverMod.askOf(
      { agent: 'codex', live: null, lastConv: { kind: 'assistant-text', text: 'Tiếp tục?' }, pendingTool: null },
      { lastAnswer: { text: 'Tiếp tục?' } },
    );
    assert.equal(codexAsk.title, 'Codex hỏi bro');
  });
});
