'use strict';
/*
 * Hỗ trợ đọc log phiên OpenAI Codex (~/.codex) cho Session Hub.
 * - Chỉ ĐỌC file của Codex (sessions/YYYY/MM/DD/rollout-*.jsonl và session_index.jsonl). Không ghi, sửa, xóa.
 * - Dùng lại các helper và hằng số từ server.js qua create(helpers) để không viết lại logic chung.
 * - Codex không có file trạng thái theo tiến trình (sessions/<pid>.json), nên mọi trạng thái đều là suy đoán (guess: true).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_RE = new RegExp('^' + UUID + '$', 'i');
const ROLLOUT_RE = new RegExp(String.raw`^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-(` + UUID + String.raw`)\.jsonl$`, 'i');
const PATCH_FILE_RE = /^\*\*\* (?:Update|Add|Delete) File:\s*(.+)$/m;

function idFromFilename(file) {
  const base = path.basename(file);
  const m = ROLLOUT_RE.exec(base);
  return m ? m[1] : path.basename(file, '.jsonl');
}

function isInjectedUserText(text) {
  if (typeof text !== 'string') return true;
  const t = text.trimStart();
  return !t || t.startsWith('<environment_context') || t.startsWith('# AGENTS.md instructions');
}

function firstNonEmptyLine(s) {
  if (typeof s !== 'string') return '';
  for (const raw of s.split('\n')) {
    const l = raw.trim();
    if (l) return l;
  }
  return '';
}

function patchSummary(input) {
  if (typeof input !== 'string') return '';
  const m = PATCH_FILE_RE.exec(input);
  if (m) return m[0].trim();
  return firstNonEmptyLine(input);
}

function extractMessageText(content, role, cleanUserText) {
  if (typeof content === 'string') {
    if (role === 'user') return isInjectedUserText(content) ? '' : cleanUserText(content);
    return content.trim();
  }
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const b of content) {
    if (!b || typeof b.text !== 'string') continue;
    if (role === 'user') {
      if (b.type !== 'input_text' && b.type !== 'text') continue;
      if (isInjectedUserText(b.text)) continue;
      const cleaned = cleanUserText(b.text);
      if (cleaned) parts.push(cleaned);
    } else if (role === 'assistant') {
      if (b.type !== 'output_text' && b.type !== 'text') continue;
      const trimmed = b.text.trim();
      if (trimmed) parts.push(trimmed);
    }
  }
  return parts.join(role === 'user' ? ' ' : '\n\n');
}

function extractTokens(info) {
  if (!info || typeof info !== 'object') return { tokens: null, ctx: null };
  let tokens = null;
  const u = info.total_token_usage;
  if (u && typeof u === 'object') {
    const inp = Number.isFinite(u.input_tokens) ? u.input_tokens : 0;
    const cached = Number.isFinite(u.cached_input_tokens) ? u.cached_input_tokens : 0;
    const out = Number.isFinite(u.output_tokens) ? u.output_tokens : 0;
    tokens = { tok: Math.max(0, inp - cached) + out, out, cacheRead: cached };
  }
  let ctx = null;
  const last = info.last_token_usage;
  const win = info.model_context_window;
  const used = last?.input_tokens;
  if (Number.isFinite(used) && used >= 0 && Number.isFinite(win) && win > 0) {
    ctx = { used, window: win, pct: Math.min(100, Math.round((used / win) * 100)) };
  }
  return { tokens, ctx };
}

function defaultRoot() {
  return path.join(os.homedir(), '.codex');
}

// Tìm các file rollout trong 7 ngày dương lịch gần nhất theo tên thư mục sessions/YYYY/MM/DD
function findRollouts(codexRoot, now = Date.now()) {
  const root = codexRoot || defaultRoot();
  const sdir = path.join(root, 'sessions');
  try {
    if (!fs.statSync(sdir).isDirectory()) return [];
  } catch {
    return [];
  }
  // shortcut: chỉ quét 7 ngày gần nhất, session mở lâu hơn sẽ không hiện; nới khi cần
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const yyyy = String(d.getFullYear());
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const dayDir = path.join(sdir, yyyy, mm, dd);
    let names;
    try { names = fs.readdirSync(dayDir, { withFileTypes: true }); } catch { continue; }
    for (const entry of names) {
      if (!entry.isFile() || !ROLLOUT_RE.test(entry.name)) continue;
      out.push(path.join(dayDir, entry.name));
    }
  }
  return out;
}

function create(H) {
  const {
    readRange, parseLines, cut, cleanUserText, endsWithQuestion,
    askOf, moodOf, activityOf, toolVerb,
    HEAD_BYTES, HEAD_MAX, TAIL_BYTES, WORKING_MS, PENDING_MS, IDLE_MS,
    TAIL_ITEMS, STEPS_KEEP, STEP_MAX, OUT_MAX, ANSWER_MAX,
  } = H;

  const indexCache = new Map(); // indexFile -> { mtimeMs, size, titles: Map }
  const fileCache = new Map();  // file -> { mtimeMs, size, head, tail, id }
  const idToFile = new Map();   // sessionId -> file

  // Đọc ~/.codex/session_index.jsonl (cache theo mtime/size), trả về Map id -> thread_name
  function readSessionIndex(codexRoot) {
    const file = path.join(codexRoot || defaultRoot(), 'session_index.jsonl');
    let st;
    try { st = fs.statSync(file); } catch { return new Map(); }
    const cached = indexCache.get(file);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.titles;
    const titles = new Map();
    try {
      const objs = parseLines(fs.readFileSync(file, 'utf8'), false, false);
      for (const o of objs) {
        if (!o || typeof o.id !== 'string') continue;
        if (typeof o.thread_name === 'string' && o.thread_name.trim()) {
          titles.set(o.id, cut(o.thread_name.trim(), 300));
        }
      }
    } catch { /* bỏ qua nếu file đang ghi dở */ }
    indexCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, titles });
    return titles;
  }

  function parseArgs(raw) {
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : { _raw: raw };
      } catch {
        return { _raw: raw };
      }
    }
    return raw && typeof raw === 'object' ? raw : {};
  }

  function toolSummaryOf(p, args, cmd) {
    if (p.type === 'custom_tool_call') {
      return cut(patchSummary(p.input || '').replace(/\s+/g, ' ').trim(), 160);
    }
    if (cmd) return cut(cmd.replace(/\s+/g, ' ').trim(), 160);
    if (typeof args.file_path === 'string') return path.basename(args.file_path);
    if (typeof args.path === 'string') return path.basename(args.path);
    const v = args.pattern || args.query || args.url || args.description || args.explanation || args._raw;
    if (typeof v === 'string') return cut(v.replace(/\s+/g, ' ').trim(), 160);
    return cut(JSON.stringify(args), 160);
  }

  function stepOf(p, ts) {
    const n = p.name;
    if (typeof n !== 'string' || !n || (p.call_id != null && typeof p.call_id !== 'string')) return null;
    const custom = p.type === 'custom_tool_call';
    if (custom && p.input != null && typeof p.input !== 'string') return null;
    const args = custom ? {} : parseArgs(p.arguments);
    const command = args.cmd ?? args.command;
    const isArgv = Array.isArray(command) && command.every((arg) => typeof arg === 'string');
    if (command != null && typeof command !== 'string' && !isArgv) return null;
    const cmd = isArgv ? command.join(' ') : command;
    const sum = toolSummaryOf(p, args, cmd);
    const str = (v, m) => typeof v === 'string' ? cut(v, m) : '';
    const st = { id: p.call_id || null, name: n, ts, summary: sum, kind: 'other', title: toolVerb(n, sum), done: false, error: false };

    if (p.type === 'custom_tool_call') {
      const raw = typeof p.input === 'string' ? p.input : '';
      if (n === 'apply_patch') {
        const files = [...raw.matchAll(new RegExp(PATCH_FILE_RE.source, 'gm'))];
        if (files.length > 1) {
          st.summary = st.cmd = 'Patch ' + files.length + ' tệp';
          st.title = toolVerb(n, st.summary);
          return st;
        }
        const fm = files[0];
        if (fm) {
          const oldLines = [];
          const newLines = [];
          for (const l of raw.split('\n')) {
            if (l.startsWith('-') && !l.startsWith('---')) oldLines.push(l.slice(1));
            else if (l.startsWith('+') && !l.startsWith('+++')) newLines.push(l.slice(1));
          }
          st.kind = 'edit';
          st.file = str(fm[1].trim(), 300);
          st.old = str(oldLines.join('\n'), STEP_MAX);
          st.new = str(newLines.join('\n'), STEP_MAX);
          return st;
        }
      }
      st.cmd = str(sum || raw, STEP_MAX);
      return st;
    }

    if (/^(exec_command|shell_command|shell|write_stdin)$/.test(n)) {
      st.kind = 'term';
      st.cmd = str(cmd || args.chars || args._raw || '', STEP_MAX);
      st.desc = str(args.description || args.justification || '', 160);
    } else if (/^(read_file|view_image)$/.test(n)) {
      st.kind = 'read';
      st.file = str(args.file_path || args.path || '', 300);
    } else if (/^(grep_files|find_files|list_dir)$/.test(n)) {
      st.kind = 'search';
      st.cmd = str(args.pattern || args.query || args.path || '', 300);
    } else if (/^(web_search|search_web)$/.test(n)) {
      st.kind = 'web';
      st.cmd = str(args.query || args.url || '', 400);
    } else {
      st.cmd = sum;
    }
    return st;
  }

  // Phân tích phần đầu file: session_meta, turn_context, tin nhắn người dùng đầu tiên
  function parseHead(file, size, opts) {
    const headBytes = (opts && opts.headBytes) || HEAD_BYTES;
    const headMax = (opts && opts.headMax) || HEAD_MAX;
    const h = {
      id: null, cwd: null, firstPrompt: null, gitBranch: null,
      originator: null, source: null, model: null, approvalPolicy: null,
      firstTs: null, exhausted: false,
    };
    if (!size) { h.exhausted = true; return h; }
    let len = Math.min(size, headBytes);
    for (;;) {
      const objs = parseLines(readRange(file, 0, len), false, len < size);
      for (const o of objs) {
        const ts = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) || null : null;
        if (!h.firstTs && ts) h.firstTs = ts;
        const p = o.payload;
        if (!p || typeof p !== 'object') continue;
        if (o.type === 'session_meta') {
          if (!h.id && typeof p.id === 'string' && UUID_RE.test(p.id)) h.id = p.id;
          if (!h.cwd && typeof p.cwd === 'string') h.cwd = p.cwd;
          if (!h.originator && typeof p.originator === 'string') h.originator = p.originator;
          if (!h.source && typeof p.source === 'string') h.source = p.source;
          if (!h.gitBranch && p.git && typeof p.git.branch === 'string') h.gitBranch = p.git.branch;
          if (!h.firstTs && typeof p.timestamp === 'string') h.firstTs = Date.parse(p.timestamp) || null;
        } else if (o.type === 'turn_context') {
          if (!h.cwd && typeof p.cwd === 'string') h.cwd = p.cwd;
          if (typeof p.model === 'string') h.model = p.model;
          if (typeof p.approval_policy === 'string') h.approvalPolicy = p.approval_policy;
        } else if (o.type === 'response_item' && p.type === 'message' && p.role === 'user') {
          if (!h.firstPrompt) {
            const txt = extractMessageText(p.content, 'user', cleanUserText);
            if (txt) h.firstPrompt = cut(txt, 300);
          }
        }
      }
      if ((h.cwd && h.firstPrompt) || len >= size || len >= headMax) {
        if (len >= headMax) h.exhausted = true;
        break;
      }
      len = Math.min(size, len * 4, headMax);
    }
    return h;
  }

  // Phân tích các dòng đuôi log thành trạng thái, các bước, hội thoại và token
  function analyzeTail(objs, previous) {
    const t = previous ? { ...previous, items: [...previous.items], steps: [...previous.steps] } : {
      items: [], firstPrompt: null, lastPrompt: null, cwd: null, model: null, approvalPolicy: null,
      lastConv: null, lastAssistant: null, pendingTool: null, toolCount: 0, errorCount: 0,
      steps: [], lastAnswer: null, turnStart: null, turnTools: 0,
      lastErrorTs: null, compactTs: null,
      turnOpen: false, hasTurnInfo: false, tokens: null, ctx: null,
    };
    const pending = new Map(previous?.pending);

    for (const o of objs) {
      if (!o || typeof o !== 'object') continue;
      const ts = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) || null : null;
      const p = o.payload;

      if (t.items.length > TAIL_ITEMS) t.items.shift();
      if (o.type === 'compacted') {
        t.items.push({ role: 'system', text: '— đã nén ngữ cảnh (compact) —', ts });
        t.compactTs = ts;
        continue;
      }
      if (!p || typeof p !== 'object') continue;

      if (o.type === 'session_meta') {
        if (typeof p.cwd === 'string') t.cwd = p.cwd;
        continue;
      }

      if (o.type === 'turn_context') {
        if (typeof p.cwd === 'string') t.cwd = p.cwd;
        if (typeof p.model === 'string') t.model = p.model;
        if (typeof p.approval_policy === 'string') t.approvalPolicy = p.approval_policy;
        continue;
      }

      if (o.type === 'event_msg') {
        // lượt mới bắt đầu hoặc lượt đã đóng: tool chưa có output của lượt trước không còn chờ duyệt
        if (p.type === 'task_started' || p.type === 'task_complete' || p.type === 'turn_aborted') pending.clear();
        if (p.type === 'task_started') {
          t.lastAssistant = null;
          t.turnOpen = true;
          t.hasTurnInfo = true;
          t.turnStart = ts;
          t.turnTools = 0;
        } else if (p.type === 'task_complete' || p.type === 'turn_aborted') {
          t.turnOpen = false;
          t.hasTurnInfo = true;
          if (p.type === 'task_complete' && typeof p.last_agent_message === 'string' && p.last_agent_message.trim()) {
            const msg = p.last_agent_message.trim();
            if (t.lastAssistant?.text !== msg) {
              t.lastAnswer = { text: cut(msg, ANSWER_MAX), ts };
              t.lastConv = t.lastAssistant = { kind: 'assistant-text', text: msg, ts };
              const prevIt = t.items[t.items.length - 1];
              const cutMsg = cut(msg);
              if (!prevIt || prevIt.role !== 'assistant' || prevIt.text !== cutMsg) {
                t.items.push({ role: 'assistant', text: cutMsg, ts });
              }
            }
          }
        } else if (p.type === 'token_count' && p.info && typeof p.info === 'object') {
          const tk = extractTokens(p.info);
          t.tokens = tk.tokens;
          t.ctx = tk.ctx;
        }
        continue;
      }

      if (o.type === 'response_item') {
        if (p.type === 'message') {
          if (p.role === 'user') {
            const txt = extractMessageText(p.content, 'user', cleanUserText);
            if (!txt) continue;
            t.lastPrompt = cut(txt, 300);
            t.firstPrompt ||= t.lastPrompt;
            t.lastAssistant = null;
            t.items.push({ role: 'user', text: cut(txt), ts });
            t.lastConv = { kind: 'user', ts };
            t.turnStart = ts;
            t.turnTools = 0;
          } else if (p.role === 'assistant') {
            const txt = extractMessageText(p.content, 'assistant', cleanUserText);
            if (!txt) continue;
            t.items.push({ role: 'assistant', text: cut(txt), ts });
            const prev = t.lastConv && t.lastConv.kind === 'assistant-text' && t.lastAnswer ? t.lastAnswer.text + '\n\n' : '';
            t.lastAnswer = { text: cut(prev + txt, ANSWER_MAX), ts };
            t.lastConv = t.lastAssistant = { kind: 'assistant-text', text: txt, ts };
          }
          // bỏ qua developer và các role khác
        } else if (p.type === 'function_call' || p.type === 'custom_tool_call') {
          const st = stepOf(p, ts);
          if (!st) continue;
          const { name, summary: sum } = st;
          t.toolCount++;
          t.turnTools++;
          t.items.push({ role: 'tool', name, text: sum, ts });
          t.steps.push(st);
          if (t.steps.length > STEPS_KEEP) t.steps.shift();
          pending.set(p.call_id || Symbol(), { name, ts, step: st });
          t.lastConv = { kind: 'tool-use', name, summary: sum, ts };
        } else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
          if (p.call_id != null && typeof p.call_id !== 'string') continue;
          if (p.call_id) pending.delete(p.call_id);
          const rawOut = typeof p.output === 'string' ? p.output : p.output == null ? '' : JSON.stringify(p.output);
          t.items.push({ role: 'result', error: false, text: cut(rawOut.replace(/\s+/g, ' ').trim(), 200), ts });
          const index = p.call_id ? t.steps.findIndex((step) => step.id === p.call_id) : -1;
          if (index >= 0) {
            t.steps[index] = { ...t.steps[index], done: true, out: cut(rawOut.replace(/\r/g, ''), OUT_MAX) };
          }
          t.lastConv = { kind: 'tool-result', ts };
        }
        // reasoning và các loại khác: bỏ qua
      }
    }

    t.pending = pending;
    t.pendingTool = null;
    for (const tool of pending.values()) {
      if (tool.ts !== null && (!t.pendingTool || tool.ts < t.pendingTool.ts)) t.pendingTool = tool;
    }
    t.items = t.items.slice(-TAIL_ITEMS);
    return t;
  }

  function parseTail(file, size, opts, previous) {
    const tailBytes = opts?.tailBytes || TAIL_BYTES;
    const resume = previous?.offset || 0;
    // shortcut: bỏ đoạn giữa ngoài cửa sổ đuôi; mở rộng nếu cần khôi phục chính xác sau khi bỏ lỡ lượt.
    const start = Math.max(resume, size - tailBytes);
    const text = size > start ? readRange(file, start, size - start, true) : Buffer.alloc(0);
    const lastNewline = text.lastIndexOf(10);
    const lines = parseLines(text.subarray(0, lastNewline + 1).toString('utf8'), start > resume, false);
    const final = start > resume && lastNewline === -1
      ? [] : parseLines(text.subarray(lastNewline + 1).toString('utf8'), false, false);
    const tail = analyzeTail(lines.concat(final), previous?.tail);
    // đuôi bị cắt mà không thấy task_started / task_complete: lượt đang chạy dài hơn cửa sổ đọc
    if (!previous && start > 0 && !tail.hasTurnInfo) { tail.turnOpen = true; tail.hasTurnInfo = true; }
    return { tail, offset: start + (final.length ? text.length : lastNewline + 1) };
  }

  function waitingForApproval(s, now) {
    return s.pendingTool?.ts != null && now - s.pendingTool.ts > PENDING_MS && s.approvalPolicy !== 'never';
  }

  // Suy trạng thái Codex (luôn đánh dấu guess: true vì không có file tiến trình)
  function deriveCodexState(s, now) {
    const age = now - s.lastActive;
    const lc = s.lastAssistant;
    const idleWhy = 'Không hoạt động hơn ' + Math.round(IDLE_MS / 60000) + ' phút';
    if (age > IDLE_MS) return { state: 'idle', why: idleWhy, guess: true };
    // chờ duyệt xảy ra giữa lượt (lượt vẫn mở), nên phải xét trước nhánh working
    if (waitingForApproval(s, now)) {
      return {
        state: 'needs-you',
        why: 'Tool ' + s.pendingTool.name + ' chưa có kết quả: Codex có thể đang chờ duyệt quyền, tool chạy lâu, hoặc session đã đóng',
        guess: true,
      };
    }
    if (s.turnOpen) return { state: 'working', why: activityOf(s.lastConv) || 'Đang chạy', guess: true };
    if (lc && lc.kind === 'assistant-text' && endsWithQuestion(lc.text)) return { state: 'needs-you', why: 'Codex vừa hỏi anh', guess: true };
    if (!s.hasTurnInfo && age < WORKING_MS) return { state: 'working', why: activityOf(s.lastConv) || 'Log vừa thay đổi', guess: true };
    if (lc) return { state: 'done', why: 'Codex đã trả lời xong (theo log)', guess: true };
    return { state: 'done', why: 'Không thấy lượt nào đang chạy', guess: true };
  }

  function readCached(file, st, opts) {
    let c = fileCache.get(file);
    if (!c || c.ino !== st.ino || c.mtimeMs !== st.mtimeMs || c.size !== st.size) {
      // shortcut: file cùng inode tăng kích thước được xem là ghi nối tiếp; kiểm tra đoạn cũ nếu Codex bắt đầu ghi đè log.
      const previous = c && c.ino === st.ino && st.size > c.size ? c : null;
      const savedHead = previous?.head;
      const head = savedHead && (savedHead.exhausted || (savedHead.cwd && savedHead.firstPrompt)) ? savedHead : parseHead(file, st.size, opts);
      const { tail, offset } = parseTail(file, st.size, opts, previous);
      const id = head.id || idFromFilename(file);
      c = { ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, head, tail, offset, id };
      fileCache.set(file, c);
    }
    return c;
  }

  function currentFiles(root, now) {
    const files = new Set(findRollouts(root, now));
    for (const file of fileCache.keys()) if (!files.has(file)) fileCache.delete(file);
    for (const [id, file] of idToFile) if (!files.has(file)) idToFile.delete(id);
    return files;
  }

  // Quét toàn bộ session Codex trong 7 ngày gần nhất, trả về { office, history, today }
  function scan(now = Date.now(), codexRoot, opts) {
    const root = codexRoot || defaultRoot();
    const todayStart = new Date(new Date(now).toDateString()).getTime();
    const office = [];
    const history = [];
    const today = { tok: 0, out: 0, sessions: 0 };
    const files = currentFiles(root, now);
    idToFile.clear();
    if (!files.size) return { office, history, today };

    const titles = readSessionIndex(root);

    // Duyệt file mới hơn trước nếu trùng id
    const entries = [];
    for (const file of files) {
      try {
        const st = fs.statSync(file);
        if (st.isFile()) entries.push({ file, st });
      } catch { /* bỏ qua */ }
    }
    entries.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);

    for (const { file, st } of entries) {
      let c;
      try { c = readCached(file, st, opts); } catch { continue; }
      const id = c.id;
      if (idToFile.has(id)) continue;
      idToFile.set(id, file);

      const cwd = c.tail.cwd || c.head.cwd || null;
      const threadName = titles.get(id) || null;
      const firstPrompt = c.head.firstPrompt || c.tail.firstPrompt;
      const lastPrompt = c.tail.lastPrompt || firstPrompt || null;
      const title = threadName || firstPrompt || '(chưa có tin nhắn)';
      const lastActive = st.mtimeMs;
      const approvalPolicy = c.tail.approvalPolicy || c.head.approvalPolicy || null;
      const model = c.tail.model || c.head.model || null;

      const s = {
        agent: 'codex',
        id,
        cwd,
        project: cwd ? path.basename(cwd) : '?',
        title,
        aiTitle: threadName,
        firstPrompt,
        lastPrompt,
        gitBranch: c.head.gitBranch || null,
        originator: c.head.originator || null,
        entrypoint: c.head.originator || c.head.source || null,
        startedAt: c.head.firstTs || st.birthtimeMs,
        lastActive,
        size: st.size,
        live: null,
        lastConv: c.tail.lastConv,
        lastAssistant: c.tail.lastAssistant,
        pendingTool: c.tail.pendingTool,
        turnOpen: c.tail.turnOpen,
        hasTurnInfo: c.tail.hasTurnInfo,
        approvalPolicy,
      };
      Object.assign(s, deriveCodexState(s, now));

      const inOffice = now - lastActive < IDLE_MS;
      if (st.mtimeMs >= todayStart) {
        today.sessions++;
        if (c.tail.tokens) {
          // shortcut: session Codex chạy qua nửa đêm được cộng nguyên tổng token vào hôm nay
          today.tok += c.tail.tokens.tok;
          today.out += c.tail.tokens.out;
        }
      }

      if (inOffice) {
        s.tokens = c.tail.tokens;
        s.model = model;
        s.ctx = c.tail.ctx;
        s.activity = s.state === 'working' ? activityOf(c.tail.lastConv) : null;
        s.items = c.tail.items;
        s.toolCount = c.tail.toolCount;
        s.errorCount = 0;
        s.subagents = [];
        s.subagentTotal = 0;
        s.subTokens = 0;
        s.ask = s.state === 'needs-you'
          ? askOf({ ...s, lastConv: s.lastAssistant, pendingTool: waitingForApproval(s, now) ? s.pendingTool : null }, { lastAnswer: null })
          : null;
        s.mood = moodOf(s, c.tail, now);
        s.steps = c.tail.steps;
        s.lastAnswer = c.tail.lastAnswer;
        s.turnStart = c.tail.turnStart;
        delete s.lastConv;
        delete s.lastAssistant;
        delete s.pendingTool;
        delete s.turnOpen;
        delete s.hasTurnInfo;
        delete s.approvalPolicy;
        office.push(s);
      } else {
        history.push({
          agent: 'codex',
          id,
          cwd: s.cwd,
          project: s.project,
          title: s.title,
          aiTitle: s.aiTitle,
          firstPrompt,
          lastPrompt: s.lastPrompt,
          gitBranch: s.gitBranch,
          originator: s.originator,
          lastActive,
          size: st.size,
        });
      }
    }

    return { office, history, today };
  }

  function sessionDetail(id, codexRoot, now = Date.now()) {
    currentFiles(codexRoot, now);
    const file = idToFile.get(id);
    if (!file) return null;
    const c = fileCache.get(file);
    if (!c) return null;
    const titles = readSessionIndex(codexRoot);
    const title = titles.get(id) || c.head.firstPrompt || c.tail.firstPrompt || '(chưa có tin nhắn)';
    return {
      id,
      items: c.tail.items,
      title,
      lastPrompt: c.tail.lastPrompt || c.head.firstPrompt || null,
      cwd: c.tail.cwd || c.head.cwd || null,
      toolCount: c.tail.toolCount,
      errorCount: 0,
    };
  }

  function clearCache() {
    fileCache.clear();
    idToFile.clear();
    indexCache.clear();
  }

  return {
    scan,
    sessionDetail,
    readSessionIndex,
    parseHead,
    parseTail,
    analyzeTail,
    stepOf,
    deriveCodexState,
    clearCache,
  };
}

module.exports = {
  create,
  defaultRoot,
  findRollouts,
  idFromFilename,
  isInjectedUserText,
  extractMessageText,
  extractTokens,
};
