/* ============================================================
   Moose Tracker — family cabin app
   ============================================================ */
(function () {
  "use strict";

  const cfg = window.MOOSE_CONFIG;
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
  const root = document.getElementById("root");

  const state = {
    user: null,
    profile: null,
    isOwner: false,
    tab: "calendar",
    calMonth: startOfMonth(new Date()),
    news: [],
    unseen: 0,
  };

  /* ---------------- small helpers ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const MO_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const DOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  function ymd(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseYmd(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function todayYmd() { return ymd(new Date()); }
  function fmtShort(s) { const d = parseYmd(s); return MO_SHORT[d.getMonth()] + " " + d.getDate(); }
  function fmtLong(s) { const d = parseYmd(s); return MO_SHORT[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear(); }
  function fmtRange(a, b) {
    if (a === b) return fmtLong(a);
    const da = parseYmd(a), db = parseYmd(b);
    if (da.getFullYear() === db.getFullYear())
      return MO_SHORT[da.getMonth()] + " " + da.getDate() + " – " + MO_SHORT[db.getMonth()] + " " + db.getDate() + ", " + db.getFullYear();
    return fmtLong(a) + " – " + fmtLong(b);
  }
  function nights(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
  function timeAgo(iso) {
    const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 604800) return Math.floor(s / 86400) + "d ago";
    return fmtLong(ymd(new Date(iso)));
  }
  function money(n) {
    if (n == null || n === "") return "—";
    return "$" + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function firstName() {
    const n = (state.profile && state.profile.full_name) || "";
    return n.split(" ")[0] || n || "";
  }

  /* ---------------- toast + modal ---------------- */
  function toast(msg, type) {
    const t = document.createElement("div");
    t.className = "msg " + (type === "err" ? "err" : "ok");
    t.style.cssText = "position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:200;box-shadow:var(--shadow-lg);max-width:90%;";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
  function openModal(html, extraClass, sticky) {
    closeModal();
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.id = "overlay";
    ov.innerHTML = '<div class="modal ' + (extraClass || "") + '">' + html + "</div>";
    if (!sticky) ov.addEventListener("click", (e) => { if (e.target === ov) closeModal(); });
    document.body.appendChild(ov);
    return ov;
  }

  // Booking colors are derived from the NAME on the booking, so the same person
  // (or couple) always gets the same color no matter who logs the stay in.
  // A broad, bright, highly-distinguishable palette that reads on the dark bg.
  const PALETTE = ["#E6194B","#F58231","#FFD500","#3CB44B","#17BEBB","#42D4F4","#4363D8","#6A5AE0","#911EB4","#F032E6","#FF7BAC","#FF6D00","#9A6324","#2ECC71","#00A5CF","#E9C46A"];
  // Each known household gets its own guaranteed-unique, distinct color (keyed
  // by the normalized name). Unknown/new names fall back to the palette.
  const PINNED = {
    "sam and zeph": "#E6194B",
    "max & friends": "#F58231",
    "deb & vic": "#FFD500",
    "marissa + drew": "#3CB44B",
    "marlena & sam": "#42D4F4",
    "abby and fam": "#4363D8",
    "katie and rob": "#911EB4",
    "elise h.": "#F032E6",
    "debby & mark": "#17BEBB",
    "su & jim": "#FF7BAC",
    "debby & mark, marissa & matt": "#BFEF45",
  };
  function normKey(s) { return (s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function hashStr(s) {
    let h = 0; s = normKey(s);
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function colorForName(name) {
    if (!name || !name.trim()) return PALETTE[0];
    const k = normKey(name);
    return PINNED[k] || PALETTE[hashStr(k) % PALETTE.length];
  }
  // Pick readable text (dark or light) for initials shown on a color swatch.
  function textOn(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return "#fff";
    const n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? "#20241C" : "#fff";
  }
  function initialsOf(name) {
    const parts = (name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }
  function needsOnboarding() {
    const p = state.profile || {};
    const name = (p.full_name || "").trim();
    if (!name) return true;
    // Also prompt if the name still looks like the auto-generated email prefix.
    return name.toLowerCase() === (state.user.email || "").split("@")[0].toLowerCase();
  }
  function closeModal() { const o = document.getElementById("overlay"); if (o) o.remove(); }

  function confirmDialog(message, onYes, yesLabel) {
    openModal(
      '<div class="modal-head"><h2>Just checking</h2></div>' +
      "<p>" + esc(message) + "</p>" +
      '<div class="actions">' +
        '<button class="btn ghost" data-act="close">Cancel</button>' +
        '<button class="btn red" data-act="confirm-yes">' + esc(yesLabel || "Delete") + "</button>" +
      "</div>"
    );
    document.getElementById("overlay").querySelector('[data-act="confirm-yes"]').addEventListener("click", () => {
      closeModal(); onYes();
    });
  }

  /* ---------------- auth ---------------- */
  async function init() {
    const { data } = await sb.auth.getSession();
    if (data.session) { await onSignedIn(data.session.user); }
    else { renderLogin(); }

    sb.auth.onAuthStateChange(async (event, session) => {
      if (event === "SIGNED_IN" && session && (!state.user || state.user.id !== session.user.id)) {
        await onSignedIn(session.user);
      } else if (event === "SIGNED_OUT") {
        state.user = null; state.profile = null; state.isOwner = false; renderLogin();
      }
    });
  }

  async function onSignedIn(user) {
    state.user = user;
    state.isOwner = (user.email || "").toLowerCase() === cfg.OWNER_EMAIL.toLowerCase();
    // Clean the magic-link tokens out of the URL bar.
    if (window.location.hash && window.location.hash.indexOf("access_token") !== -1) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    // Family-only gate: only approved members (or the owner) get in.
    const { data: isMember } = await sb.rpc("is_member");
    if (!isMember && !state.isOwner) { renderPending(); return; }
    await loadProfile();
    await loadManageNames();
    renderApp();
    if (needsOnboarding()) { await refreshNews(false); onboardingModal(); }
    else { await refreshNews(true); }
  }

  function renderPending() {
    root.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
        '<img class="logo" src="assets/moose.svg" alt="Moose Tracker" />' +
        "<h1>Almost there!</h1>" +
        '<p class="tag">This cabin is family-only.</p>' +
        '<div class="msg ok" style="text-align:left">You\'re signed in as <strong>' + esc(state.user.email) +
          "</strong>, but that email isn't on the family list yet.<br><br>Ask Malcolm to add you, then come back and refresh.</div>" +
        '<button class="btn ghost block" data-act="sign-out" style="margin-top:16px">Sign out</button>' +
      "</div></div>";
  }

  async function loadProfile() {
    let { data } = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
    if (!data) {
      // Fallback in case the signup trigger hasn't landed yet. Leave the name
      // blank so onboarding prompts for it; the DB trigger assigns a color.
      await sb.from("profiles").insert({ id: state.user.id, email: state.user.email, full_name: null });
      const r = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
      data = r.data;
    }
    state.profile = data || { id: state.user.id, email: state.user.email, full_name: "", color: PALETTE[0], news_seen_at: "2000-01-01" };
  }

  // Which booking names (besides their own) this person may edit, granted by
  // the owner's family tree. Keyed by normalized name for quick lookup.
  async function loadManageNames() {
    state._manageNames = {};
    state._editAll = false;
    try {
      const { data } = await sb.rpc("my_manageable_names");
      (data || []).forEach((n) => { if (n) state._manageNames[normKey(n)] = 1; });
    } catch (e) {}
    try {
      const { data: all } = await sb.rpc("can_edit_any_booking");
      state._editAll = !!all;
    } catch (e) {}
  }

  /* ---------------- onboarding ---------------- */
  async function onboardingModal() {
    // Offer the existing household names to pick from (drop combined shared
    // weeks); picking your household means your stays are yours to edit.
    let names = [];
    try {
      const { data } = await sb.from("bookings").select("guest_name");
      names = [...new Set((data || []).map((b) => (b.guest_name || "").trim()).filter((n) => n && !n.includes(",")))].sort((a, b) => a.localeCompare(b));
    } catch (e) {}
    const options = ['<option value="">Choose your name…</option>']
      .concat(names.map((n) => '<option value="' + esc(n) + '">' + esc(n) + "</option>"))
      .concat(['<option value="__other__">➕ Add a new name…</option>']).join("");
    openModal(
      '<div class="modal-head"><h2>Welcome to Moose Tracker! 🫎</h2></div>' +
      '<p class="muted">Pick the name you book the cabin under — that way your stays are yours to edit and get your color.</p>' +
      '<div class="field"><label>Which name is yours?</label><select id="ob-select">' + options + "</select></div>" +
      '<div class="field hidden" id="ob-other-wrap"><label>Your name</label><input id="ob-name" placeholder="e.g. Aunt Sue" autocomplete="name" /></div>' +
      '<div class="row" style="gap:12px;align-items:center;margin-top:2px">' +
        '<span id="ob-swatch" class="color-chip lg" style="background:#47563F"></span>' +
        '<div class="small muted">This is your color on the calendar. You can change your name or color later in Account.</div></div>' +
      '<div class="actions"><button class="btn block" data-act="save-onboarding">Let\'s go</button></div>',
      "onboarding", true
    );
    const sel = document.getElementById("ob-select");
    const wrap = document.getElementById("ob-other-wrap");
    const other = document.getElementById("ob-name");
    const effective = () => (sel.value === "__other__" ? (other.value || "").trim() : sel.value);
    const paint = () => {
      const v = effective();
      const sw = document.getElementById("ob-swatch");
      const c = colorForName(v);
      sw.style.background = c; sw.style.color = textOn(c);
      sw.textContent = v ? initialsOf(v) : "";
    };
    sel.addEventListener("change", () => {
      const isOther = sel.value === "__other__";
      wrap.classList.toggle("hidden", !isOther);
      if (isOther) other.focus();
      paint();
    });
    other.addEventListener("input", paint);
    other.addEventListener("keydown", (e) => { if (e.key === "Enter") saveOnboarding(); });
  }
  async function saveOnboarding() {
    const sel = document.getElementById("ob-select");
    const other = document.getElementById("ob-name");
    let name = sel && sel.value === "__other__"
      ? (other ? (other.value || "").trim() : "")
      : (sel ? sel.value.trim() : "");
    if (!name) { toast("Please pick or add your name.", "err"); return; }
    const btn = document.querySelector('[data-act="save-onboarding"]');
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
    const { error } = await sb.from("profiles").update({ full_name: name }).eq("id", state.user.id);
    if (error) { toast(error.message, "err"); if (btn) { btn.disabled = false; btn.textContent = "Let's go"; } return; }
    state.profile.full_name = name;
    const who = document.querySelector(".who"); if (who) who.textContent = firstName();
    closeModal();
    toast("You're all set! 🎉");
    await loadManageNames();
    if (state.tab === "calendar") renderTab();
    await refreshNews(true);
  }

  function renderLogin() {
    root.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
        '<img class="logo" src="assets/moose.svg" alt="Moose Tracker" />' +
        "<h1>Moose Tracker</h1>" +
        '<p class="tag">The family cabin, all in one place.</p>' +
        '<div id="login-body">' +
          '<div class="field">' +
            '<label for="email">Your email</label>' +
            '<input id="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" />' +
          "</div>" +
          '<button class="btn block" data-act="send-link">Send me a login link</button>' +
          '<p class="note">We\'ll email you a one-tap link — no password to remember.</p>' +
        "</div>" +
      "</div></div>";
    const input = document.getElementById("email");
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") sendLink(); });
    input.focus();
  }

  let pendingEmail = "";
  async function sendLink() {
    const input = document.getElementById("email");
    const email = (input.value || "").trim();
    if (!email || email.indexOf("@") === -1) { toast("Please enter a valid email.", "err"); return; }
    const btn = document.querySelector('[data-act="send-link"]');
    btn.disabled = true; btn.textContent = "Sending…";
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.href.split("#")[0] },
    });
    if (error) {
      btn.disabled = false; btn.textContent = "Send me a login link";
      document.getElementById("login-body").insertAdjacentHTML("beforeend",
        '<div class="msg err">' + esc(error.message) + "</div>");
      return;
    }
    pendingEmail = email;
    document.getElementById("login-body").innerHTML =
      '<div class="msg ok"><strong>Check your email.</strong><br>We sent a login link <em>and</em> a code to ' + esc(email) + ".</div>" +
      '<div class="field" style="margin-top:16px"><label>Enter the code from the email</label>' +
        '<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="Enter code" style="letter-spacing:.25em;font-size:20px;text-align:center" /></div>' +
      '<button class="btn block" data-act="verify-code">Log me in</button>' +
      '<p class="note">📲 Opened Moose Tracker from your home screen? Type the <strong>code</strong> here — the emailed link opens your browser instead of the app.</p>' +
      '<p class="note">Didn\'t get it? Check spam, or <a href="#" data-act="reset-login">try a different email</a>.</p>';
    const code = document.getElementById("code");
    code.addEventListener("keydown", (e) => { if (e.key === "Enter") verifyCode(); });
    code.focus();
  }

  async function verifyCode() {
    const code = (document.getElementById("code").value || "").replace(/\D/g, "");
    if (code.length < 6) { toast("Enter the code from your email.", "err"); return; }
    const btn = document.querySelector('[data-act="verify-code"]');
    if (btn) { btn.disabled = true; btn.textContent = "Logging in…"; }
    const { error } = await sb.auth.verifyOtp({ email: pendingEmail, token: code, type: "email" });
    if (error) {
      toast(error.message, "err");
      if (btn) { btn.disabled = false; btn.textContent = "Log me in"; }
      return;
    }
    // onAuthStateChange (SIGNED_IN) takes over from here — in THIS app context.
  }

  async function signOut() { await sb.auth.signOut(); }

  /* ---------------- app shell ---------------- */
  function tabs() {
    const t = [
      { id: "calendar", label: "Calendar", icon: "📅" },
      { id: "work", label: "Work", icon: "🔧" },
      { id: "supplies", label: "Supplies", icon: "📦" },
      { id: "procedures", label: "Guide", icon: "📖" },
    ];
    if (state.isOwner) t.push({ id: "maintenance", label: "Private", icon: "🔒" });
    return t;
  }

  function renderApp() {
    root.innerHTML =
      '<div class="app">' +
        '<header class="topbar">' +
          '<div class="brand"><img src="assets/moose.svg" alt="" /> Moose Tracker</div>' +
          '<div class="spacer"></div>' +
          '<button class="bell" data-act="open-news" title="News">🔔<span class="dot ' +
            (state.unseen ? "" : "hidden") + '" id="news-dot"></span></button>' +
          '<button class="who" data-act="account">' + esc(firstName() || "Account") + "</button>" +
        "</header>" +
        '<main class="main" id="view"></main>' +
        '<nav class="tabbar" id="tabbar"></nav>' +
      "</div>";
    renderTabbar();
    renderTab();
  }

  function renderTabbar() {
    const bar = document.getElementById("tabbar");
    bar.innerHTML = tabs().map((t) =>
      '<button data-tab="' + t.id + '" class="' + (state.tab === t.id ? "active" : "") + '">' +
        '<span class="ic">' + t.icon + "</span>" + esc(t.label) +
      "</button>"
    ).join("");
  }

  function setTab(id) { state.tab = id; renderTabbar(); renderTab(); window.scrollTo(0, 0); }

  function viewEl() { return document.getElementById("view"); }
  function loading() { viewEl().innerHTML = '<div class="loading"><div class="spin"></div>Loading…</div>'; }
  function fab(act, label) {
    const old = document.getElementById("fab"); if (old) old.remove();
    const b = document.createElement("button");
    b.className = "fab"; b.id = "fab"; b.dataset.act = act; b.title = label || "Add"; b.innerHTML = "+";
    document.querySelector(".app").appendChild(b);
  }
  function removeFab() { const f = document.getElementById("fab"); if (f) f.remove(); }

  function renderTab() {
    removeFab();
    switch (state.tab) {
      case "calendar": return viewCalendar();
      case "work": return viewWork();
      case "supplies": return viewSupplies();
      case "procedures": return viewProcedures();
      case "maintenance": return state.isOwner ? viewMaintenance() : setTab("calendar");
    }
  }

  /* ---------------- CALENDAR ---------------- */
  async function viewCalendar() {
    loading();
    const { data, error } = await sb.from("bookings").select("*").order("start_date");
    if (error) { viewEl().innerHTML = errBox(error); return; }
    state._bookings = data || [];
    drawCalendar();
    fab("add-booking", "Add stay");
  }

  function bookingColor(b) { return colorForName(b.guest_name); }
  function daysUntil(startStr) { return Math.round((parseYmd(startStr) - parseYmd(todayYmd())) / 86400000); }
  function nextUpCard(b) {
    const du = daysUntil(b.start_date);
    const when = du <= 0 ? "Here now" : du === 1 ? "Tomorrow" : "in " + du + " days";
    const n = nights(b.start_date, b.end_date);
    return '<div class="nextup">' +
      '<div class="row"><span class="eyebrow">Next up</span><span class="when-pill">' + esc(when) + "</span></div>" +
      '<div class="nu-title">' + esc(b.guest_name) + "</div>" +
      '<div class="nu-sub">' + esc(fmtRange(b.start_date, b.end_date)) + " · " + n + " night" + (n === 1 ? "" : "s") + "</div>" +
    "</div>";
  }

  function drawCalendar() {
    const bookings = state._bookings || [];
    const m = state.calMonth;
    const year = m.getFullYear(), month = m.getMonth();
    const first = new Date(year, month, 1);
    const startPad = first.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = todayYmd();

    // map each day -> booking (first match)
    const byDay = {};
    bookings.forEach((b) => {
      let d = parseYmd(b.start_date), end = parseYmd(b.end_date);
      while (d <= end) { const k = ymd(d); if (!byDay[k]) byDay[k] = b; d.setDate(d.getDate() + 1); }
    });

    let cells = "";
    for (let i = 0; i < startPad; i++) cells += '<div class="cal-cell blank"></div>';
    for (let day = 1; day <= daysInMonth; day++) {
      const k = ymd(new Date(year, month, day));
      const b = byDay[k];
      const cls = ["cal-cell"];
      if (b) cls.push("booked");
      else if (k < today) cls.push("past");
      else cls.push("open");
      if (k === today) cls.push("today");
      const dot = b ? '<span class="cdot" style="background:' + bookingColor(b) + '"></span>' : "";
      cells += '<button class="' + cls.join(" ") + '" data-day="' + k + '"><span class="d">' + day + "</span>" + dot + "</button>";
    }

    const upcoming = bookings.filter((b) => b.end_date >= today);
    // Distinct names among upcoming stays, for the color key.
    const seen = {}, keyPeople = [];
    upcoming.forEach((b) => { const k = (b.guest_name || "").trim().toLowerCase(); if (!seen[k]) { seen[k] = 1; keyPeople.push(b); } });
    const legend = keyPeople.map((b) =>
      '<span><span class="sw" style="background:' + bookingColor(b) + '"></span>' + esc(b.guest_name) + "</span>"
    ).join("") + '<span><span class="sw" style="background:transparent;outline:2px solid var(--red);outline-offset:-2px"></span>Today</span>';

    viewEl().innerHTML =
      '<div class="view-head"><h2>Cabin Calendar</h2></div>' +
      (upcoming.length ? nextUpCard(upcoming[0]) : "") +
      '<div class="card">' +
        '<div class="cal-head">' +
          '<div class="mo">' + MONTHS[month] + " " + year + "</div>" +
          '<div class="cal-nav"><button data-act="cal-prev">‹</button><button data-act="cal-today">•</button><button data-act="cal-next">›</button></div>' +
        "</div>" +
        '<div class="cal-grid">' + DOW.map((d) => '<div class="cal-dow">' + d + "</div>").join("") + cells + "</div>" +
        '<div class="cal-legend">' + legend + "</div>" +
      "</div>" +
      '<div class="section-label">Upcoming stays</div>' +
      (upcoming.length
        ? '<div class="list">' + upcoming.map(bookingCard).join("") + "</div>"
        : '<div class="empty"><div class="big">🌲</div>No stays booked yet.<br>Tap the + to add yours.</div>');
  }

  function canManageBooking(b) {
    // App owner and cabin stewards can edit every stay.
    if (state.isOwner || state._editAll) return true;
    const myName = (state.profile && state.profile.full_name || "").trim().toLowerCase();
    const mine = !!myName && (b.guest_name || "").trim().toLowerCase() === myName;
    // You can edit your own; plus anyone the family tree grants you (your whole
    // branch below a ticked node).
    const viaTree = !!(state._manageNames && state._manageNames[normKey(b.guest_name)]);
    return b.user_id === state.user.id || mine || viaTree;
  }
  function bookingCard(b) {
    const myName = (state.profile && state.profile.full_name || "").trim().toLowerCase();
    const mine = !!myName && (b.guest_name || "").trim().toLowerCase() === myName;
    const canManage = canManageBooking(b);
    const col = bookingColor(b);
    return '<div class="card" style="border-left:5px solid ' + col + '">' +
      '<div style="flex:1">' +
        '<h3><span class="color-chip" style="background:' + col + '"></span>' + esc(b.guest_name) + (mine ? ' <span class="pill done">You</span>' : "") + "</h3>" +
        '<div class="small muted">' + esc(fmtRange(b.start_date, b.end_date)) + " · " + nights(b.start_date, b.end_date) + " night" + (nights(b.start_date, b.end_date) === 1 ? "" : "s") + "</div>" +
        (b.notes ? '<div class="small" style="margin-top:4px">' + esc(b.notes) + "</div>" : "") +
      "</div>" +
      (canManage
        ? '<div class="row" style="margin-top:12px;gap:8px">' +
            '<button class="btn ghost sm" data-act="edit-booking" data-id="' + b.id + '">Edit dates</button>' +
            '<button class="btn ghost sm" data-act="del-booking" data-id="' + b.id + '">Cancel</button>' +
          "</div>"
        : "") +
      "</div>";
  }

  function bookingForm(arg) {
    const editing = arg && typeof arg === "object" ? arg : null;
    const prefillStart = typeof arg === "string" ? arg : null;
    const name = editing ? editing.guest_name : (state.profile && state.profile.full_name || "");
    const s = editing ? editing.start_date : (prefillStart || todayYmd());
    const e = editing ? editing.end_date : s;
    const notes = editing ? (editing.notes || "") : "";
    // Suggest existing household names so couples book under one consistent
    // name (and therefore one consistent color) instead of retyping variations.
    const known = [...new Set((state._bookings || []).map((b) => (b.guest_name || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const datalist = '<datalist id="bk-names">' + known.map((n) => '<option value="' + esc(n) + '"></option>').join("") + "</datalist>";
    openModal(
      '<div class="modal-head"><h2>' + (editing ? "Edit stay" : "Add a stay") + '</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>Who\'s coming?</label><input id="bk-name" list="bk-names" value="' + esc(name) + '" placeholder="Start typing a name…" />' + datalist + "</div>" +
      '<div class="row pair" style="gap:12px">' +
        '<div class="field" style="flex:1"><label>Arrive</label><input id="bk-start" type="date" value="' + esc(s) + '" /></div>' +
        '<div class="field" style="flex:1"><label>Leave</label><input id="bk-end" type="date" value="' + esc(e) + '" /></div>' +
      "</div>" +
      '<div class="field"><label>Notes (optional)</label><textarea id="bk-notes" placeholder="Bringing the dog, arriving late, etc.">' + esc(notes) + "</textarea></div>" +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-booking" data-id="' + (editing ? editing.id : "") + '">' + (editing ? "Save changes" : "Save stay") + "</button></div>"
    );
    const start = document.getElementById("bk-start");
    const end = document.getElementById("bk-end");
    start.addEventListener("change", () => { if (end.value < start.value) end.value = start.value; });
  }

  async function saveBooking(id) {
    const name = document.getElementById("bk-name").value.trim();
    const start = document.getElementById("bk-start").value;
    const end = document.getElementById("bk-end").value;
    const notes = document.getElementById("bk-notes").value.trim();
    if (!name) { toast("Please add a name.", "err"); return; }
    if (!start || !end) { toast("Please pick both dates.", "err"); return; }
    if (end < start) { toast("The leave date can't be before the arrive date.", "err"); return; }

    // Friendly conflict check first (ignore the stay being edited).
    let cq = sb.from("bookings").select("*").lte("start_date", end).gte("end_date", start);
    if (id) cq = cq.neq("id", id);
    const { data: clash } = await cq.order("start_date").limit(1);
    if (clash && clash.length) { showConflict(clash[0]); return; }

    const btn = document.querySelector('[data-act="save-booking"]');
    if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
    const payload = { guest_name: name, start_date: start, end_date: end, notes: notes || null };
    const { error } = id
      ? await sb.from("bookings").update(payload).eq("id", id)
      : await sb.from("bookings").insert({ user_id: state.user.id, ...payload });
    if (error) {
      if (error.code === "23P01" || /overlap|exclude/i.test(error.message)) {
        let c2q = sb.from("bookings").select("*").lte("start_date", end).gte("end_date", start);
        if (id) c2q = c2q.neq("id", id);
        const { data: c2 } = await c2q.limit(1);
        if (c2 && c2.length) { showConflict(c2[0]); return; }
      }
      toast(error.message, "err");
      if (btn) { btn.disabled = false; btn.textContent = id ? "Save changes" : "Save stay"; }
      return;
    }
    closeModal();
    toast(id ? "Dates updated. ✓" : "Stay booked! 🎉");
    viewCalendar();
  }

  function showConflict(b) {
    openModal(
      '<div class="modal-head"><h2>⚠️ Dates already taken</h2></div>' +
      '<div class="conflict-box">Your dates conflict with ' + esc(b.guest_name) + "'s dates<br>(" +
        esc(fmtRange(b.start_date, b.end_date)) + ").</div>" +
      '<p class="note">The cabin\'s already spoken for then. Pick different dates and try again — nothing was overwritten.</p>' +
      '<div class="actions"><button class="btn" data-act="close">Got it</button></div>',
      "conflict"
    );
  }

  async function delBooking(id) {
    const { error } = await sb.from("bookings").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    toast("Stay cancelled.");
    viewCalendar();
  }

  /* ---------------- WORK ORDERS ---------------- */
  async function viewWork() {
    loading();
    const { data, error } = await sb.from("work_orders").select("*").order("created_at", { ascending: false });
    if (error) { viewEl().innerHTML = errBox(error); return; }
    const open = (data || []).filter((w) => w.status !== "done");
    const done = (data || []).filter((w) => w.status === "done");
    viewEl().innerHTML =
      '<div class="view-head"><h2>Work Orders</h2></div>' +
      '<p class="muted small" style="margin-top:-6px">Something need fixing or updating around the cabin? Log it here.</p>' +
      (open.length ? '<div class="list">' + open.map(workCard).join("") + "</div>"
        : '<div class="empty"><div class="big">✅</div>Nothing needs attention right now.</div>') +
      (done.length ? '<div class="section-label">Done</div><div class="list">' + done.map(workCard).join("") + "</div>" : "");
    fab("add-work", "Add work order");
  }

  function workCard(w) {
    const canDel = w.created_by === state.user.id || state.isOwner;
    const next = w.status === "open" ? "in_progress" : w.status === "in_progress" ? "done" : "open";
    const nextLbl = next === "in_progress" ? "Start" : next === "done" ? "Mark done" : "Reopen";
    return '<div class="card' + (w.status === "done" ? "" : "") + '">' +
      '<div class="row" style="align-items:flex-start">' +
        '<div style="flex:1">' +
          '<h3 class="' + (w.status === "done" ? "strike" : "") + '">' + esc(w.title) + "</h3>" +
          '<div class="row" style="gap:6px;margin:4px 0">' +
            '<span class="pill ' + w.category + '">' + (w.category === "repair" ? "🔧 Repair" : "✨ Update") + "</span>" +
            '<span class="pill ' + w.status + '">' + statusLabel(w.status) + "</span>" +
          "</div>" +
          (w.location ? '<div class="tiny muted">📍 ' + esc(w.location) + "</div>" : "") +
          (w.description ? '<div class="small" style="margin-top:4px">' + esc(w.description) + "</div>" : "") +
        "</div>" +
      "</div>" +
      '<div class="row" style="margin-top:10px;gap:8px">' +
        '<button class="btn ghost sm" data-act="cycle-work" data-id="' + w.id + '" data-next="' + next + '">' + nextLbl + "</button>" +
        (canDel ? '<button class="btn ghost sm" data-act="del-work" data-id="' + w.id + '">Delete</button>' : "") +
      "</div></div>";
  }
  function statusLabel(s) { return s === "open" ? "Open" : s === "in_progress" ? "In progress" : "Done"; }

  function workForm() {
    openModal(
      '<div class="modal-head"><h2>New work order</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>What needs work?</label><input id="wk-title" placeholder="e.g. Kitchen faucet drips" /></div>' +
      '<div class="field"><label>Where in the cabin?</label><input id="wk-loc" placeholder="e.g. Kitchen" /></div>' +
      '<div class="field"><label>Is it a repair or an update?</label>' +
        '<select id="wk-cat"><option value="repair">🔧 Repair — something\'s broken</option><option value="update">✨ Update — improve / replace</option></select></div>' +
      '<div class="field"><label>Details (optional)</label><textarea id="wk-desc" placeholder="Anything helpful to know"></textarea></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-work">Add it</button></div>'
    );
  }

  async function saveWork() {
    const title = document.getElementById("wk-title").value.trim();
    if (!title) { toast("Give it a short title.", "err"); return; }
    const { error } = await sb.from("work_orders").insert({
      created_by: state.user.id, title,
      location: document.getElementById("wk-loc").value.trim() || null,
      category: document.getElementById("wk-cat").value,
      description: document.getElementById("wk-desc").value.trim() || null,
    });
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Work order added."); viewWork();
  }
  async function cycleWork(id, next) {
    const { error } = await sb.from("work_orders").update({ status: next }).eq("id", id);
    if (error) { toast(error.message, "err"); return; } viewWork();
  }
  async function delWork(id) {
    const { error } = await sb.from("work_orders").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; } toast("Deleted."); viewWork();
  }

  /* ---------------- SUPPLIES ---------------- */
  async function viewSupplies() {
    loading();
    const { data, error } = await sb.from("supplies").select("*").order("created_at", { ascending: false });
    if (error) { viewEl().innerHTML = errBox(error); return; }
    const needed = (data || []).filter((s) => s.status === "needed");
    const stocked = (data || []).filter((s) => s.status === "stocked");
    viewEl().innerHTML =
      '<div class="view-head"><h2>Supplies</h2></div>' +
      '<p class="muted small" style="margin-top:-6px">Running low on something? Add it so the next person knows to grab it.</p>' +
      '<div class="section-label">Need to buy (' + needed.length + ")</div>" +
      (needed.length ? '<div class="list">' + needed.map(supplyCard).join("") + "</div>"
        : '<div class="empty"><div class="big">🧺</div>All stocked up!</div>') +
      (stocked.length ? '<div class="section-label">Stocked</div><div class="list">' + stocked.map(supplyCard).join("") + "</div>" : "");
    fab("add-supply", "Add supply");
  }

  function supplyCard(s) {
    const canDel = s.added_by === state.user.id || state.isOwner;
    const toStatus = s.status === "needed" ? "stocked" : "needed";
    return '<div class="card"><div class="row">' +
      '<div style="flex:1"><h3 class="' + (s.status === "stocked" ? "strike" : "") + '" style="font-size:15px">' + esc(s.name) +
        (s.quantity ? ' <span class="muted small">· ' + esc(s.quantity) + "</span>" : "") + "</h3></div>" +
      '<button class="btn ' + (s.status === "needed" ? "" : "ghost") + ' sm" data-act="toggle-supply" data-id="' + s.id + '" data-status="' + toStatus + '">' +
        (s.status === "needed" ? "Got it" : "Need again") + "</button>" +
      (canDel ? '<button class="btn ghost sm" data-act="del-supply" data-id="' + s.id + '">✕</button>' : "") +
      "</div></div>";
  }

  function supplyForm() {
    openModal(
      '<div class="modal-head"><h2>Add a supply</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>Item</label><input id="sp-name" placeholder="e.g. Paper towels" /></div>' +
      '<div class="field"><label>How much / how many (optional)</label><input id="sp-qty" placeholder="e.g. 2 rolls, 1 box" /></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-supply">Add to list</button></div>'
    );
    document.getElementById("sp-name").focus();
  }
  async function saveSupply() {
    const name = document.getElementById("sp-name").value.trim();
    if (!name) { toast("What's the item?", "err"); return; }
    const { error } = await sb.from("supplies").insert({
      added_by: state.user.id, name, quantity: document.getElementById("sp-qty").value.trim() || null,
    });
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Added to the list."); viewSupplies();
  }
  async function toggleSupply(id, status) {
    const { error } = await sb.from("supplies").update({ status }).eq("id", id);
    if (error) { toast(error.message, "err"); return; } viewSupplies();
  }
  async function delSupply(id) {
    const { error } = await sb.from("supplies").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; } viewSupplies();
  }

  /* ---------------- PROCEDURES ---------------- */
  async function viewProcedures() {
    loading();
    const { data, error } = await sb.from("procedures").select("*");
    if (error) { viewEl().innerHTML = errBox(error); return; }
    const map = {}; (data || []).forEach((p) => (map[p.kind] = p));
    viewEl().innerHTML =
      '<div class="view-head"><h2>Cabin Procedures</h2></div>' +
      '<p class="muted small" style="margin-top:-6px">The full open &amp; close routine, always up to date.</p>' +
      procCard("opening", "🌲 Opening the Cabin", map.opening) +
      procCard("closing", "❄️ Closing the Cabin", map.closing);
  }
  function procCard(kind, title, p) {
    const content = (p && p.content) || "Nothing here yet.";
    return '<div class="card">' +
      '<div class="row"><h3 style="flex:1">' + title + "</h3>" +
        (state.isOwner ? '<button class="btn ghost sm" data-act="edit-proc" data-kind="' + kind + '">Edit</button>' : "") +
      "</div>" +
      '<div class="proc">' + renderProcContent(content) + "</div>" +
      (p && p.updated_at ? '<div class="tiny muted" style="margin-top:12px">Updated ' + esc(timeAgo(p.updated_at)) + "</div>" : "") +
      "</div>";
  }

  // Turn the owner's plain-text procedures into clean, segmented HTML:
  // ALL-CAPS lines become section headers, "Label:" lines become sub-headers,
  // "1." lines become numbered steps, "- " lines become bullets, and
  // "Label: value" lines (Wi-Fi, contacts) become tidy rows.
  function renderProcContent(text) {
    const lines = String(text).split(/\r?\n/);
    let html = "", steps = [], rows = [], bullets = [];
    const flushSteps = () => { if (steps.length) { html += '<ol class="proc-steps">' + steps.map((s) => "<li>" + esc(s) + "</li>").join("") + "</ol>"; steps = []; } };
    const flushRows = () => { if (rows.length) { html += '<div class="proc-rows">' + rows.map((r) => '<div class="proc-row"><span class="k">' + esc(r.k) + '</span><span class="v">' + esc(r.v) + "</span></div>").join("") + "</div>"; rows = []; } };
    const flushBullets = () => { if (bullets.length) { html += '<ul class="proc-bullets">' + bullets.map((b) => "<li>" + esc(b) + "</li>").join("") + "</ul>"; bullets = []; } };
    const flushAll = () => { flushSteps(); flushRows(); flushBullets(); };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      let m;
      if ((m = line.match(/^(\d+)[.)]\s+(.*)$/))) { flushRows(); flushBullets(); steps.push(m[2]); continue; }
      if ((m = line.match(/^[-•*]\s+(.*)$/))) { flushSteps(); flushRows(); bullets.push(m[1]); continue; }
      // "Label: value" row (Wi-Fi, contacts) — short label + short value only, so
      // prose sentences that happen to contain a colon stay as paragraphs.
      if ((m = line.match(/^([^:]{1,30}):\s+(.{1,45})$/))) { flushSteps(); flushBullets(); rows.push({ k: m[1], v: m[2] }); continue; }
      // Sub-header: a short line that ends with a colon (e.g. "Garage water heater:").
      if (/^.{1,40}:\s*$/.test(line)) { flushAll(); html += '<div class="proc-sub">' + esc(line.replace(/:\s*$/, "")) + "</div>"; continue; }
      // Section header: an all-caps line.
      const alpha = line.replace(/\([^)]*\)/g, "").replace(/[^A-Za-z]/g, "");
      if (alpha.length >= 2 && alpha === alpha.toUpperCase()) {
        if (/CABIN/.test(line) && /(OPENING|CLOSING|ARRIVAL|DEPARTURE)/.test(line)) continue; // card already titled
        flushAll(); html += '<div class="proc-h">' + esc(line) + "</div>"; continue;
      }
      flushAll(); html += '<p class="proc-p">' + esc(line) + "</p>";
    }
    flushAll();
    return html || '<p class="proc-p muted">Nothing here yet.</p>';
  }
  async function editProc(kind) {
    const { data } = await sb.from("procedures").select("*").eq("kind", kind).maybeSingle();
    openModal(
      '<div class="modal-head"><h2>Edit ' + kind + ' procedure</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><textarea id="proc-text" style="min-height:320px">' + esc((data && data.content) || "") + "</textarea></div>" +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-proc" data-kind="' + kind + '">Save</button></div>'
    );
  }
  async function saveProc(kind) {
    const content = document.getElementById("proc-text").value;
    const { error } = await sb.from("procedures").update({
      content, updated_at: new Date().toISOString(), updated_by: state.user.id,
    }).eq("kind", kind);
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Procedures updated."); viewProcedures();
  }

  /* ---------------- PRIVATE (owner only): Upkeep + Costs ---------------- */
  function privBody() { return document.getElementById("priv-body"); }
  function viewMaintenance() {
    const pt = state.privTab || "upkeep";
    viewEl().innerHTML =
      '<div class="view-head"><h2>Private</h2><div class="spacer"></div><span class="lock-note">🔒 Only you</span></div>' +
      '<div class="segmented">' +
        '<button data-act="priv-tab" data-pt="upkeep" class="' + (pt === "upkeep" ? "active" : "") + '">🗓️ Upkeep</button>' +
        '<button data-act="priv-tab" data-pt="costs" class="' + (pt === "costs" ? "active" : "") + '">🧾 Costs</button>' +
        '<button data-act="priv-tab" data-pt="family" class="' + (pt === "family" ? "active" : "") + '">🌳 Family</button>' +
      "</div>" +
      '<div id="priv-body"><div class="loading"><div class="spin"></div>Loading…</div></div>';
    if (pt === "costs") viewCosts(); else if (pt === "family") viewFamily(); else viewUpkeep();
  }
  function setPrivTab(pt) { state.privTab = pt; viewMaintenance(); window.scrollTo(0, 0); }

  /* ---- Upkeep schedule ---- */
  function addMonthsYmd(dateStr, months) { const d = parseYmd(dateStr); d.setMonth(d.getMonth() + months); return ymd(d); }
  function dueStatus(r) {
    if (!r.next_due) return { key: "none", label: "No due date" };
    const t = todayYmd();
    if (r.next_due < t) return { key: "overdue", label: "Overdue" };
    if (r.next_due <= ymd(new Date(Date.now() + 30 * 86400000))) return { key: "soon", label: "Due soon" };
    return { key: "ok", label: "Scheduled" };
  }
  function upkeepSort(a, b) {
    if (!a.next_due && !b.next_due) return (a.title || "").localeCompare(b.title || "");
    if (!a.next_due) return 1; if (!b.next_due) return -1;
    return a.next_due.localeCompare(b.next_due);
  }
  async function viewUpkeep() {
    const { data, error } = await sb.from("upkeep").select("*");
    const body = privBody(); if (!body) return;
    if (error) { body.innerHTML = errBox(error); return; }
    state._upkeep = {};
    const rows = (data || []).slice().sort(upkeepSort);
    rows.forEach((r) => { state._upkeep[r.id] = r; });
    body.innerHTML =
      '<p class="muted small" style="margin-top:-4px">What gets done, by who, and when it\'s due next.</p>' +
      (rows.length ? '<div class="list">' + rows.map(upkeepCard).join("") + "</div>"
        : '<div class="empty"><div class="big">🗓️</div>No upkeep tasks yet.<br>Tap + to add one (e.g. “Service the furnace”).</div>');
    fab("add-upkeep", "Add task");
  }
  function upkeepCard(r) {
    const st = dueStatus(r);
    return '<div class="card">' +
      '<div style="flex:1">' +
        '<h3 style="font-size:16px">' + esc(r.title) + "</h3>" +
        '<div style="margin-top:5px"><span class="pill due_' + st.key + '">' + (st.key === "overdue" ? "⚠️ " : "") + esc(st.label) +
          (r.next_due ? " · " + esc(fmtLong(r.next_due)) : "") + "</span></div>" +
        '<div class="upkeep-meta">' +
          '<span class="k">Last done: <b>' + (r.last_done ? esc(fmtLong(r.last_done)) : "—") + "</b>" +
            (r.done_by ? " by <b>" + esc(r.done_by) + "</b>" : "") + "</span>" +
          (r.interval_months ? '<span class="k">Repeats every <b>' + r.interval_months + " month" + (r.interval_months == 1 ? "" : "s") + "</b></span>" : "") +
          (r.notes ? '<span class="k">' + esc(r.notes) + "</span>" : "") +
        "</div>" +
      "</div>" +
      '<div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">' +
        '<button class="btn sm" data-act="done-upkeep" data-id="' + r.id + '">✓ Mark done</button>' +
        '<button class="btn ghost sm" data-act="edit-upkeep" data-id="' + r.id + '">Edit</button>' +
        '<button class="btn ghost sm" data-act="del-upkeep" data-id="' + r.id + '">Delete</button>' +
      "</div></div>";
  }
  function upkeepForm(r) {
    const isEdit = !!r; r = r || {};
    const who = r.done_by || (state.profile && state.profile.full_name) || "";
    openModal(
      '<div class="modal-head"><h2>' + (isEdit ? "Edit task" : "New upkeep task") + '</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>Task</label><input id="up-title" value="' + esc(r.title || "") + '" placeholder="e.g. Service the furnace" /></div>' +
      '<div class="row pair" style="gap:12px">' +
        '<div class="field" style="flex:1"><label>Last done</label><input id="up-last" type="date" value="' + esc(r.last_done || "") + '" /></div>' +
        '<div class="field" style="flex:1"><label>Done by</label><input id="up-by" value="' + esc(who) + '" placeholder="Name" /></div>' +
      "</div>" +
      '<div class="row pair" style="gap:12px">' +
        '<div class="field" style="flex:1"><label>Repeat every (months)</label><input id="up-int" type="number" inputmode="numeric" min="1" value="' + esc(r.interval_months || "") + '" placeholder="e.g. 12" /></div>' +
        '<div class="field" style="flex:1"><label>Next due</label><input id="up-next" type="date" value="' + esc(r.next_due || "") + '" /></div>' +
      "</div>" +
      '<p class="tiny muted" style="margin-top:-4px">Leave “Next due” blank and it\'s auto-set from “Last done” + the repeat interval.</p>' +
      '<div class="field"><label>Notes (optional)</label><textarea id="up-notes">' + esc(r.notes || "") + "</textarea></div>" +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-upkeep" data-id="' + (r.id || "") + '">Save</button></div>'
    );
  }
  async function saveUpkeep(id) {
    const title = document.getElementById("up-title").value.trim();
    if (!title) { toast("Give the task a name.", "err"); return; }
    const last = document.getElementById("up-last").value || null;
    const intRaw = document.getElementById("up-int").value;
    const interval = intRaw === "" ? null : Math.max(1, parseInt(intRaw, 10) || 0) || null;
    let next = document.getElementById("up-next").value || null;
    if (!next && last && interval) next = addMonthsYmd(last, interval);
    const row = {
      title, last_done: last, done_by: document.getElementById("up-by").value.trim() || null,
      interval_months: interval, next_due: next, notes: document.getElementById("up-notes").value.trim() || null,
    };
    const q = id ? sb.from("upkeep").update(row).eq("id", id) : sb.from("upkeep").insert(row);
    const { error } = await q;
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Saved."); viewUpkeep();
  }
  function doneUpkeepForm(id) {
    const r = (state._upkeep || {})[id] || {};
    const suggestNext = r.interval_months ? addMonthsYmd(todayYmd(), r.interval_months) : (r.next_due || "");
    openModal(
      '<div class="modal-head"><h2>Mark done</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<p class="muted small">' + esc(r.title || "") + "</p>" +
      '<div class="row pair" style="gap:12px">' +
        '<div class="field" style="flex:1"><label>Date done</label><input id="dn-date" type="date" value="' + todayYmd() + '" /></div>' +
        '<div class="field" style="flex:1"><label>Done by</label><input id="dn-by" value="' + esc((state.profile && state.profile.full_name) || "") + '" placeholder="Name" /></div>' +
      "</div>" +
      '<div class="field"><label>Next due (optional)</label><input id="dn-next" type="date" value="' + esc(suggestNext) + '" /></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-done" data-id="' + id + '">Save</button></div>'
    );
  }
  async function saveDone(id) {
    const date = document.getElementById("dn-date").value || todayYmd();
    const { error } = await sb.from("upkeep").update({
      last_done: date,
      done_by: document.getElementById("dn-by").value.trim() || null,
      next_due: document.getElementById("dn-next").value || null,
    }).eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Nice — logged. ✓"); viewUpkeep();
  }
  async function delUpkeep(id) {
    const { error } = await sb.from("upkeep").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; } toast("Deleted."); viewUpkeep();
  }

  /* ---- Costs log (grouped by year, collapsible) ---- */
  async function viewCosts() {
    const { data, error } = await sb.from("maintenance").select("*").order("service_date", { ascending: false, nullsFirst: false });
    const body = privBody(); if (!body) return;
    if (error) { body.innerHTML = errBox(error); return; }
    const rows = data || [];
    // Group by year of service_date (undated last).
    const groups = {};
    rows.forEach((r) => { const y = r.service_date ? r.service_date.slice(0, 4) : "Undated"; (groups[y] = groups[y] || []).push(r); });
    const years = Object.keys(groups).sort((a, b) => (a === "Undated" ? 1 : b === "Undated" ? -1 : b.localeCompare(a)));
    const curYear = String(new Date().getFullYear());
    if (!state._costsOpen) state._costsOpen = {};
    const isOpen = (y) => (y in state._costsOpen ? state._costsOpen[y] : y === curYear);
    body.innerHTML =
      (rows.length
        ? years.map((y) => {
            const yr = groups[y];
            const yt = yr.reduce((s, r) => s + (Number(r.cost) || 0), 0);
            const open = isOpen(y);
            return '<div class="year-group">' +
              '<button class="year-head" data-act="toggle-year" data-year="' + esc(y) + '">' +
                '<span class="yr-caret' + (open ? " open" : "") + '">▸</span>' +
                '<span class="yr-label">' + esc(y) + '</span>' +
                '<span class="yr-count">' + yr.length + " item" + (yr.length === 1 ? "" : "s") + "</span>" +
                '<span class="yr-total">' + money(yt) + "</span>" +
              "</button>" +
              '<div class="year-body' + (open ? "" : " hidden") + '">' + yr.map(maintCard).join("") + "</div>" +
            "</div>";
          }).join("")
        : '<div class="empty"><div class="big">🧾</div>No costs logged yet.<br>Tap + to add a repair or bill.</div>');
    fab("add-maint", "Add cost");
  }
  function toggleYear(y) {
    if (!state._costsOpen) state._costsOpen = {};
    const cur = (y in state._costsOpen) ? state._costsOpen[y] : (y === String(new Date().getFullYear()));
    state._costsOpen[y] = !cur;
    viewCosts();
  }
  function maintCard(r) {
    return '<div class="card"><div class="row" style="align-items:flex-start">' +
      '<div style="flex:1"><h3 style="font-size:15px">' + esc(r.description) + "</h3>" +
        '<div class="tiny muted">' + (r.service_date ? esc(fmtLong(r.service_date)) : "No date") +
          (r.vendor ? " · " + esc(r.vendor) : "") + "</div>" +
        (r.notes ? '<div class="small" style="margin-top:4px">' + esc(r.notes) + "</div>" : "") +
      "</div>" +
      '<div style="text-align:right"><div class="cost">' + money(r.cost) + "</div>" +
        '<button class="btn ghost sm" data-act="del-maint" data-id="' + r.id + '" style="margin-top:8px">Delete</button></div>' +
      "</div></div>";
  }
  function maintForm() {
    openModal(
      '<div class="modal-head"><h2>Log maintenance</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>What was done?</label><input id="mt-desc" placeholder="e.g. Furnace serviced" /></div>' +
      '<div class="row pair" style="gap:12px">' +
        '<div class="field" style="flex:1"><label>Cost</label><input id="mt-cost" type="number" inputmode="decimal" step="0.01" placeholder="0.00" /></div>' +
        '<div class="field" style="flex:1"><label>Date</label><input id="mt-date" type="date" value="' + todayYmd() + '" /></div>' +
      "</div>" +
      '<div class="field"><label>Vendor (optional)</label><input id="mt-vendor" placeholder="e.g. Tahoe Heating Co." /></div>' +
      '<div class="field"><label>Notes (optional)</label><textarea id="mt-notes"></textarea></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-maint">Save</button></div>'
    );
  }
  async function saveMaint() {
    const desc = document.getElementById("mt-desc").value.trim();
    if (!desc) { toast("What was done?", "err"); return; }
    const costRaw = document.getElementById("mt-cost").value;
    const { error } = await sb.from("maintenance").insert({
      description: desc,
      cost: costRaw === "" ? null : Number(costRaw),
      service_date: document.getElementById("mt-date").value || null,
      vendor: document.getElementById("mt-vendor").value.trim() || null,
      notes: document.getElementById("mt-notes").value.trim() || null,
    });
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Record saved."); viewCosts();
  }
  async function delMaint(id) {
    const { error } = await sb.from("maintenance").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; } toast("Deleted."); viewCosts();
  }

  /* ---- Family tree (owner builds it; controls who can edit whose dates) ---- */
  function famChildren(rows) {
    const kids = {};
    rows.forEach((r) => { const p = r.parent_id || "__root__"; (kids[p] = kids[p] || []).push(r); });
    Object.keys(kids).forEach((k) => kids[k].sort((a, b) => (a.name || "").localeCompare(b.name || "")));
    return kids;
  }
  async function viewFamily() {
    const { data, error } = await sb.from("family_tree").select("*");
    const body = privBody(); if (!body) return;
    if (error) { body.innerHTML = errBox(error); return; }
    const rows = data || [];
    state._family = {};
    rows.forEach((r) => { state._family[r.id] = r; });
    // Stash known booking names + family emails so the Add/Edit form can suggest them.
    try {
      const { data: bk } = await sb.from("bookings").select("guest_name");
      state._famNameHints = [...new Set((bk || []).map((b) => (b.guest_name || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    } catch (e) { state._famNameHints = []; }
    try {
      const { data: mm } = await sb.from("members").select("email");
      state._memberEmails = [...new Set((mm || []).map((m) => (m.email || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    } catch (e) { state._memberEmails = []; }
    const kids = famChildren(rows);
    const countDesc = (id) => (kids[id] || []).reduce((s, c) => s + 1 + countDesc(c.id), 0);
    const renderNode = (r, depth) => {
      const childList = kids[r.id] || [];
      const hasKids = childList.length > 0;
      const descN = countDesc(r.id);
      const col = colorForName(r.name);
      return '<div class="fam-node" style="margin-left:' + (depth * 16) + 'px">' +
        '<div class="card fam-card">' +
          '<div class="row" style="align-items:center;gap:8px">' +
            '<span class="color-chip" style="background:' + col + ';color:' + textOn(col) + '">' + esc(initialsOf(r.name)) + "</span>" +
            '<div style="flex:1;min-width:0"><h3 style="font-size:15px;margin:0">' + esc(r.name) +
              (r.can_edit_all ? ' <span class="pill done">Steward</span>' : "") + "</h3>" +
              '<div class="tiny muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                ((r.emails && r.emails.length) ? "📧 " + esc(r.emails.join(", ")) : '<span style="opacity:.75">no email — matched by name</span>') +
                " · " + (hasKids ? descN + " below" : "no one below") + "</div></div>" +
            '<button class="btn ghost sm" data-act="fam-edit" data-id="' + r.id + '">Edit</button>' +
            '<button class="btn ghost sm" data-act="del-fam-person" data-id="' + r.id + '">✕</button>' +
          "</div>" +
          '<label class="fam-check"><input type="checkbox" data-act="toggle-fam-all" data-id="' + r.id + '"' + (r.can_edit_all ? " checked" : "") + " /> " +
            "<span><b>Cabin steward</b> — can edit <b>every</b> stay in the cabin</span></label>" +
          (hasKids
            ? '<label class="fam-check"><input type="checkbox" data-act="toggle-fam-edit" data-id="' + r.id + '"' + (r.can_edit_children ? " checked" : "") + " /> " +
                "<span>Can edit the dates of <b>everyone below them</b> (" + descN + " " + (descN === 1 ? "person" : "people") + ")</span></label>"
            : "") +
        "</div>" +
        childList.map((c) => renderNode(c, depth + 1)).join("") +
      "</div>";
    };
    const roots = kids["__root__"] || [];
    body.innerHTML =
      '<p class="muted small" style="margin-top:-4px">Build the family tree. Ticking <b>“everyone below them”</b> lets a person edit the dates of their whole branch, all the way down. <b>Cabin steward</b> lets a person edit <i>every</i> stay (not the Private tab). Add each person\'s <b>login email</b> so they\'re matched reliably; the <b>name</b> should match how their stays are booked.</p>' +
      (rows.length
        ? roots.map((r) => renderNode(r, 0)).join("")
        : '<div class="empty"><div class="big">🌳</div>No one added yet.<br>Tap the + to add the first person.</div>');
    fab("fam-add", "Add person");
  }
  function familyPersonForm(r) {
    const isEdit = !!r; r = r || {};
    const all = Object.values(state._family || {});
    // Can't parent someone to themselves or to their own descendant (no loops).
    const invalid = new Set();
    if (isEdit) {
      invalid.add(r.id);
      const collect = (pid) => all.filter((x) => x.parent_id === pid).forEach((x) => { invalid.add(x.id); collect(x.id); });
      collect(r.id);
    }
    const parentOpts = ['<option value="">— No one (top of the tree) —</option>']
      .concat(all.filter((x) => !invalid.has(x.id)).sort((a, b) => (a.name || "").localeCompare(b.name || ""))
        .map((x) => '<option value="' + x.id + '"' + (r.parent_id === x.id ? " selected" : "") + ">" + esc(x.name) + "</option>")).join("");
    const hints = (state._famNameHints || []);
    const datalist = '<datalist id="fp-names">' + hints.map((n) => '<option value="' + esc(n) + '"></option>').join("") + "</datalist>";
    const emails = (state._memberEmails || []);
    openModal(
      '<div class="modal-head"><h2>' + (isEdit ? "Edit person" : "Add a person") + '</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>Name (match the booking name)</label><input id="fp-name" list="fp-names" value="' + esc(r.name || "") + '" placeholder="e.g. Deb &amp; Vic" />' + datalist + "</div>" +
      '<div class="field"><label>Login emails <span class="muted">(one per line)</span></label>' +
        '<textarea id="fp-email" rows="2" placeholder="debby@example.com&#10;mark@example.com">' + esc(((r.emails || [])).join("\n")) + "</textarea>" +
        '<p class="tiny muted" style="margin-top:6px">The email(s) they sign in with — add more than one if a couple both book under this name. If set, we match by email (reliable); leave blank to match by the name above.' +
        (emails.length ? " Family emails: " + esc(emails.join(", ")) : "") + "</p></div>" +
      '<div class="field"><label>Who are they under?</label><select id="fp-parent">' + parentOpts + "</select>" +
        '<p class="tiny muted" style="margin-top:6px">Their “parent” is the person who can be given power to edit <i>their</i> dates.</p></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="save-fam-person" data-id="' + (r.id || "") + '">Save</button></div>'
    );
    document.getElementById("fp-name").focus();
  }
  async function saveFamilyPerson(id) {
    const name = (document.getElementById("fp-name").value || "").trim();
    if (!name) { toast("Add a name.", "err"); return; }
    const parent_id = document.getElementById("fp-parent").value || null;
    const emails = [...new Set((document.getElementById("fp-email").value || "")
      .split(/[\n,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => x.indexOf("@") > 0))];
    const row = { name, parent_id, emails };
    const { error } = id
      ? await sb.from("family_tree").update(row).eq("id", id)
      : await sb.from("family_tree").insert(row);
    if (error) { toast(error.message, "err"); return; }
    closeModal(); toast("Saved."); viewFamily();
  }
  async function toggleFamEdit(id, checked) {
    const { error } = await sb.from("family_tree").update({ can_edit_children: checked }).eq("id", id);
    if (error) { toast(error.message, "err"); viewFamily(); return; }
    if (state._family && state._family[id]) state._family[id].can_edit_children = checked;
    toast(checked ? "Edit access granted." : "Edit access removed.");
  }
  async function toggleFamAll(id, checked) {
    const { error } = await sb.from("family_tree").update({ can_edit_all: checked }).eq("id", id);
    if (error) { toast(error.message, "err"); viewFamily(); return; }
    if (state._family && state._family[id]) state._family[id].can_edit_all = checked;
    viewFamily(); // refresh the Steward badge
    toast(checked ? "Cabin steward — can edit every stay." : "Steward access removed.");
  }
  async function delFamilyPerson(id) {
    const { error } = await sb.from("family_tree").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    toast("Removed."); viewFamily();
  }

  /* ---------------- NEWS ---------------- */
  async function refreshNews(popupIfNew) {
    const { data } = await sb.from("news").select("*").order("created_at", { ascending: false });
    state.news = data || [];
    const seen = (state.profile && state.profile.news_seen_at) || "2000-01-01";
    const unseen = state.news.filter((n) => new Date(n.created_at) > new Date(seen));
    state.unseen = unseen.length;
    const dot = document.getElementById("news-dot");
    if (dot) dot.classList.toggle("hidden", state.unseen === 0);
    if (popupIfNew && unseen.length) newsPopup(unseen);
  }

  function newsPopup(items) {
    openModal(
      '<div class="modal-head"><h2>📣 Cabin News</h2><div class="spacer"></div></div>' +
      '<p class="muted small">Here\'s what\'s new since you last checked:</p>' +
      items.map(newsItem).join("") +
      '<div class="actions"><button class="btn" data-act="dismiss-news">Got it</button></div>'
    );
  }
  function newsImg(n) {
    return n.image_url ? '<img class="news-img" src="' + esc(n.image_url) + '" alt="" loading="lazy" />' : "";
  }
  function newsItem(n) {
    return '<div class="news-item"><h3>' + esc(n.title) + '</h3><div class="when">' + esc(timeAgo(n.created_at)) +
      '</div><div class="body">' + esc(n.body) + "</div>" + newsImg(n) + "</div>";
  }

  async function markNewsSeen() {
    const now = new Date().toISOString();
    state.profile.news_seen_at = now; state.unseen = 0;
    const dot = document.getElementById("news-dot"); if (dot) dot.classList.add("hidden");
    await sb.from("profiles").update({ news_seen_at: now }).eq("id", state.user.id);
  }

  async function openNews() {
    await refreshNews(false);
    openModal(
      '<div class="modal-head"><h2>📣 Cabin News</h2><div class="spacer"></div><button class="x" data-act="close-news">×</button></div>' +
      (state.isOwner ? '<button class="btn red block" data-act="post-news" style="margin-bottom:16px">+ Post an update</button>' : "") +
      (state.news.length ? state.news.map(newsItemOwner).join("")
        : '<div class="empty"><div class="big">📰</div>No news yet.</div>')
    );
    markNewsSeen();
  }
  function newsItemOwner(n) {
    return '<div class="news-item"><div class="row"><h3 style="flex:1">' + esc(n.title) + "</h3>" +
      (state.isOwner ? '<button class="x" data-act="del-news" data-id="' + n.id + '" title="Delete">🗑</button>' : "") +
      '</div><div class="when">' + esc(timeAgo(n.created_at)) + '</div><div class="body">' + esc(n.body) + "</div>" + newsImg(n) + "</div>";
  }
  function newsForm() {
    openModal(
      '<div class="modal-head"><h2>Post cabin news</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<p class="muted small">Everyone will get a pop-up next time they open Moose Tracker.</p>' +
      '<div class="field"><label>Headline</label><input id="nw-title" placeholder="e.g. New Wi-Fi password" /></div>' +
      '<div class="field"><label>Details</label><textarea id="nw-body" placeholder="What changed and what people need to know"></textarea></div>' +
      '<div class="field"><label>Photo (optional)</label><input id="nw-img" type="file" accept="image/*" /></div>' +
      '<div class="actions"><button class="btn ghost" data-act="close">Cancel</button><button class="btn red" data-act="save-news">Post it</button></div>'
    );
  }
  async function saveNews() {
    const title = document.getElementById("nw-title").value.trim();
    const body = document.getElementById("nw-body").value.trim();
    if (!title || !body) { toast("Add a headline and details.", "err"); return; }
    const btn = document.querySelector('[data-act="save-news"]');
    if (btn) { btn.disabled = true; btn.textContent = "Posting…"; }
    let image_url = null;
    const fileInput = document.getElementById("nw-img");
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (file) {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "." + (ext || "jpg");
      const up = await sb.storage.from("news-images").upload(path, file, { cacheControl: "3600", upsert: false });
      if (up.error) {
        toast("Image upload failed: " + up.error.message, "err");
        if (btn) { btn.disabled = false; btn.textContent = "Post it"; }
        return;
      }
      image_url = sb.storage.from("news-images").getPublicUrl(path).data.publicUrl;
    }
    const { error } = await sb.from("news").insert({ title, body, image_url, created_by: state.user.id });
    if (error) { toast(error.message, "err"); if (btn) { btn.disabled = false; btn.textContent = "Post it"; } return; }
    // Mark as seen for the poster so they don't get their own popup.
    await sb.from("profiles").update({ news_seen_at: new Date().toISOString() }).eq("id", state.user.id);
    state.profile.news_seen_at = new Date().toISOString();
    closeModal(); toast("Posted! 📣"); openNews();
  }
  async function delNews(id) {
    const { error } = await sb.from("news").delete().eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    openNews();
  }

  /* ---------------- ACCOUNT ---------------- */
  function accountModal() {
    const nm = (state.profile && state.profile.full_name) || "";
    openModal(
      '<div class="modal-head"><h2>Your account</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<div class="field"><label>Display name</label><input id="ac-name" value="' + esc(nm) + '" placeholder="Your name" /></div>' +
      '<div class="row" style="gap:12px;align-items:center;margin-bottom:6px">' +
        '<span id="ac-swatch" class="color-chip lg" style="background:' + colorForName(nm) + ';color:' + textOn(colorForName(nm)) + '">' + esc(initialsOf(nm)) + "</span>" +
        '<div class="small muted">Calendar colors follow the name on each stay.</div></div>' +
      '<p class="tiny muted">Signed in as ' + esc(state.user.email) + (state.isOwner ? " · Owner" : "") + "</p>" +
      (state.isOwner ? '<button class="btn blue block" data-act="manage-family" style="margin:6px 0 4px">👪 Manage family list</button>' : "") +
      '<div class="actions"><button class="btn ghost" data-act="sign-out">Sign out</button><button class="btn" data-act="save-name">Save</button></div>'
    );
    const inp = document.getElementById("ac-name");
    inp.addEventListener("input", () => {
      const v = inp.value.trim();
      const sw = document.getElementById("ac-swatch");
      const c = colorForName(v);
      sw.style.background = c; sw.style.color = textOn(c); sw.textContent = initialsOf(v);
    });
  }
  async function saveName() {
    const name = document.getElementById("ac-name").value.trim();
    if (!name) { toast("Name can't be empty.", "err"); return; }
    const { error } = await sb.from("profiles").update({ full_name: name }).eq("id", state.user.id);
    if (error) { toast(error.message, "err"); return; }
    state.profile.full_name = name;
    const who = document.querySelector(".who"); if (who) who.textContent = firstName();
    closeModal(); toast("Saved.");
    await loadManageNames();
    if (state.tab === "calendar") renderTab();
  }

  /* ---------------- FAMILY LIST (owner only) ---------------- */
  async function openFamily() {
    const { data, error } = await sb.from("members").select("*").order("email");
    if (error) { toast(error.message, "err"); return; }
    const list = (data || []).map((m) =>
      '<div class="card" style="padding:12px"><div class="row">' +
        '<div style="flex:1;font-size:14px">' + esc(m.email) +
          (m.email.toLowerCase() === cfg.OWNER_EMAIL.toLowerCase() ? ' <span class="pill done">Owner</span>' : "") + "</div>" +
        (m.email.toLowerCase() === cfg.OWNER_EMAIL.toLowerCase() ? ""
          : '<button class="btn ghost sm" data-act="remove-member" data-email="' + esc(m.email) + '">Remove</button>') +
      "</div></div>"
    ).join("");
    openModal(
      '<div class="modal-head"><h2>👪 Family list</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
      '<p class="muted small">Only these emails can sign in and see the cabin. Add a family member\'s email and they can log in with a magic link.</p>' +
      '<div class="row" style="gap:8px;margin-bottom:16px">' +
        '<input id="fm-email" type="email" inputmode="email" placeholder="name@example.com" style="flex:1;padding:12px 14px;border:1.5px solid var(--line);border-radius:10px" />' +
        '<button class="btn" data-act="add-member">Add</button></div>' +
      '<div class="list">' + list + "</div>"
    );
    const inp = document.getElementById("fm-email");
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") addMember(); });
    inp.focus();
  }
  async function addMember() {
    const email = (document.getElementById("fm-email").value || "").trim().toLowerCase();
    if (!email || email.indexOf("@") === -1) { toast("Enter a valid email.", "err"); return; }
    const { error } = await sb.from("members").insert({ email, added_by: state.user.id });
    if (error) {
      if (error.code === "23505") { toast("That email is already on the list."); }
      else { toast(error.message, "err"); return; }
    } else { toast("Added to the family. 👋"); }
    openFamily();
  }
  async function removeMember(email) {
    const { error } = await sb.from("members").delete().eq("email", email);
    if (error) { toast(error.message, "err"); return; }
    toast("Removed."); openFamily();
  }

  function errBox(error) {
    return '<div class="msg err" style="margin-top:20px">Couldn\'t load this: ' + esc(error.message) + "</div>";
  }

  /* ---------------- event delegation ---------------- */
  document.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) { setTab(tabBtn.dataset.tab); return; }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act, id = el.dataset.id;
    const A = {
      "send-link": sendLink,
      "verify-code": verifyCode,
      "reset-login": (ev) => { ev.preventDefault(); renderLogin(); },
      "account": accountModal,
      "sign-out": signOut,
      "save-name": saveName,
      "save-onboarding": saveOnboarding,
      "manage-family": openFamily,
      "add-member": addMember,
      "remove-member": () => removeMember(el.dataset.email),
      "close": closeModal,
      "open-news": openNews,
      "close-news": closeModal,
      "post-news": newsForm,
      "save-news": saveNews,
      "del-news": () => delNews(id),
      "dismiss-news": () => { markNewsSeen(); closeModal(); },
      // calendar
      "cal-prev": () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1); drawCalendar(); },
      "cal-next": () => { state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1); drawCalendar(); },
      "cal-today": () => { state.calMonth = startOfMonth(new Date()); drawCalendar(); },
      "add-booking": () => bookingForm(),
      "save-booking": () => saveBooking(el.dataset.id || null),
      "edit-booking": () => { const bk = (state._bookings || []).find((x) => x.id === id); if (bk) bookingForm(bk); },
      "del-booking": () => confirmDialog("Cancel this stay?", () => delBooking(id), "Cancel stay"),
      // work
      "add-work": workForm,
      "save-work": saveWork,
      "cycle-work": () => cycleWork(id, el.dataset.next),
      "del-work": () => confirmDialog("Delete this work order?", () => delWork(id)),
      // supplies
      "add-supply": supplyForm,
      "save-supply": saveSupply,
      "toggle-supply": () => toggleSupply(id, el.dataset.status),
      "del-supply": () => delSupply(id),
      // procedures
      "edit-proc": () => editProc(el.dataset.kind),
      "save-proc": () => saveProc(el.dataset.kind),
      // private: costs
      "add-maint": maintForm,
      "save-maint": saveMaint,
      "del-maint": () => confirmDialog("Delete this record?", () => delMaint(id)),
      "toggle-year": () => toggleYear(el.dataset.year),
      // private: family tree
      "fam-add": () => familyPersonForm(),
      "fam-edit": () => familyPersonForm((state._family || {})[id]),
      "save-fam-person": () => saveFamilyPerson(el.dataset.id || null),
      "toggle-fam-edit": () => toggleFamEdit(id, !!el.checked),
      "toggle-fam-all": () => toggleFamAll(id, !!el.checked),
      "del-fam-person": () => confirmDialog("Remove this person from the family tree? (Anyone under them stays, just unlinked.)", () => delFamilyPerson(id), "Remove"),
      // private: sub-tabs + upkeep schedule
      "priv-tab": () => setPrivTab(el.dataset.pt),
      "add-upkeep": () => upkeepForm(),
      "edit-upkeep": () => upkeepForm((state._upkeep || {})[id]),
      "save-upkeep": () => saveUpkeep(id),
      "done-upkeep": () => doneUpkeepForm(id),
      "save-done": () => saveDone(id),
      "del-upkeep": () => confirmDialog("Delete this task?", () => delUpkeep(id)),
    };
    if (A[act]) A[act](e);
  });

  // calendar day tap -> book from that day or show who's there
  document.addEventListener("click", (e) => {
    const cell = e.target.closest(".cal-cell[data-day]");
    if (!cell || state.tab !== "calendar") return;
    const day = cell.dataset.day;
    if (cell.classList.contains("booked")) {
      const b = (state._bookings || []).find((x) => x.start_date <= day && x.end_date >= day);
      if (b) openModal(
        '<div class="modal-head"><h2><span class="color-chip" style="background:' + bookingColor(b) + '"></span>' + esc(b.guest_name) + '</h2><div class="spacer"></div><button class="x" data-act="close">×</button></div>' +
        '<p>' + esc(fmtRange(b.start_date, b.end_date)) + " · " + nights(b.start_date, b.end_date) + " nights</p>" +
        (b.notes ? '<p class="muted">' + esc(b.notes) + "</p>" : "") +
        (canManageBooking(b)
          ? '<div class="actions"><button class="btn ghost" data-act="edit-booking" data-id="' + b.id + '">Edit dates</button><button class="btn" data-act="close">Close</button></div>'
          : '<div class="actions"><button class="btn" data-act="close">Close</button></div>'));
    } else {
      bookingForm(day);
    }
  });

  init();
})();
