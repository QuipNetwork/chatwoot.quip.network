// Quip buttons for Chatwoot's reply box (docs/chatwoot-plan.md, sections 8 and 9).
//
// Chatwoot loads this on every page of the agent app, through its DASHBOARD_SCRIPTS setting (desk/README.md).
// On a ticket it adds a row of buttons above the reply box: send to triage, Ask bot (a fresh bot note with the
// next reply drafted), Use draft (puts the bot's latest suggested reply into the reply box, never sends), and for
// the Triage team, file a new engineering issue (in a box holding the title the bot drafted, to edit first),
// attach to one, accept or reject the bot's match, undo, and hand back. On every page it
// adds a Handbook item to the left sidebar, opening the support team's handbook (the bot's /handbook page, which desk.quip.network proxies to the bot; it shows only to people signed in to Chatwoot).
// Administrators also get a Support reports item under it (/handbook/reports).
//
// A click does what the person could do by hand, through Chatwoot's own API with their own session: it adds
// a private note (the bot reads `/eng ...` notes, and checks who wrote them) or runs one of the macros. The
// bot is never called from here and nothing leaves Chatwoot.
//
// It has to feel instant, and a call to Chatwoot's server takes about 400 ms. So:
//   - what to show is read from the copy of the ticket Chatwoot's own page already holds and keeps up to date
//     (its store). That is internal to Chatwoot, so every read falls back to the API, which is slower but public;
//   - a click never waits: the row changes at once to what the click will cause, the server is called behind
//     it, and the row is put back with a message if the call fails;
//   - the buttons are made once and only shown, hidden or relabelled, so a redraw can never swallow a click.
//
// It must never break the agent app: everything is wrapped, and a failure shows nothing. The one fragile
// part is where the row sits (the `reply-box` class). If that is gone the row floats at the top right, and
// the macros in the ticket's side panel always work without this script.
(() => {
  "use strict";
  if (window.__quipDesk) return;
  window.__quipDesk = true;

  const CFG = {
    triageTeam: "triage",
    supportTeam: "support",
    labels: { knownIssue: "known-issue", engineering: "engineering" },
    issueAttribute: "linear_issue",
    titleAttribute: "issue_title", // the title the bot drafted for a new issue (src/chatwoot/issueDraft.ts)
    maxTitle: 200,
    suggestedAttribute: "suggested_issue", // the issue behind known-issue, set by the bot's note
    draftAttribute: "bot_draft_note", // the bot note whose suggested reply is current; only the bot sets it
    sensitiveLabel: "sensitive", // a person marked the ticket sensitive: Use draft isn't offered
    answerMs: window.__quipDeskAnswerMs || 60000, // how long to wait for the bot's answer to a command before saying so
    askAnswerMs: window.__quipDeskAskAnswerMs || 180000, // Ask bot runs the AI, so its note takes longer
    macros: { toTriage: "Send to triage", handBack: "Hand back to mods", notAnIssue: "Not an issue" },
    minReason: 10,
    hopeMs: 10000, // how long the row shows what a click should cause before believing the server instead
    cacheMs: 300000,
    pollMs: 20000, // only used when Chatwoot's own copy of the ticket can't be read
    // The support team's handbook. The Chatwoot host proxies /handbook* to the bot, and the bot checks the
    // reader's Chatwoot sign-in cookie, so it has to be opened on this host, not on the bot's own address.
    handbookUrl: "https://desk.quip.network/handbook",
    // The support reports, for administrators only (the bot checks that too).
    reportsUrl: "https://desk.quip.network/handbook/reports",
    // The shared queue: a "Needs reply" folder (a Chatwoot custom filter) of open tickets with the needs-reply label.
    // Folders belong to one person and only they can make one, so the script makes it for whoever is signed in.
    folder: { name: "Needs reply", label: "needs-reply", status: "open" },
  };
  const NAV_ID = "quip-desk-handbook";
  const REPORTS_ID = "quip-desk-reports";
  const BAR_ID = "quip-desk-bar";
  const STYLE_ID = "quip-desk-style";
  const CSS = `
#${BAR_ID}{font:inherit;font-size:12.5px;line-height:1.3;color:inherit;padding:8px 12px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);max-width:100%;box-sizing:border-box}
#${BAR_ID}[hidden],#${BAR_ID} [hidden]{display:none!important}
#${BAR_ID}.quip-desk-floating{position:fixed;top:64px;right:24px;z-index:50;max-width:440px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.18)}
#${BAR_ID} .quip-desk-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
#${BAR_ID} button{font:inherit;color:inherit;background:transparent;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:8px;padding:4px 10px;min-height:28px;cursor:pointer;white-space:nowrap;user-select:none;touch-action:manipulation;transition:background-color .08s ease-out,transform .05s ease-out}
#${BAR_ID} .quip-desk-picks{flex-direction:column;align-items:stretch;flex-wrap:nowrap;max-height:240px;overflow-y:auto;overscroll-behavior:contain}
#${BAR_ID} .quip-desk-picks button{white-space:normal;text-align:left;overflow-wrap:anywhere;width:100%}
#${BAR_ID} button:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
#${BAR_ID} button:active{background:color-mix(in srgb,currentColor 18%,transparent);transform:translateY(1px)}
#${BAR_ID} button.quip-desk-primary{background:color-mix(in srgb,currentColor 12%,transparent);font-weight:600}
#${BAR_ID} button.quip-desk-primary:active{background:color-mix(in srgb,currentColor 22%,transparent)}
#${BAR_ID} input{font:inherit;color:inherit;background:transparent;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:8px;padding:4px 10px;min-height:28px;flex:1 1 220px;min-width:0}
#${BAR_ID} .quip-desk-link{display:inline-flex;align-items:center;min-height:28px}
#${BAR_ID} button:focus-visible,#${BAR_ID} input:focus-visible,#${BAR_ID} a:focus-visible{outline:2px solid color-mix(in srgb,currentColor 55%,transparent);outline-offset:1px}
#${BAR_ID} a{color:inherit;text-decoration:underline;white-space:nowrap}
#${BAR_ID} .quip-desk-status{opacity:.8;overflow-wrap:anywhere}
#${BAR_ID} .quip-desk-status:empty{display:none}
#${BAR_ID} .quip-desk-hint{opacity:.6}
@media (prefers-reduced-motion:reduce){#${BAR_ID} button{transition:none}#${BAR_ID} button:active{transform:none}}
@media (pointer:coarse){#${BAR_ID} button,#${BAR_ID} .quip-desk-link{min-height:44px;min-width:44px}#${BAR_ID} input{min-height:44px}}
@media (pointer:coarse),(max-width:640px){#${BAR_ID} input{font-size:16px;flex-basis:100%}}
#${NAV_ID}>a,#${REPORTS_ID}>a{display:flex;align-items:center;gap:8px;min-height:32px;padding:0 8px;border-radius:8px;color:inherit;text-decoration:none}
#${NAV_ID}>a:hover,#${REPORTS_ID}>a:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
@media (pointer:coarse){#${NAV_ID}>a,#${REPORTS_ID}>a{min-height:44px}}
`;
  const lower = (v) => String(v || "").toLowerCase();

  // --- Chatwoot's API, as the signed-in agent ---------------------------------------------------------

  /** The agent's own session, from the cookie Chatwoot's app keeps. Null when signed out. */
  function session() {
    const raw = document.cookie.split("; ").find((c) => c.startsWith("cw_d_session_info="));
    if (!raw) return null;
    try {
      const s = JSON.parse(decodeURIComponent(raw.slice(raw.indexOf("=") + 1)));
      if (!s["access-token"] || !s.client || !s.uid) return null;
      return { "access-token": s["access-token"], client: s.client, uid: s.uid, "token-type": s["token-type"] || "Bearer", expiry: String(s.expiry || "") };
    } catch {
      return null;
    }
  }

  async function api(method, path, body) {
    const headers = session();
    if (!headers) throw new Error("You're signed out of Chatwoot. Reload the page.");
    const res = await fetch(`/api/v1${path}`, {
      method,
      headers: body ? { ...headers, "content-type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`Chatwoot answered ${res.status}. Check the ticket, then try again.`);
    return res.json().catch(() => null);
  }

  // --- What Chatwoot's own page already knows (instant; internal, so every read can come back empty) ----

  function store() {
    try {
      const s = document.querySelector("#app").__vue_app__.config.globalProperties.$store;
      return s && s.getters ? s : null;
    } catch {
      return null;
    }
  }

  function known(name) {
    try {
      const s = store();
      return s ? s.getters[name] : undefined;
    } catch {
      return undefined;
    }
  }

  /** The ticket on screen: from the address, or (in views whose address has no ticket) from Chatwoot's page. */
  function where() {
    const account = (location.pathname.match(/\/app\/accounts\/(\d+)/) || [])[1];
    if (!account) return null;
    let conversation = (location.pathname.match(/\/conversations\/(\d+)/) || [])[1];
    if (!conversation && document.querySelector(".reply-box")) {
      const chat = known("getSelectedChat");
      if (chat && chat.id) conversation = String(chat.id);
    }
    return conversation ? { account, conversation, key: `${account}/${conversation}` } : null;
  }

  /** An issue key from "QUI-123" or a Linear link. Null for anything else. */
  function issueFrom(text) {
    const t = String(text || "").trim();
    const link = t.match(/linear\.app\/[^\s/]+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)(?:\/([^\s/?#]+))?/);
    if (link) return { key: link[1].toUpperCase(), title: (link[2] || "").replace(/-/g, " "), url: (t.match(/https?:\/\/\S+/) || [""])[0] };
    const key = t.match(/^([A-Za-z][A-Za-z0-9]*-\d+)$/);
    return key ? { key: key[1].toUpperCase(), title: "", url: "" } : null;
  }

  const DRAFT_HEAD = "**Suggested reply**";
  /** The suggested reply in a bot note: the text after "**Suggested reply**", up to the "---" line. Pure. */
  function draftIn(text) {
    const t = String(text || "").replace(/\r\n?/g, "\n");
    const at = t.lastIndexOf(DRAFT_HEAD);
    if (at < 0) return "";
    const rest = t.slice(at + DRAFT_HEAD.length).replace(/^[ \t]*\n/, "");
    const end = rest.search(/\n[ \t]*---[ \t]*(\n|$)/);
    return (end >= 0 ? rest.slice(0, end) : rest).trim();
  }
  /**
   * The note whose suggested reply is current: the id the bot keeps in the ticket's bot_draft_note attribute. Only the
   * bot sets it, and clears it when a draft no longer applies (a reopened issue, an undone link), so a person's note
   * with the same heading, or a withdrawn "it's fixed" draft, is never offered. Not on a ticket marked sensitive.
   */
  function draftNoteId(c) {
    if ((c.labels || []).includes(CFG.sensitiveLabel)) return 0;
    const id = Number((c.custom_attributes || {})[CFG.draftAttribute]);
    return Number.isInteger(id) && id > 0 ? id : 0;
  }
  /** The draft's text, when that note is among the messages the page already holds. */
  function draftFrom(messages, id) {
    const m = (Array.isArray(messages) ? messages : []).find((x) => x && Number(x.id) === id && x.private);
    return m ? draftIn(m.content) : "";
  }

  /** What the row depends on, from a conversation as Chatwoot's page or its API gives it. */
  const shape = (c, messages) => ({
    draftId: draftNoteId(c),
    draft: draftFrom(messages || c.messages, draftNoteId(c)),
    labels: c.labels || [],
    team: lower(c.meta && c.meta.team && c.meta.team.name),
    issue: issueFrom((c.custom_attributes || {})[CFG.issueAttribute]),
    title: String((c.custom_attributes || {})[CFG.titleAttribute] || "").replace(/\s+/g, " ").trim().slice(0, CFG.maxTitle),
    suggested: (issueFrom((c.custom_attributes || {})[CFG.suggestedAttribute]) || {}).key || "",
  });

  /** The ticket and whether this person is in Triage, from Chatwoot's page. Null when it can't be read. */
  function live(w) {
    const chat = known("getSelectedChat");
    const teams = known("teams/getMyTeams");
    if (!chat || String(chat.id) !== w.conversation || !Array.isArray(teams)) return null;
    return { triage: teams.some((t) => lower(t.name) === CFG.triageTeam), ticket: shape(chat) };
  }

  // --- The same from the API, for when Chatwoot's page can't be read -----------------------------------

  let who = null;
  async function me(account) {
    if (who && who.account === account && Date.now() - who.at < CFG.cacheMs) return who;
    const [profile, teams] = await Promise.all([api("GET", "/profile"), api("GET", `/accounts/${account}/teams`)]);
    const team = (teams || []).find((t) => lower(t.name) === CFG.triageTeam);
    const members = team ? (await api("GET", `/accounts/${account}/teams/${team.id}/team_members`)) || [] : [];
    who = { account, at: Date.now(), triage: members.some((m) => m.id === profile.id) };
    return who;
  }

  let fetched = null; // { key, view }
  async function fetchView(w) {
    const [person, c, r] = await Promise.all([
      me(w.account),
      api("GET", `/accounts/${w.account}/conversations/${w.conversation}`),
      api("GET", `/accounts/${w.account}/conversations/${w.conversation}/messages`).catch(() => null),
    ]);
    const messages = (r && (Array.isArray(r) ? r : r.payload)) || [];
    fetched = { key: w.key, view: { triage: person.triage, ticket: shape(c, messages) } };
    schedule();
  }

  // --- What the row is showing ------------------------------------------------------------------------

  let here = null; // the ticket the row is for
  let since = 0; // when it became that ticket
  let panel = null; // null, "triage", "attach" or "file"
  let status = "";
  let shown = null; // the ticket as last drawn, for what a box opens with
  let issues = null; // issues other tickets are attached to, for the attach panel
  let hope = null; // { key, team, until }: where a click is sending the ticket, shown before the server says so
  let ui = null; // the row's elements, made once
  let subscribed = false;

  /** The view with a click's expected result applied, until the server agrees or the wait runs out. */
  function hoped(w, view) {
    if (!hope || hope.key !== w.key) return view;
    if (Date.now() > hope.until || view.ticket.team === hope.team) {
      hope = null;
      return view;
    }
    return { triage: view.triage, ticket: { ...view.ticket, team: hope.team } };
  }

  let statusTimer = 0;
  /** Shows a message at the end of the row. It clears itself, unless `stay` (an action still on its way). */
  function say(message, stay) {
    status = message;
    clearTimeout(statusTimer);
    if (!stay) {
      statusTimer = setTimeout(() => {
        status = "";
        safely(draw);
      }, 9000);
    }
    draw();
  }

  // --- Doing things -----------------------------------------------------------------------------------

  const note = (w, text) => api("POST", `/accounts/${w.account}/conversations/${w.conversation}/messages`, { content: text, private: true, message_type: "outgoing" });

  let macroList = null; // { account, at, list }
  async function macroId(w, name) {
    const find = (list) => (Array.isArray(list) ? list : []).find((m) => lower(m.name) === lower(name));
    let m = find(known("macros/getMacros"));
    if (!m) {
      if (!macroList || macroList.account !== w.account || Date.now() - macroList.at > CFG.cacheMs) {
        macroList = { account: w.account, at: Date.now(), list: ((await api("GET", `/accounts/${w.account}/macros`)) || {}).payload || [] };
      }
      m = find(macroList.list);
    }
    if (!m) throw new Error(`The "${name}" macro is missing in Chatwoot. Ask an admin to add it back.`);
    return m.id;
  }

  async function macro(w, name) {
    try {
      await api("POST", `/accounts/${w.account}/macros/${await macroId(w, name)}/execute`, { conversation_ids: [Number(w.conversation)] });
    } catch (e) {
      macroList = null; // a macro that was deleted and made again has a new id
      throw e;
    }
  }

  let chain = Promise.resolve();
  const flying = new Set();
  /**
   * Starts an action without making anyone wait: the message shows at once, and the work runs behind any
   * earlier click, in order. The same action on the same ticket is ignored while it is still on its way.
   */
  function act(name, doing, work, done, undo) {
    const w = here;
    if (!w) return;
    const id = `${w.key}|${name}`;
    if (flying.has(id)) return;
    flying.add(id);
    say(doing, true);
    const still = () => here && here.key === w.key;
    chain = chain
      .then(() => work(w))
      .then(
        () => {
          if (still()) say(done);
        },
        (e) => {
          if (undo) undo();
          const why = (e && e.message) || "That didn't work. Try again.";
          say(still() ? why : `Ticket #${w.conversation}: ${why}`);
        },
      )
      .then(() => {
        flying.delete(id);
        if (!live(w)) for (const ms of [1500, 5000]) setTimeout(() => safely(() => still() && fetchView(w)), ms);
        schedule();
      });
  }

  const command = (text, opts) =>
    act(
      text,
      (opts && opts.doing) || "Sending to the bot\u2026",
      async (w) => {
        const sent = await note(w, text);
        if (sent && sent.id) {
          if (opts && opts.sent) opts.sent(w, sent.id);
          setTimeout(() => safely(() => checkAnswer(w, sent.id, opts && opts.answered)), (opts && opts.answerMs) || CFG.answerMs);
        }
      },
      (opts && opts.done) || "Sent to the bot. Its answer appears as a note.",
    );

  /** The bot answers a command with a note ending "(ref <id>)". None after a minute: say so, if still on the ticket. */
  async function checkAnswer(w, id, answered) {
    const r = await api("GET", `/accounts/${w.account}/conversations/${w.conversation}/messages`);
    const list = (r && (Array.isArray(r) ? r : r.payload)) || [];
    if (answered) answered(w, id);
    if (list.some((m) => [`(ref ${id})`, `(command ${id})`].some((ref) => String(m.content || "").includes(ref)))) return;
    if (here && here.key === w.key) say("No answer from the bot yet. Try again in a minute, or tell the admin.");
  }

  // --- Ask bot and Use draft --------------------------------------------------------------------------

  /** Ask bot runs per ticket: { key: until }. A second click while one runs only says so (the bot ignores repeats too). */
  const asking = new Map();
  function askBot() {
    const w = here;
    if (!w) return;
    if ((asking.get(w.key) || 0) > Date.now()) return say("The bot is already writing a note for this ticket. It appears below in a minute or two.");
    asking.set(w.key, Date.now() + CFG.askAnswerMs);
    command("/bot", {
      doing: "Asking the bot\u2026",
      done: "Asked. The bot's note, with the next reply drafted, appears below in a minute or two.",
      answerMs: CFG.askAnswerMs,
      answered: (t) => asking.delete(t.key),
    });
  }

  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const flat = (t) => String(t || "").replace(/\s+/g, " ").trim();
  /** The reply box's editor (ProseMirror in Chatwoot v4.20.1). */
  const editorEl = () => document.querySelector(".reply-box .ProseMirror[contenteditable='true'], .reply-box [contenteditable='true']");
  const isNoteMode = () => {
    const box = document.querySelector(".reply-box");
    return Boolean(box && box.classList.contains("is-private"));
  };

  /**
   * Switches the reply box from Private note to Reply. Chatwoot v4.20.1's switch is one button holding both words
   * that flips the mode on each click; its reply box has the class is-private while in note mode.
   */
  async function toReplyMode() {
    if (!isNoteMode()) return true;
    const box = document.querySelector(".reply-box");
    // Its text reads "ReplyPrivate Note" (two divs, no space between). Never one of this row's own buttons.
    const buttons = [...box.querySelectorAll("button")].filter((b) => !b.closest(`#${BAR_ID}`));
    const toggle = buttons.find((b) => /Reply/.test(b.textContent) && /Private Note/i.test(b.textContent)) || buttons.find((b) => b.textContent.trim() === "Reply");
    if (!toggle) return false;
    toggle.click();
    for (let i = 0; i < 20 && isNoteMode(); i++) await pause(50);
    return !isNoteMode();
  }

  /**
   * Whether the reply box holds something a mode switch would drop: attachment previews (each a w-[15rem] chip in
   * v4.20.1, or an image or file thumbnail outside the editor) or the audio recorder. Anything outside the editor and
   * this row counts, so it errs on the side of asking.
   */
  function hasPending() {
    const box = document.querySelector(".reply-box");
    if (!box) return false;
    const found = [...box.querySelectorAll('[class*="w-[15rem]"], img, audio, canvas, [class*="recorder"], [class*="attachment"]')];
    return found.some((n) => !n.closest(`#${BAR_ID}`) && !n.closest(".ProseMirror"));
  }

  /** Whether the editor now holds the draft (its first words, at least). */
  const holds = (ed, text) => Boolean(ed) && flat(ed.innerText || ed.textContent).includes(flat(text).slice(0, 60));

  function selectAll(ed) {
    ed.focus();
    const range = document.createRange();
    range.selectNodeContents(ed);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /** Copies text, for when it can't go into the editor. True if it worked. */
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = el("textarea", { style: "position:fixed;top:-1000px;opacity:0" });
        ta.value = text;
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  /**
   * Use draft: the bot's newest suggested reply goes into the reply box, in Reply mode, for the person to edit and
   * send. Never sends. It's pasted into the editor (ProseMirror reads a paste as paragraphs), then typed in if the
   * paste didn't take. If neither works, it's copied instead and the row says so.
   */
  async function useDraft() {
    const w = here;
    if (!w || !shown || !shown.draftId) return say("There's no suggested reply on this ticket yet. Click Ask bot for one.");
    let draft = shown.draft;
    if (!draft) {
      // The note isn't among the messages the page has loaded: read it.
      try {
        const r = await api("GET", `/accounts/${w.account}/conversations/${w.conversation}/messages?after=${shown.draftId - 1}`);
        draft = draftFrom((r && (Array.isArray(r) ? r : r.payload)) || [], shown.draftId);
      } catch {
        draft = "";
      }
      if (!draft) return say("Couldn't find the bot's suggested reply. Click Ask bot for a new one.");
    }
    // Switching from a private note to Reply drops what's attached to the note, or a recording in progress
    // (Chatwoot v4.20.1, ReplyBox setReplyMode), so ask first.
    if (isNoteMode() && hasPending() && !window.confirm("Switching to Reply removes the file or recording attached to your private note. Continue?")) return;
    try {
      if (!(await toReplyMode())) throw new Error("mode");
      const ed = editorEl();
      if (!ed) throw new Error("editor");
      if (flat(ed.innerText || ed.textContent) && !holds(ed, draft) && !window.confirm("Replace what's in the reply box with the bot's draft?")) return;
      selectAll(ed);
      try {
        const dt = new DataTransfer();
        dt.setData("text/plain", draft);
        ed.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      } catch {
        // No synthetic paste in this browser: typed in below.
      }
      await pause(30);
      if (!holds(ed, draft)) {
        selectAll(ed);
        document.execCommand("insertText", false, draft);
        await pause(30);
      }
      if (!holds(editorEl(), draft) || isNoteMode()) throw new Error("insert");
      editorEl().focus();
      say("The draft is in the reply box. Edit it, then send.");
    } catch {
      say((await copy(draft)) ? "Couldn't put the draft in the reply box, so it's copied. Switch to Reply and paste it." : "Couldn't put the draft in the reply box. Copy it from the bot's note.");
    }
  }

  /** Moves the ticket with a macro, showing it in its new team at once. */
  function move(name, team, doing, done, before) {
    const w = here;
    if (!w) return;
    hope = { key: w.key, team, until: Date.now() + CFG.hopeMs };
    setTimeout(schedule, CFG.hopeMs + 50);
    panel = null;
    act(
      name,
      doing,
      (t) => Promise.all([before ? before(t) : null, macro(t, name)]),
      done,
      () => {
        if (hope && hope.key === w.key) hope = null;
      },
    );
  }

  /** Files a new issue with the title in the box. Left empty, the bot uses the title it drafted. */
  function fileNew(text) {
    const title = String(text || "").replace(/\s+/g, " ").trim().slice(0, CFG.maxTitle);
    panel = null;
    command(title ? `/eng new ${title}` : "/eng new");
  }

  function sendToTriage(reason) {
    const why = reason.trim().replace(/\s+/g, " ");
    if (why.length < CFG.minReason) return say("Say why first: what you tried, and what you think is wrong.");
    move(CFG.macros.toTriage, CFG.triageTeam, "Sending to triage\u2026", "Sent to triage.", (w) => note(w, `Sent to triage: ${why}`));
  }

  function attach(text) {
    const issue = issueFrom(text);
    if (!issue) return say("Enter an issue key, or paste a Linear link.");
    panel = null;
    command(`/eng ${issue.key}`);
  }

  /** Issues that tickets are already attached to, most tickets first: what a new ticket most often joins. */
  async function loadIssues() {
    const w = here;
    const found = new Map();
    try {
      for (let page = 1; page <= 3; page++) {
        const r = await api("GET", `/accounts/${w.account}/conversations?labels[]=${encodeURIComponent(CFG.labels.engineering)}&status=all&page=${page}`);
        const list = (r && r.data && r.data.payload) || [];
        for (const c of list) {
          const issue = issueFrom((c.custom_attributes || {})[CFG.issueAttribute]);
          if (!issue) continue;
          const row = found.get(issue.key) || { key: issue.key, title: issue.title, tickets: 0 };
          row.tickets++;
          found.set(issue.key, row);
        }
        if (list.length < 25) break;
      }
    } catch {
      // The list is a convenience: the box above it still takes any key.
    }
    if (!here || here.key !== w.key) return;
    issues = [...found.values()].sort((a, b) => b.tickets - a.tickets).slice(0, 8);
    draw();
  }

  /** Opens a box (or closes it, if it's open). The new-issue box starts with the title the bot drafted. */
  function open(which) {
    if (panel !== which && ui) {
      ui.input.value = which === "file" && shown ? shown.title : "";
      ui.touched = false;
    }
    panel = panel === which ? null : which;
    status = "";
    if (panel === "attach" && !issues) safely(loadIssues);
    draw();
    // On a phone, focusing opens the keyboard over the issue list: Attach waits for a tap in the box instead.
    const touch = window.matchMedia && window.matchMedia("(pointer:coarse)").matches;
    if (panel && ui && !(panel === "attach" && touch)) ui.input.focus();
  }

  // An untouched new-issue box sends a bare /eng new: the bot then uses its newest draft, not the title shown when
  // the box opened.
  const submit = () => (panel === "triage" ? sendToTriage(ui.input.value) : panel === "file" ? fileNew(ui.touched ? ui.input.value : "") : attach(ui.input.value));

  // --- Drawing ----------------------------------------------------------------------------------------

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== "") node.setAttribute(k, v);
    if (text) node.textContent = text;
    return node;
  }

  function button(label, onClick, cls) {
    const b = el("button", { type: "button", class: cls || "" }, label);
    b.addEventListener("click", (e) => {
      e.preventDefault();
      safely(onClick);
    });
    return b;
  }

  const show = (node, on) => {
    if (node.hidden === Boolean(on)) node.hidden = !on;
  };
  const text = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
  };

  /** Makes the row once. After this its buttons are only shown, hidden or relabelled, never replaced. */
  function build() {
    const b = {
      triage: button("Send to triage", () => open("triage")),
      ask: button("Ask bot", askBot),
      useDraft: button("Use draft", () => useDraft()),
      fileNew: button("File new issue", () => open("file")),
      attach: button("Attach to issue\u2026", () => open("attach")),
      // With the issue the row shows, so the bot attaches exactly that one.
      accept: button("Accept suggestion", () => command(shown && shown.suggested ? `/eng accept ${shown.suggested}` : "/eng accept")),
      reject: button("Not the same", () => command("/eng no")),
      undo: button("Undo link", () => command("/eng undo")),
      back: button("Hand back to mods", () => move(CFG.macros.handBack, CFG.supportTeam, "Handing back\u2026", "Handed back to the mods.")),
      notIssue: button("Not an issue", () => move(CFG.macros.notAnIssue, CFG.supportTeam, "Marking not an issue\u2026", "Marked not an issue.")),
    };
    const bar = el("div", { id: BAR_ID, role: "group", "aria-label": "Quip ticket actions" });
    const row = el("div", { class: "quip-desk-row" });
    const link = el("a", { target: "_blank", rel: "noopener noreferrer", class: "quip-desk-link" });
    // On its own line, so it stays in view (and wraps) whatever the buttons do.
    const statusEl = el("div", { class: "quip-desk-status", role: "status", "aria-live": "polite" });
    row.append(...Object.values(b), link);

    const form = el("div", { class: "quip-desk-row" });
    const input = el("input", { type: "text", maxlength: "500" });
    input.addEventListener("input", () => {
      if (ui) ui.touched = true;
    });
    // Keys stay out of Chatwoot's own shortcuts. Enter sends, Escape closes.
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        safely(submit);
      } else if (e.key === "Escape") {
        panel = null;
        safely(draw);
      }
    });
    const send = button("", submit, "quip-desk-primary");
    form.append(input, send, button("Cancel", () => open(panel)));
    const list = el("div", { class: "quip-desk-row quip-desk-picks" });
    bar.append(row, form, list, statusEl);
    return { bar, b, link, status: statusEl, form, input, send, list, listFor: "", touched: false };
  }

  const BOOK_ICON =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>';

  const CHART_ICON =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none"><path d="M3 3v18h18"/><path d="M8 17v-5"/><path d="M13 17V7"/><path d="M18 17v-8"/></svg>';

  let role = null; // { key, at, admin }: the last answer from the API, for one account and person
  /**
   * Whether the person is an administrator of this account: from Chatwoot's page, else its API (asked at most once in
   * cacheMs). Anything unknown is no.
   */
  function isAdmin(account) {
    const user = known("getCurrentUser");
    const roleIn = (u) => ((Array.isArray(u.accounts) ? u.accounts : []).find((a) => a && String(a.id) === account) || {}).role;
    if (user && roleIn(user)) return roleIn(user) === "administrator";
    const s = session();
    if (!s) return false;
    const key = `${account}:${s.uid}`;
    if (!role || role.key !== key || Date.now() - role.at > CFG.cacheMs) {
      const asked = { key, at: Date.now(), admin: false };
      role = asked;
      safely(async () => {
        asked.admin = roleIn((await api("GET", "/profile")) || {}) === "administrator";
        if (asked.admin) schedule();
      });
    }
    return role.admin;
  }

  /**
   * The items at the end of the left sidebar's top-level list (Chatwoot v4.20.1: aside > nav > ul): Handbook for every
   * role (agents don't have Help Center, so it can't hang off that), then Support reports for administrators. Each
   * opens in a new tab. Collapsed sidebar: the icons only. If the sidebar has no list, nothing is added.
   */
  function sidebarLinks() {
    const list = document.querySelector("aside nav > ul");
    if (!list) return;
    const nav = list.parentElement;
    const collapsed = String(Boolean(nav && nav.classList.contains("px-1")));
    const items = [sidebarItem(NAV_ID, collapsed, "Handbook", CFG.handbookUrl, "Support handbook: training videos and rules", BOOK_ICON)];
    let admin = false;
    try {
      admin = isAdmin((location.pathname.match(/\/app\/accounts\/(\d+)/) || [])[1]);
    } catch {
      // Not known to be an administrator: not shown.
    }
    const old = document.getElementById(REPORTS_ID);
    if (admin) items.push(sidebarItem(REPORTS_ID, collapsed, "Support reports", CFG.reportsUrl, "Support reports: what users run into, and the team's activity", CHART_ICON));
    else if (old) old.remove();
    // Moved only when they aren't already last, in order: every move wakes the observer that calls this.
    const last = [...list.children].slice(-items.length);
    if (items.some((li, i) => li !== last[i])) list.append(...items);
  }

  /** One sidebar item, made once and redrawn only when the sidebar collapses or opens. */
  function sidebarItem(id, collapsed, label, href, title, icon) {
    let li = document.getElementById(id);
    if (li && li.dataset.collapsed === collapsed) return li;
    if (!li) {
      li = document.createElement("li");
      li.id = id;
      li.style.listStyle = "none";
    }
    li.dataset.collapsed = collapsed;
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = title;
    a.setAttribute("aria-label", `${label} (opens in a new tab)`);
    a.innerHTML = icon + (collapsed === "true" ? "" : `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${label}</span>`);
    if (collapsed === "true") a.style.justifyContent = "center";
    li.replaceChildren(a);
    return li;
  }

  /** An issue's title for a picker button: whole up to 60 characters, else cut at a word with "...". */
  function shortTitle(t) {
    if (t.length <= 60) return t;
    const cut = t.lastIndexOf(" ", 57);
    return `${t.slice(0, cut > 30 ? cut : 57)}...`;
  }

  const COMMAND_NOTE = /^(\/eng(\s+new\s+.+|\s+accept\s+\S+|\s+\S+)?|\/bot)$/;
  // The bot's answer to a command ends "(ref <the command's message id>)". Its ticket note's ref has a dash in it.
  const ANSWER_REF = /\((?:ref|command) (\d+)\)\s*$/;

  /** Hides (or shows again) one rendered command row. */
  function setHidden(row, hide) {
    if (hide && !row.dataset.quipCommand) {
      row.dataset.quipCommand = "1";
      row.style.display = "none";
    } else if (!hide && row.dataset.quipCommand) {
      delete row.dataset.quipCommand;
      row.style.display = "";
    }
  }

  /**
   * The buttons work by leaving a "/eng ..." or "/bot" private note for the bot, which answers with a note ending
   * "(ref <the command's id>)". Once answered, the command note means nothing to whoever reads the ticket later, so
   * it's hidden. One the bot hasn't answered stays in view, so a lost command can be seen. Rows are joined to
   * Chatwoot's own copy of the messages by their data-message-id (v4.20.1); a page without those ids falls back to
   * matching command rows in order, newest last. Without Chatwoot's copy nothing is hidden. Only private notes whose
   * whole text is one command are hidden: /bot, one word after /eng, /eng accept and a key, or /eng new and a title.
   */
  function hideCommands() {
    const chat = known("getSelectedChat");
    const messages = chat && Array.isArray(chat.messages) ? chat.messages : null;
    if (!messages) return;
    const answered = new Set();
    const byId = new Map();
    for (const m of messages) {
      const ref = String(m.content || "").trim().match(ANSWER_REF);
      if (ref) answered.add(Number(ref[1]));
      byId.set(Number(m.id), m);
    }
    const tagged = document.querySelectorAll("[data-message-id]");
    if (tagged.length) {
      for (const row of tagged) {
        const m = byId.get(Number(row.getAttribute("data-message-id")));
        if (m && m.private && COMMAND_NOTE.test(String(m.content || "").trim())) setHidden(row, answered.has(Number(m.id)));
      }
      return;
    }
    const rows = [];
    for (const row of document.querySelectorAll(".conversation-panel > *")) {
      const bubble = row.querySelector(".prose-bubble");
      const note = row.querySelector("[class*='amber']");
      if (bubble && note && COMMAND_NOTE.test(bubble.textContent.trim())) rows.push(row);
    }
    if (!rows.length) return;
    const commands = messages.filter((m) => m.private && COMMAND_NOTE.test(String(m.content || "").trim())).sort((a, b) => a.id - b.id);
    const offset = commands.length - rows.length;
    rows.forEach((row, i) => {
      const m = commands[i + offset];
      setHidden(row, Boolean(m && answered.has(m.id)));
    });
  }

  // --- The "Needs reply" folder -------------------------------------------------------------------------

  const folderChecked = new Set();
  /** Where this browser remembers it made the person's folder (so one they deleted isn't made again). */
  const folderKey = (account, uid) => `quip-desk-folder:${account}:${uid}`;
  const remembered = (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return undefined; // storage blocked: nothing can be remembered
    }
  };

  /** The folder's filter, in Chatwoot v4.20.1's custom filter format (query.payload, as its own Filter UI saves it). */
  const folderQuery = () => ({
    payload: [
      { attribute_key: "status", filter_operator: "equal_to", values: [CFG.folder.status], query_operator: "and" },
      { attribute_key: "labels", filter_operator: "equal_to", values: [CFG.folder.label] },
    ],
  });

  /**
   * Once per page load and account: makes the person's "Needs reply" folder if they have none. Never touches or
   * duplicates another folder (matched by name). Made once per person in this browser: the id is remembered, so a
   * folder they deleted on purpose isn't made again. If the browser can't remember (storage blocked), nothing is made.
   */
  async function ensureFolder(account) {
    const s = session();
    if (!s) return;
    const key = folderKey(account, s.uid);
    const mark = remembered(key);
    if (mark === undefined || mark) return; // can't remember, or made before (and maybe deleted since)
    const list = await api("GET", `/accounts/${account}/custom_filters?filter_type=conversation`);
    const folders = Array.isArray(list) ? list : (list && list.payload) || [];
    const mine = folders.find((f) => String(f.name || "").trim().toLowerCase() === CFG.folder.name.toLowerCase());
    let id = mine && mine.id;
    if (!mine) {
      const made = await api("POST", `/accounts/${account}/custom_filters`, { custom_filter: { name: CFG.folder.name, filter_type: "conversation", query: folderQuery() } });
      id = made && made.id;
      // Chatwoot's sidebar lists folders from its own copy: refresh it so the new one shows without a reload.
      try {
        const st = store();
        if (st && typeof st.dispatch === "function") st.dispatch("customViews/get", "conversation");
      } catch {
        // It shows after the next reload.
      }
    }
    try {
      window.localStorage.setItem(key, String(id || "made"));
    } catch {
      // Nothing to do.
    }
  }

  function draw() {
    safely(sidebarLinks);
    safely(hideCommands);
    const acct = (location.pathname.match(/\/app\/accounts\/(\d+)/) || [])[1];
    if (acct && !folderChecked.has(acct)) {
      folderChecked.add(acct);
      safely(() => ensureFolder(acct));
    }
    const w = where();
    if ((w && w.key) !== (here && here.key)) {
      here = w;
      since = Date.now();
      panel = null;
      status = "";
      issues = null;
      fetched = null;
      if (ui) ui.input.value = "";
      if (w) {
        if (!live(w)) safely(() => fetchView(w));
        setTimeout(schedule, 1600);
        // Off the click path: so "Send to triage" doesn't have to look the macro up first.
        safely(() => macroId(w, CFG.macros.toTriage));
      }
    }
    if (!subscribed) {
      const s = store();
      if (s && typeof s.subscribe === "function") {
        subscribed = true;
        s.subscribe(schedule);
      }
    }
    const base = w && (live(w) || (fetched && fetched.key === w.key ? fetched.view : null));
    if (!base) {
      if (ui) ui.bar.remove();
      return;
    }
    const view = hoped(w, base);
    const box = document.querySelector(".reply-box");
    // No reply box yet: wait a moment for the page before falling back to the floating row.
    if (!box && Date.now() - since < 1500) {
      if (ui) ui.bar.remove();
      return;
    }
    if (!ui) ui = build();

    const t = view.ticket;
    const inTriage = t.team === CFG.triageTeam;
    // Linked means the bot's own record on the ticket, not a label someone can add by hand.
    const linked = Boolean(t.issue);
    const matched = t.labels.includes(CFG.labels.knownIssue);
    if ((panel === "triage" && inTriage) || ((panel === "attach" || panel === "file") && (!view.triage || linked))) panel = null;
    shown = t;

    show(ui.b.triage, !inTriage);
    show(ui.b.ask, true);
    show(ui.b.useDraft, Boolean(t.draftId));
    show(ui.b.fileNew, view.triage && !linked);
    show(ui.b.attach, view.triage && !linked);
    show(ui.b.accept, view.triage && matched);
    text(ui.b.accept, t.suggested ? `Accept ${t.suggested}` : "Accept suggestion");
    show(ui.b.reject, view.triage && matched);
    show(ui.b.undo, view.triage && linked);
    show(ui.b.back, view.triage && inTriage);
    show(ui.b.notIssue, view.triage && inTriage);
    const url = (t.issue && t.issue.url) || "";
    show(ui.link, Boolean(url));
    if (url && ui.link.getAttribute("href") !== url) ui.link.setAttribute("href", url);
    text(ui.link, url ? `${t.issue.key} \u2197` : "");
    text(ui.status, status);

    show(ui.form, Boolean(panel));
    if (panel) {
      const hint = {
        triage: "Why? What you tried, and what you think is wrong",
        attach: "Issue key or Linear link",
        file: "Issue title (leave empty and the bot writes one)",
      }[panel];
      if (ui.input.getAttribute("placeholder") !== hint) {
        ui.input.setAttribute("placeholder", hint);
        ui.input.setAttribute("aria-label", hint);
      }
      const max = String(panel === "file" ? CFG.maxTitle : 500);
      if (ui.input.getAttribute("maxlength") !== max) ui.input.setAttribute("maxlength", max);
      // The bot's title arrived while the box was open and nobody has typed yet: put it in.
      if (panel === "file" && t.title && !ui.touched && !ui.input.value) ui.input.value = t.title;
      text(ui.send, { triage: "Send to triage", attach: "Attach", file: "File" }[panel]);
    }
    show(ui.list, panel === "attach");
    const listFor = panel === "attach" ? JSON.stringify(issues) : "";
    if (panel === "attach" && ui.listFor !== listFor) {
      ui.listFor = listFor;
      ui.list.replaceChildren();
      if (!issues) ui.list.append(el("span", { class: "quip-desk-hint" }, "Looking up issues with tickets attached\u2026"));
      else if (!issues.length) ui.list.append(el("span", { class: "quip-desk-hint" }, "No tickets are attached to an issue yet."));
      else {
        for (const k of issues) {
          ui.list.append(
            button(`${k.key}${k.title ? ` \u00b7 ${shortTitle(k.title)}` : ""} (${k.tickets})`, () => {
              panel = null;
              command(`/eng ${k.key}`);
            }),
          );
        }
      }
    }

    // A message stays in view even when a click has hidden every button (a mod's Send to triage).
    show(ui.bar, Object.values(ui.b).some((x) => !x.hidden) || Boolean(url) || Boolean(status));
    ui.bar.classList.toggle("quip-desk-floating", !box);
    const paint = box ? "" : getComputedStyle(document.body).backgroundColor;
    if (ui.bar.style.background !== paint) ui.bar.style.background = paint;
    const home = box || document.body;
    if (ui.bar.parentElement !== home || !ui.bar.isConnected) {
      if (box) box.prepend(ui.bar);
      else document.body.append(ui.bar);
    }
  }

  // --- Running ----------------------------------------------------------------------------------------

  function safely(fn) {
    try {
      const out = fn();
      if (out && typeof out.catch === "function") out.catch(() => {});
    } catch {
      // Never let these buttons break the agent app.
    }
  }

  let queued = false;
  /** Redraws soon, once, however many things changed. Clicks redraw at once instead. */
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      safely(draw);
    }, 30);
  }

  safely(() => {
    if (!document.getElementById(STYLE_ID)) document.head.append(el("style", { id: STYLE_ID }, CSS));
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    setInterval(() => {
      if (!document.hidden && here && !live(here)) safely(() => fetchView(here));
    }, CFG.pollMs);
    draw();
  });
})();
