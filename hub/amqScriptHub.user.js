// ==UserScript==
// @name         AMQ Script Hub
// @namespace    https://github.com/Nemesise6/AMQ-Script
// @version      1.0.10
// @description  Browse, filter and install AMQ userscripts and userstyles from inside the game, and request new ones. Open it from the gear menu: "Script Hub".
// @author       Nemesise
// @match        https://animemusicquiz.com/*
// @match        https://*.animemusicquiz.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @connect      raw.githubusercontent.com
// @connect      api.github.com
// @connect      github.com
// @connect      gist.githubusercontent.com
// @connect      greasyfork.org
// @connect      update.greasyfork.org
// @connect      *
// @downloadURL  https://github.com/Nemesise6/AMQ-Script/raw/main/hub/amqScriptHub.user.js
// @updateURL    https://github.com/Nemesise6/AMQ-Script/raw/main/hub/amqScriptHub.user.js
// ==/UserScript==

(function () {
    "use strict";

    // ---------- Configuration ----------
    const HUB_REPO = "Nemesise6/AMQ-Script";
    const HUB_BRANCH = "main";
    const DATA_PATH = "hub/scripts.json";
    const DATA_URL = `https://raw.githubusercontent.com/${HUB_REPO}/${HUB_BRANCH}/${DATA_PATH}`;
    const REQUEST_LABEL = "script-request";
    const CACHE_HOURS = 1;
    const VERSION = "1.0.10";

    const W = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    if (document.getElementById("loginPage")) return;

    const STATUS = {
        working: { label: "Working", order: 0, tip: "Tested in game with the current AMQ: works" },
        active: { label: "Untested", order: 1, tip: "Not tested yet: works as far as we know (check the last update date)" },
        outdated: { label: "Not updated", order: 2, tip: "Works, but some parts look or behave differently since AMQ changed (see the note)" },
        deprecated: { label: "Deprecated", order: 3, tip: "Replaced or abandoned: prefer its replacement" },
        broken: { label: "Broken", order: 4, tip: "Tested with the current AMQ: does not work" },
    };
    const AUTHOR_ALIASES = {
        myuki: "Mxyuki", miyuki: "Mxyuki", mxyuki: "Mxyuki",
        joske: "TheJoseph98", joske2865: "TheJoseph98", thejoseph98: "TheJoseph98",
        gw13: "Graywing13", "riven skaye": "RivenSkaye", fokjem: "RivenSkaye",
        mintydude: "MintyDude", "amq+": "4Lajf",
    };

    // ---------- State ----------
    const S = {
        data: null,
        loading: false,
        error: "",
        tab: "scripts",
        filter: { q: "", cat: "", author: "", status: "", repo: "", type: "", hideOld: false, installed: false, essential: false, fresh: false, sort: "essential" },
        open: new Set(),
        installed: new Map(), // lowercased name -> version
        admin: !!GM_getValue("hub-admin", false),
        mine: new Set(GM_getValue("hub-mine", [])), // scripts the player marked as installed (most scripts can't be detected)
        draft: GM_getValue("hub-draft", null), // { data, changes: [], acceptedIssues: [] }
        requests: null,
        editing: null, // entry being edited in admin
        checkReport: null,
    };

    // ---------- Helpers ----------
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const safeUrl = (u) => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : "");
    const today = () => new Date().toISOString().slice(0, 10);
    const $id = (id) => document.getElementById(id);

    function gmRequest({ method = "GET", url, headers = {}, data, timeout = 20000 }) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method, url, headers, data, timeout,
                onload: (r) => resolve({ status: r.status, text: r.responseText, headers: r.responseHeaders }),
                onerror: () => reject(new Error(`Network error (${url})`)),
                ontimeout: () => reject(new Error(`Timeout (${url})`)),
            });
        });
    }

    function parseHeader(text) {
        const m = String(text).match(/==User(Script|Style)==([\s\S]*?)==\/User(?:Script|Style)==/);
        if (!m) return null;
        const meta = {};
        for (const line of m[2].split(/\r?\n/)) {
            const k = line.match(/@(\S+)\s*(.*)$/);
            if (k) (meta[k[1]] ??= []).push(k[2].trim());
        }
        const one = (k) => (meta[k] && meta[k][0]) || "";
        return { type: m[1] === "Style" ? "style" : "script", name: one("name"), author: one("author"), version: one("version"), description: one("description"), downloadURL: one("downloadURL"), meta };
    }

    // github.com/o/r/blob/b/p -> github.com/o/r/raw/b/p ; returns {repo, branch, path} when it is a GitHub file
    function githubFile(url) {
        const m = String(url).match(/^https:\/\/(?:github\.com\/([^/]+)\/([^/]+)\/(?:raw|blob)\/(?:refs\/heads\/)?([^/]+)\/(.+)|raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)\/(.+))$/);
        if (!m) return null;
        const [owner, repo, branch, path] = m[1] ? [m[1], m[2], m[3], m[4]] : [m[5], m[6], m[7], m[8]];
        return { repo: `${owner}/${repo}`, owner, branch, path: path.split("?")[0] };
    }
    function rawUrl(url) {
        const g = githubFile(url);
        if (g) return `https://raw.githubusercontent.com/${g.repo}/${g.branch}/${g.path}`;
        return url;
    }

    function authorsOf(s) {
        return String(s.author || "")
            .replace(/\([^)]*\)/g, "")
            .split(/\s*(?:,|&|\|\||\band\b|\/)\s*/i)
            .map((a) => a.trim())
            .filter(Boolean)
            .map((a) => AUTHOR_ALIASES[a.toLowerCase()] || a);
    }

    function compareVersions(a, b) {
        const pa = String(a || "").split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
        const pb = String(b || "").split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const d = (pa[i] || 0) - (pb[i] || 0);
            if (d) return d;
        }
        return 0;
    }

    // unknown or retired states (the old "stale") are shown as Untested
    function normalize(d) {
        if (d && Array.isArray(d.scripts)) d.scripts.forEach((s) => { if (!STATUS[s.status]) s.status = "active"; });
        return d;
    }

    if (S.draft) normalize(S.draft.data);
    const data = () => (S.admin && S.draft ? S.draft.data : S.data);
    const catName = (id) => (data()?.categories.find((c) => c.id === id) || { name: id || "—" }).name;
    const scriptById = (id) => data()?.scripts.find((s) => s.id === id);

    // ---------- Data loading ----------
    async function loadData(force = false) {
        const cache = GM_getValue("hub-cache", null);
        if (!force && cache && Date.now() - cache.at < CACHE_HOURS * 3600e3) {
            S.data = normalize(cache.data);
            return;
        }
        S.loading = true;
        S.error = "";
        render();
        try {
            const r = await gmRequest({ url: `${DATA_URL}?t=${Date.now()}` });
            if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
            const d = JSON.parse(r.text);
            if (!Array.isArray(d.scripts)) throw new Error("Invalid catalog");
            S.data = normalize(d);
            GM_setValue("hub-cache", { at: Date.now(), data: d });
            // an open draft is rebuilt on the fresh catalog, so it never shows (or publishes) an old copy
            if (S.draft) {
                const ops = S.draft.ops || {};
                S.draft.data = normalize(Object.keys(ops).length ? applyOps(d, ops) : JSON.parse(JSON.stringify(d)));
                GM_setValue("hub-draft", S.draft);
            }
        } catch (e) {
            S.error = `Could not load the catalog: ${e.message}`;
            if (cache) S.data = normalize(cache.data);
        } finally {
            S.loading = false;
        }
    }

    // Scripts that registered in the shared "Installed Userscripts" window (joske2865 common/amqScriptInfo.js)
    // registered names often drop the "AMQ" prefix ("Chat Plus" for "AMQ Chat Plus"): compare without it
    const regKey = (n) => String(n || "").toLowerCase().replace(/^\s*amq\b/, "").replace(/[^a-z0-9]+/g, "");
    const keyOf = (s) => regKey(s.regName || s.name);
    function readInstalled() {
        S.installed.clear();
        const add = (it) => {
            const k = regKey(it.name);
            if (!S.installed.has(k)) S.installed.set(k, []);
            S.installed.get(k).push(it);
        };
        document.querySelectorAll("#installedListContainer h4").forEach((h) => {
            const name = h.querySelector(".name")?.textContent.trim();
            if (!name) return;
            add({
                name,
                author: (h.querySelector(".author")?.textContent || "").trim(),
                version: (h.querySelector(".version")?.textContent || "").trim().replace(/^v/i, ""),
                link: h.querySelector(".link")?.getAttribute("href") || "",
            });
        });
        if (!S.installed.has(regKey("AMQ Script Hub"))) add({ name: "AMQ Script Hub", author: "Nemesise", version: VERSION, link: `https://github.com/${HUB_REPO}` });
    }
    const normLink = (u) => rawUrl(String(u || "")).toLowerCase().replace(/[?#].*$/, "");
    const normAuthor = (a) => String(a || "").toLowerCase().replace(/\s+/g, " ").trim();
    function installedVersion(s) {
        if (typeOf(s) !== "script") return null;
        const found = S.installed.get(keyOf(s));
        if (!found) return null;
        const twins = data().scripts.filter((x) => typeOf(x) === "script" && keyOf(x) === keyOf(s));
        if (twins.length === 1 && found.length === 1) return found[0].version || "";
        // several catalog entries (or registrations) share this name: only claim a match we can prove
        const linkOf = (x) => [x.install, x.source, x.repo && `https://github.com/${x.repo}`].filter(Boolean).map(normLink);
        for (const it of found) {
            const l = normLink(it.link);
            const byLink = l ? twins.filter((x) => linkOf(x).some((u) => u === l || (x.repo && l.includes(`/${x.repo.toLowerCase()}/`)))) : [];
            if (byLink.length === 1) { if (byLink[0].id === s.id) return it.version || ""; continue; }
            const byAuthor = twins.filter((x) => normAuthor(x.author) === normAuthor(it.author) || authorsOf(x).map(normAuthor).join(", ") === normAuthor(it.author));
            if (byAuthor.length === 1 && byAuthor[0].id === s.id) return it.version || "";
        }
        return null;
    }

    // detected in Installed Userscripts, or marked by the player
    const isInstalled = (s) => installedVersion(s) !== null || S.mine.has(s.id);
    function toggleMine(id) {
        if (S.mine.has(id)) S.mine.delete(id); else S.mine.add(id);
        GM_setValue("hub-mine", [...S.mine]);
    }

    // ---------- UI shell ----------
    function setup() {
        addStyle();
        const modal = document.createElement("div");
        modal.className = "modal fade tab-modal";
        modal.id = "shModal";
        modal.tabIndex = -1;
        modal.setAttribute("role", "dialog");
        modal.innerHTML = `
            <div class="modal-dialog" role="document">
                <div class="modal-content">
                    <div class="modal-header">
                        <button type="button" class="close" data-dismiss="modal" aria-label="Close"><span aria-hidden="true">×</span></button>
                        <h4 class="modal-title">Script Hub</h4>
                    </div>
                    <div id="shTabs" class="tabContainer"></div>
                    <div class="modal-body" id="shBody"></div>
                </div>
            </div>`;
        (document.getElementById("gameContainer") || document.body).appendChild(modal);
        setupResize(modal.querySelector(".modal-dialog"));

        modal.addEventListener("click", onClick);
        modal.addEventListener("input", onInput);
        modal.addEventListener("change", onInput);
        // keep AMQ hotkeys away from our inputs
        modal.addEventListener("keydown", (e) => { if (e.target.matches("input, textarea, select")) e.stopPropagation(); });

        const li = document.createElement("li");
        li.className = "clickAble";
        li.id = "shGearMenu";
        li.textContent = "Script Hub";
        li.addEventListener("click", openHub);
        const settings = document.getElementById("optionListSettings");
        if (settings) settings.parentNode.insertBefore(li, settings);
        else document.querySelector("#optionsContainer > ul")?.appendChild(li);
    }

    // ---------- Resizable window (4 sides + 4 corners), size and position remembered ----------
    const MIN_W = 560, MIN_H = 320;
    function clampRect(r) {
        const vw = window.innerWidth, vh = window.innerHeight;
        const width = Math.min(Math.max(r.width, MIN_W), vw);
        const height = Math.min(Math.max(r.height, MIN_H), vh);
        const left = Math.min(Math.max(r.left, 0), vw - width);
        const top = Math.min(Math.max(r.top, 0), vh - height);
        return { left, top, width, height };
    }
    function placeDialog(dialog, r) {
        const c = clampRect(r);
        Object.assign(dialog.style, { position: "fixed", margin: "0", left: `${c.left}px`, top: `${c.top}px`, width: `${c.width}px`, height: `${c.height}px`, maxWidth: "none", transform: "none" });
        dialog.classList.add("shSized");
        return c;
    }
    function resetDialog(dialog) {
        ["position", "margin", "left", "top", "width", "height", "maxWidth", "transform"].forEach((k) => { dialog.style[k] = ""; });
        dialog.classList.remove("shSized");
        GM_setValue("hub-size", null);
    }
    function applySavedSize() {
        const dialog = document.querySelector("#shModal .modal-dialog");
        const saved = GM_getValue("hub-size", null);
        if (dialog && saved) placeDialog(dialog, saved);
    }
    function setupResize(dialog) {
        for (const dir of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
            const h = document.createElement("div");
            h.className = `shResize shResize-${dir}`;
            h.dataset.dir = dir;
            h.title = "Drag to resize, double-click to reset";
            dialog.appendChild(h);
        }
        dialog.addEventListener("dblclick", (e) => { if (e.target.closest(".shResize")) resetDialog(dialog); });
        dialog.addEventListener("pointerdown", (e) => {
            const h = e.target.closest(".shResize");
            if (!h || e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const dir = h.dataset.dir;
            const b = dialog.getBoundingClientRect();
            const start = placeDialog(dialog, { left: b.left, top: b.top, width: b.width, height: b.height });
            const x0 = e.clientX, y0 = e.clientY;
            let last = start;
            const move = (ev) => {
                const dx = ev.clientX - x0, dy = ev.clientY - y0;
                let { left, top, width, height } = start;
                if (dir.includes("e")) width = Math.min(start.width + dx, window.innerWidth - start.left);
                if (dir.includes("s")) height = Math.min(start.height + dy, window.innerHeight - start.top);
                if (dir.includes("w")) { const w = Math.max(MIN_W, Math.min(start.width - dx, start.left + start.width)); left = start.left + start.width - w; width = w; }
                if (dir.includes("n")) { const hh = Math.max(MIN_H, Math.min(start.height - dy, start.top + start.height)); top = start.top + start.height - hh; height = hh; }
                last = placeDialog(dialog, { left, top, width, height });
            };
            const up = () => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", up);
                document.body.classList.remove("shResizing");
                GM_setValue("hub-size", last);
            };
            document.body.classList.add("shResizing");
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
        });
        window.addEventListener("resize", () => { if (dialog.classList.contains("shSized")) placeDialog(dialog, dialog.getBoundingClientRect()); });
        // keep the remembered position when the window is moved by AMQ Styling's drag
        new MutationObserver(() => {
            if (!dialog.classList.contains("shSized") || document.body.classList.contains("shResizing")) return;
            const r = dialog.getBoundingClientRect();
            if (r.width) GM_setValue("hub-size", { left: r.left, top: r.top, width: r.width, height: r.height });
        }).observe(dialog, { attributes: true, attributeFilter: ["style"] });
    }

    async function openHub() {
        readInstalled();
        W.jQuery("#shModal").modal("show");
        applySavedSize();
        render();
        if (!S.data) {
            await loadData();
            render();
        } else {
            loadData().then(render);
        }
    }

    function renderTabs() {
        const tabs = [["scripts", "Scripts"], ["repos", "Repositories"], ["request", "Request a script"]];
        if (S.admin) tabs.push(["admin", "Admin"]);
        $id("shTabs").innerHTML = tabs.map(([k, label]) =>
            `<div class="tab clickAble${S.tab === k ? " selected" : ""}" data-act="tab" data-tab="${k}"><h5>${label}</h5></div>`
        ).join("") + `<div class="tab clickAble right shAdminToggle" data-act="toggle-admin" title="${S.admin ? "Hide maintainer tools" : "Maintainer tools"}"><h5><i class="fa fa-wrench" aria-hidden="true"></i></h5></div>`;
    }

    function render() {
        if (!$id("shBody")) return;
        renderTabs();
        const body = $id("shBody");
        if (!data()) {
            body.innerHTML = S.loading ? `<p class="shEmpty">Loading the catalog...</p>` : `<p class="shEmpty">${esc(S.error || "No catalog")}</p>
                <div class="shCenter"><button class="btn btn-primary" data-act="reload">Retry</button></div>`;
            return;
        }
        const keepScroll = body.scrollTop;
        if (S.tab === "scripts") body.innerHTML = renderScripts();
        else if (S.tab === "repos") body.innerHTML = renderRepos();
        else if (S.tab === "request") body.innerHTML = renderRequest();
        else if (S.tab === "admin") body.innerHTML = renderAdmin();
        body.scrollTop = keepScroll;
    }

    // ---------- Scripts tab ----------
    const EMPTY_FILTER = { q: "", cat: "", author: "", status: "", repo: "", type: "", hideOld: false, installed: false, essential: false, fresh: false };
    // "New" = added to the catalog in the last NEW_DAYS days (entries without an added date are older than the field)
    const NEW_DAYS = 30;
    const isNew = (s) => !!s.added && (Date.now() - Date.parse(s.added)) / 86400000 <= NEW_DAYS;
    const TYPES = { script: "Userscript", style: "Userstyle" };
    const typeOf = (s) => (s.type === "style" ? "style" : "script");

    function filteredScripts() {
        const f = S.filter;
        const q = f.q.trim().toLowerCase();
        let list = data().scripts.filter((s) => {
            if (f.cat && s.category !== f.cat) return false;
            if (f.status && s.status !== f.status) return false;
            if (f.repo && s.repo !== f.repo) return false;
            if (f.type && typeOf(s) !== f.type) return false;
            if (f.author && !authorsOf(s).includes(f.author)) return false;
            if (f.hideOld && (s.status === "deprecated" || s.status === "broken")) return false;
            if (f.installed && !isInstalled(s)) return false;
            if (f.essential && !s.essential) return false;
            if (f.fresh && !isNew(s)) return false;
            if (q) {
                const hay = [s.name, s.author, s.description, s.note, s.repo, catName(s.category), TYPES[typeOf(s)], ...(s.tags || [])].join(" ").toLowerCase();
                if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
            }
            return true;
        });
        const name = (a, b) => a.name.localeCompare(b.name);
        const by = {
            essential: (a, b) => (b.essential ? 1 : 0) - (a.essential ? 1 : 0) || STATUS[a.status].order - STATUS[b.status].order || name(a, b),
            name,
            updated: (a, b) => String(b.updated || "").localeCompare(String(a.updated || "")) || name(a, b),
            author: (a, b) => (authorsOf(a)[0] || "").localeCompare(authorsOf(b)[0] || "") || name(a, b),
            status: (a, b) => STATUS[a.status].order - STATUS[b.status].order || name(a, b),
            category: (a, b) => catName(a.category).localeCompare(catName(b.category)) || name(a, b),
            added: (a, b) => String(b.added || "").localeCompare(String(a.added || "")) || name(a, b),
        };
        return list.sort(by[f.sort] || by.essential);
    }

    function option(value, label, current) {
        return `<option value="${esc(value)}"${value === current ? " selected" : ""}>${esc(label)}</option>`;
    }

    function renderScripts() {
        const d = data();
        const f = S.filter;
        const authors = [...new Set(d.scripts.flatMap(authorsOf))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
        const list = filteredScripts();
        const count = (pred) => d.scripts.filter(pred).length;
        const sorts = [["essential", "Sort: essentials first"], ["name", "Sort: name"], ["added", "Sort: recently added"], ["updated", "Sort: last update"], ["author", "Sort: author"], ["category", "Sort: category"], ["status", "Sort: state"]];
        return `
            <div class="shFilters">
                <input type="text" class="form-control shSearch" id="shQ" placeholder="Search name, author, description, tag..." value="${esc(f.q)}" data-f="q">
                <select class="form-control" data-f="cat">${option("", "All categories", f.cat)}${d.categories.map((c) => option(c.id, `${c.name} (${count((s) => s.category === c.id)})`, f.cat)).join("")}</select>
                <select class="form-control" data-f="author">${option("", "All authors", f.author)}${authors.map((a) => option(a, a, f.author)).join("")}</select>
                <select class="form-control" data-f="status">${option("", "All states", f.status)}${Object.entries(STATUS).map(([k, v]) => option(k, `${v.label} (${count((s) => s.status === k)})`, f.status)).join("")}</select>
                <select class="form-control" data-f="type">${option("", "All types", f.type)}${Object.entries(TYPES).map(([k, v]) => option(k, `${v}s (${count((s) => typeOf(s) === k)})`, f.type)).join("")}</select>
                <select class="form-control" data-f="repo">${option("", "All repositories", f.repo)}${d.repos.map((r) => option(r.id, r.id, f.repo)).join("")}</select>
                <select class="form-control" data-f="sort">${sorts.map(([k, l]) => option(k, l, f.sort)).join("")}</select>
            </div>
            <div class="shToolbar">
                <label class="shCheck"><input type="checkbox" data-f="essential"${f.essential ? " checked" : ""}> <i class="fa fa-star shStar" aria-hidden="true"></i> Essentials only</label>
                <label class="shCheck" title="Added to the catalog in the last ${NEW_DAYS} days"><input type="checkbox" data-f="fresh"${f.fresh ? " checked" : ""}> <span class="shBadge shNew">New</span> only (${count(isNew)})</label>
                <label class="shCheck"><input type="checkbox" data-f="hideOld"${f.hideOld ? " checked" : ""}> Hide deprecated &amp; broken</label>
                <label class="shCheck" title="Detected in AMQ's Installed Userscripts window, or marked by you (Mark as installed)"><input type="checkbox" data-f="installed"${f.installed ? " checked" : ""}> Installed only</label>
                <span class="shCount">${list.length} / ${d.scripts.length} entries</span>
                ${hasFilter() ? `<button class="btn btn-default btn-sm" data-act="clear">Clear filters</button>` : ""}
                <button class="btn btn-default btn-sm${S.legend ? " active" : ""}" data-act="legend" title="What the states and markers mean"><i class="fa fa-question-circle" aria-hidden="true"></i> Legend</button>
                <button class="btn btn-default btn-sm" data-act="reload" title="Reload the catalog"><i class="fa fa-refresh" aria-hidden="true"></i></button>
            </div>
            ${S.legend ? renderLegend() : ""}
            ${S.error ? `<p class="shWarn">${esc(S.error)}</p>` : ""}
            <div class="shList">${list.map(renderScript).join("") || `<p class="shEmpty">No script matches these filters.</p>`}</div>
            <p class="shFoot">Catalog updated ${esc(d.updated || "?")}. Missing a script? <a class="clickAble" data-act="tab" data-tab="request">Request it</a>.</p>`;
    }

    function hasFilter() {
        const f = S.filter;
        return Object.keys(EMPTY_FILTER).some((k) => f[k]);
    }

    function sourceLabel(url) {
        if (/^https:\/\/([a-z]+\.)?discord(app)?\.com\//i.test(url)) return "Discord post";
        if (/userstyles\.(world|org)/i.test(url)) return "Style page";
        return "Source";
    }

    // "Needs" are stored on the script; conflicts are stored on one side and shown on both
    function conflictsOf(s) {
        const own = (s.conflicts || []).map(scriptById).filter(Boolean);
        const back = data().scripts.filter((x) => (x.conflicts || []).includes(s.id));
        return [...new Map([...own, ...back].map((x) => [x.id, x])).values()];
    }
    function conflictNote(s, other) {
        return (s.conflicts || []).includes(other.id) ? s.conflictNote : other.conflictNote;
    }
    function linkTo(x) {
        const inst = isInstalled(x);
        return `<a class="clickAble" data-act="goto" data-id="${esc(x.id)}">${esc(x.name)}</a> <span class="shMuted">(${esc(x.author)})</span>${inst ? ` <span class="shBadge shInstalled">Installed</span>` : ""}`;
    }
    function renderLinks(s) {
        let html = "";
        const needs = (s.needs || []).map(scriptById).filter(Boolean);
        if (needs.length) html += `<p class="shNeeds"><i class="fa fa-link" aria-hidden="true"></i> Needs: ${needs.map(linkTo).join(", ")}</p>`;
        for (const c of conflictsOf(s)) {
            const both = isInstalled(s) && isInstalled(c);
            const why = conflictNote(s, c);
            html += `<p class="shConflict${both ? " shBoth" : ""}"><i class="fa fa-exclamation-triangle" aria-hidden="true"></i> Conflicts with ${linkTo(c)}${why ? `: ${esc(why)}` : ""}${both ? " <b>You have both installed.</b>" : ""}</p>`;
        }
        return html;
    }

    function shareInChat(s) {
        const link = safeUrl(s.install) || safeUrl(s.source);
        const text = `${s.name} (${s.author}): ${link}`;
        const input = document.getElementById("gcInput");
        if (input && input.offsetParent !== null) {
            input.value = text;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            W.jQuery("#shModal").modal("hide");
            setTimeout(() => input.focus(), 300);
            return "In the chat box: press Enter to send.";
        }
        GM_setClipboard(text, "text");
        return "Not in a room: copied, paste it where you want.";
    }

    function renderLegend() {
        const row = (mark, text) => `<div class="shLegRow"><span class="shLegMark">${mark}</span><span>${text}</span></div>`;
        const states = Object.entries(STATUS).map(([k, v]) => row(`<span class="shBadge st-${k}">${esc(v.label)}</span>`, esc(v.tip))).join("");
        const marks = [
            row(`<i class="fa fa-star shStar" aria-hidden="true"></i>`, "Essential: recommended to every player"),
            row(`<span class="shBadge shNew">New</span>`, `Added to the catalog in the last ${NEW_DAYS} days`),
            row(`<span class="shBadge shStyle">Userstyle</span>`, "CSS theme: install it with the Stylus extension, not Tampermonkey"),
            row(`<span class="shBadge shInstalled">Installed</span>`, "Found in AMQ's Installed Userscripts window, or marked by you with Mark as installed (most scripts can't be detected)"),
            row(`<span class="shBadge shUpdate">Update available</span>`, "Your installed version is older than the one in the catalog"),
            row(`<span class="shNeeds"><i class="fa fa-link" aria-hidden="true"></i> Needs</span>`, "Does not work without the linked script"),
            row(`<span class="shConflict"><i class="fa fa-exclamation-triangle" aria-hidden="true"></i> Conflicts</span>`, "Do not use it together with the linked script"),
            row(`<span class="shConflict shBoth"><i class="fa fa-exclamation-triangle" aria-hidden="true"></i> You have both</span>`, "Both conflicting scripts are installed: keep only one"),
            row(`<span class="shMuted">Discord post</span>`, "Shared on Discord only: open the post to download the file"),
        ].join("");
        return `<div class="shLegend"><div><h5>States</h5>${states}</div><div><h5>Markers</h5>${marks}</div></div>`;
    }

    function renderScript(s) {
        const open = S.open.has(s.id);
        const style = typeOf(s) === "style";
        const inst = installedVersion(s);
        const mine = inst === null && S.mine.has(s.id);
        let instBadge = mine ? `<span class="shBadge shInstalled" title="Marked as installed by you">Installed</span>` : "";
        if (inst !== null) {
            // noVersion: the script registers a fixed old number, so its version can't be compared
            const outdated = !s.noVersion && /^\d/.test(inst) && s.version && compareVersions(inst, s.version) < 0;
            instBadge = outdated
                ? `<span class="shBadge shUpdate" title="Installed v${esc(inst)}, latest v${esc(s.version)}">Update available</span>`
                : `<span class="shBadge shInstalled" title="Detected in Installed Userscripts">Installed</span>`;
        }
        const repl = s.replacedBy && scriptById(s.replacedBy);
        const install = safeUrl(s.install);
        const source = safeUrl(s.source);
        const discordOnly = !install && /discord/i.test(source);
        const repo = s.repo ? safeUrl(`https://github.com/${s.repo}`) : "";
        return `
            <div class="shRow${open ? " open" : ""} st-${esc(s.status)}" data-id="${esc(s.id)}">
                <div class="shRowHead clickAble" data-act="toggle" data-id="${esc(s.id)}">
                    <i class="fa fa-caret-${open ? "down" : "right"} shCaret" aria-hidden="true"></i>
                    ${s.essential ? `<i class="fa fa-star shStar" title="Essential" aria-hidden="true"></i>` : ""}
                    <span class="shName">${esc(s.name)}</span>
                    ${s.version ? `<span class="shVer">v${esc(s.version)}</span>` : ""}
                    ${isNew(s) ? `<span class="shBadge shNew" title="Added to the catalog on ${esc(s.added)}">New</span>` : ""}
                    ${style ? `<span class="shBadge shStyle" title="CSS theme: install it with the Stylus extension">Userstyle</span>` : ""}
                    <span class="shBadge st-${esc(s.status)}" title="${esc(STATUS[s.status]?.tip || "")}">${esc(STATUS[s.status]?.label || s.status)}</span>
                    ${instBadge}
                    <span class="shMeta">${esc(s.author)} · ${esc(catName(s.category))}${s.updated ? ` · ${esc(s.updated)}` : ""}</span>
                </div>
                ${open ? `
                <div class="shDetail">
                    <p>${esc(s.description) || "<i>No description.</i>"}</p>
                    ${s.note ? `<p class="shNote"><i class="fa fa-info-circle" aria-hidden="true"></i> ${esc(s.note)}</p>` : ""}
                    ${style ? `<p class="shNote"><i class="fa fa-paint-brush" aria-hidden="true"></i> Userstyle: needs the <a href="https://add0n.com/stylus.html" target="_blank" rel="noopener noreferrer">Stylus</a> extension (not Tampermonkey).</p>` : ""}
                    ${discordOnly ? `<p class="shNote"><i class="fa fa-comments" aria-hidden="true"></i> Only shared on Discord: download the file from the post (you need to be on that server), then drop it in Tampermonkey.</p>` : ""}
                    ${renderLinks(s)}
                    ${repl ? `<p class="shNote">Replaced by <a class="clickAble" data-act="goto" data-id="${esc(repl.id)}">${esc(repl.name)}</a> (${esc(repl.author)}).</p>` : ""}
                    ${s.tags?.length ? `<p class="shTags">${s.tags.map((t) => `<span class="shTag clickAble" data-act="tag" data-tag="${esc(t)}">${esc(t)}</span>`).join("")}</p>` : ""}
                    <div class="shActions">
                        ${install ? `<a class="btn btn-primary btn-sm" href="${esc(install)}" target="_blank" rel="noopener noreferrer"><i class="fa fa-download" aria-hidden="true"></i> ${style ? "Install with Stylus" : "Install"}</a>` : (discordOnly ? "" : `<span class="shMuted">No public install link</span>`)}
                        ${source ? `<a class="btn ${discordOnly ? "btn-primary" : "btn-default"} btn-sm" href="${esc(source)}" target="_blank" rel="noopener noreferrer">${sourceLabel(source)}</a>` : ""}
                        ${repo ? `<a class="btn btn-default btn-sm" href="${esc(repo)}" target="_blank" rel="noopener noreferrer">Repository</a>` : ""}
                        ${inst === null ? `<button class="btn btn-default btn-sm" data-act="mine" data-id="${esc(s.id)}" title="Most scripts can't be detected: mark the ones you have so Installed only and the conflict warnings know about them">${mine ? "Unmark installed" : "Mark as installed"}</button>` : ""}
                        ${install ? `<button class="btn btn-default btn-sm" data-act="copy" data-url="${esc(install)}">Copy link</button>` : ""}
                        ${install || source ? `<button class="btn btn-default btn-sm" data-act="share" data-id="${esc(s.id)}" title="Write this script and its link in the AMQ chat (you press Enter)"><i class="fa fa-share" aria-hidden="true"></i> Share in chat</button>` : ""}
                        ${S.admin ? `<button class="btn btn-default btn-sm shAdminBtn" data-act="edit" data-id="${esc(s.id)}"><i class="fa fa-pencil" aria-hidden="true"></i> Edit</button>` : ""}
                    </div>
                </div>` : ""}
            </div>`;
    }

    // ---------- Repositories tab ----------
    function renderRepos() {
        const d = data();
        const repos = [...d.repos].sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")));
        return `
            <p class="shIntro">Repositories that host AMQ userscripts. Open one on GitHub, or list its scripts in the hub.</p>
            <div class="shList">${repos.map((r) => {
                const n = d.scripts.filter((s) => s.repo === r.id).length;
                const url = safeUrl(r.url || `https://github.com/${r.id}`);
                return `
                <div class="shRow shRepo">
                    <div class="shRowHead">
                        <span class="shName">${esc(r.id)}</span>
                        <span class="shMeta">${n} script${n === 1 ? "" : "s"}${r.updated ? ` · last push ${esc(r.updated)}` : ""}</span>
                    </div>
                    <div class="shDetail">
                        ${S.admin
                            ? `<textarea class="form-control shRepoDesc" rows="2" data-repo="${esc(r.id)}">${esc(r.description)}</textarea>`
                            : `<p>${esc(r.description) || "<i>No description.</i>"}</p>`}
                        <div class="shActions">
                            <button class="btn btn-primary btn-sm" data-act="repo-scripts" data-repo="${esc(r.id)}">Show scripts</button>
                            ${url ? `<a class="btn btn-default btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open on GitHub</a>` : ""}
                        </div>
                    </div>
                </div>`;
            }).join("")}</div>`;
    }

    // ---------- Request tab ----------
    const REQ = { type: "script", url: "", name: "", author: "", category: "", description: "", why: "", msg: "" };

    function renderRequest() {
        const d = data();
        const dup = findDuplicate(REQ.url, REQ.name);
        return `
            <p class="shIntro">Know a script that should be in the hub? Paste its link, check the details, then send the request.
            It opens a pre-filled issue on <a href="https://github.com/${HUB_REPO}/issues" target="_blank" rel="noopener noreferrer">${HUB_REPO}</a> (you need a GitHub account).</p>
            <div class="shForm">
                <label>Type</label>
                <select class="form-control" data-req="type">${Object.entries(TYPES).map(([k, v]) => option(k, k === "style" ? "Userstyle (CSS theme for Stylus)" : "Userscript (Tampermonkey / Violentmonkey)", REQ.type)).join("")}</select>
                <label>Install or source link (GitHub, Greasy Fork, userstyles.world, Discord post...)</label>
                <div class="shInline">
                    <input type="text" class="form-control" data-req="url" placeholder="https://github.com/user/repo/blob/main/script.user.js" value="${esc(REQ.url)}">
                    <button class="btn btn-default" data-act="req-fill">Fill from link</button>
                </div>
                <label>Script name</label>
                <input type="text" class="form-control" data-req="name" value="${esc(REQ.name)}">
                <label>Author</label>
                <input type="text" class="form-control" data-req="author" value="${esc(REQ.author)}">
                <label>Category</label>
                <select class="form-control" data-req="category">${option("", "Choose...", REQ.category)}${d.categories.map((c) => option(c.id, c.name, REQ.category)).join("")}</select>
                <label>What does it do?</label>
                <textarea class="form-control" rows="3" data-req="description">${esc(REQ.description)}</textarea>
                <label>Why is it useful? (optional)</label>
                <textarea class="form-control" rows="2" data-req="why">${esc(REQ.why)}</textarea>
            </div>
            ${dup ? `<p class="shWarn">Already in the hub: <a class="clickAble" data-act="goto" data-id="${esc(dup.id)}">${esc(dup.name)}</a>. Send a request only to correct it.</p>` : ""}
            ${REQ.msg ? `<p class="shWarn">${esc(REQ.msg)}</p>` : ""}
            <div class="shActions">
                <button class="btn btn-primary" data-act="req-send">Send request on GitHub</button>
                <button class="btn btn-default" data-act="req-copy">Copy as text</button>
            </div>`;
    }

    function findDuplicate(url, name) {
        const u = rawUrl(url || "").toLowerCase();
        const n = (name || "").trim().toLowerCase();
        return data().scripts.find((s) => (u && s.install && rawUrl(s.install).toLowerCase() === u) || (n && s.name.toLowerCase() === n));
    }

    async function fillFromUrl(url, target) {
        const link = safeUrl(url.trim());
        if (!link) throw new Error("Paste an https:// link first.");
        const r = await gmRequest({ url: rawUrl(link) });
        if (r.status !== 200) throw new Error(`The link answered HTTP ${r.status}.`);
        const h = parseHeader(r.text);
        if (!h) throw new Error("This file has no userscript header (==UserScript==).");
        target.name = h.name || target.name;
        target.author = h.author || target.author;
        target.description = h.description || target.description;
        if ("version" in target) target.version = h.version || target.version;
        if ("type" in target) target.type = h.type;
        return h;
    }

    function requestText() {
        return [
            `Type: ${TYPES[REQ.type]}`, `Script name: ${REQ.name}`, `Link: ${REQ.url}`, `Author: ${REQ.author}`,
            `Category: ${catName(REQ.category)}`, `What it does: ${REQ.description}`, REQ.why ? `Why: ${REQ.why}` : "",
        ].filter(Boolean).join("\n");
    }

    function sendRequest() {
        if (!safeUrl(REQ.url.trim()) || !REQ.name.trim()) {
            REQ.msg = "A link (https://) and a name are needed.";
            return render();
        }
        const p = new URLSearchParams({
            template: "script-request.yml",
            type: TYPES[REQ.type],
            title: `[Request] ${REQ.name.trim()}`,
            name: REQ.name.trim(),
            url: REQ.url.trim(),
            author: REQ.author.trim(),
            category: catName(REQ.category),
            description: REQ.description.trim(),
            why: REQ.why.trim(),
        });
        window.open(`https://github.com/${HUB_REPO}/issues/new?${p}`, "_blank", "noopener");
        REQ.msg = "GitHub opened in a new tab: check the issue and click \"Create\". Thanks!";
        render();
    }

    // ---------- Admin ----------
    function token() { return GM_getValue("hub-token", ""); }

    async function api(method, path, body) {
        const r = await gmRequest({
            method,
            url: `https://api.github.com${path}`,
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token()}`,
                "X-GitHub-Api-Version": "2022-11-28",
                ...(body ? { "Content-Type": "application/json" } : {}),
            },
            data: body ? JSON.stringify(body) : undefined,
        });
        let json = null;
        try { json = JSON.parse(r.text); } catch { /* empty */ }
        if (r.status >= 300) throw new Error(`GitHub ${r.status}: ${json?.message || r.text.slice(0, 120)}`);
        return json;
    }

    function ensureDraft() {
        if (!S.draft) S.draft = { data: JSON.parse(JSON.stringify(S.data)), changes: [], acceptedIssues: [], ops: {} };
        S.draft.ops ??= {};
        return S.draft;
    }
    function saveDraft(change) {
        if (change) S.draft.changes.push(change);
        GM_setValue("hub-draft", S.draft);
    }

    let adminMsg = "";
    function renderAdmin() {
        const d = S.draft;
        const e = S.editing;
        return `
            <div class="shAdminBox">
                <h4>Maintainer access</h4>
                <p class="shIntro">A GitHub fine-grained token with <b>Contents: read and write</b> and <b>Issues: read and write</b> on ${HUB_REPO} only. It is stored in Tampermonkey on this PC.</p>
                <div class="shInline">
                    <input type="password" class="form-control" id="shToken" placeholder="${token() ? "Token saved (paste a new one to replace it)" : "github_pat_..."}">
                    <button class="btn btn-default" data-act="token-save">Save</button>
                    <button class="btn btn-default" data-act="token-test"${token() ? "" : " disabled"}>Test</button>
                </div>
            </div>
            ${adminMsg ? `<p class="shWarn">${esc(adminMsg)}</p>` : ""}
            <div class="shAdminBox">
                <h4>Draft ${d ? `<span class="shBadge shUpdate">${d.changes.length} unpublished change${d.changes.length === 1 ? "" : "s"}</span>` : ""}</h4>
                ${d && d.changes.length ? `<ul class="shChanges">${d.changes.slice(-12).map((c) => `<li>${esc(c)}</li>`).join("")}${d.changes.length > 12 ? `<li>... ${d.changes.length - 12} more</li>` : ""}</ul>` : `<p class="shMuted">No change yet. Edit scripts from the Scripts tab, add one below, or accept requests.</p>`}
                <div class="shActions">
                    <button class="btn btn-primary" data-act="add">Add a script</button>
                    <button class="btn btn-default" data-act="check">Check versions</button>
                    <button class="btn btn-primary" data-act="publish"${d && d.changes.length && token() ? "" : " disabled"}>Publish to GitHub</button>
                    <button class="btn btn-default" data-act="discard"${d ? "" : " disabled"}>Discard draft</button>
                </div>
            </div>
            ${e ? renderEditor(e) : ""}
            ${S.checkReport ? renderCheckReport() : ""}
            <div class="shAdminBox">
                <h4>Requests</h4>
                <div class="shActions"><button class="btn btn-default" data-act="load-requests"${token() ? "" : " disabled"}>Load open requests</button></div>
                ${S.requests ? (S.requests.length ? S.requests.map(renderRequestItem).join("") : `<p class="shMuted">No open request.</p>`) : ""}
            </div>`;
    }

    function renderEditor(e) {
        const d = data();
        const field = (k, label, ph = "") => `<label>${label}</label><input type="text" class="form-control" data-edit="${k}" value="${esc(e[k] ?? "")}" placeholder="${esc(ph)}">`;
        return `
            <div class="shAdminBox shEditor">
                <h4>${e._new ? "New script" : `Edit: ${esc(e.name)}`}</h4>
                <div class="shForm">
                    <label>Install link</label>
                    <div class="shInline">
                        <input type="text" class="form-control" data-edit="install" value="${esc(e.install ?? "")}" placeholder="https://github.com/user/repo/raw/main/script.user.js">
                        <button class="btn btn-default" data-act="edit-fill">Fill from link</button>
                    </div>
                    ${field("name", "Name")}
                    ${field("author", "Author", "Several: Name1, Name2")}
                    ${field("repo", "Repository", "owner/repo (empty if none)")}
                    ${field("source", "Source page (GitHub file, style page or Discord post)")}
                    <div class="shGrid">
                        <div><label>Type</label><select class="form-control" data-edit="type">${Object.entries(TYPES).map(([k, v]) => option(k, v, e.type || "script")).join("")}</select></div>
                        <div><label>Category</label><select class="form-control" data-edit="category">${d.categories.map((c) => option(c.id, c.name, e.category)).join("")}</select></div>
                        <div><label>State</label><select class="form-control" data-edit="status">${Object.entries(STATUS).map(([k, v]) => option(k, v.label, e.status)).join("")}</select></div>
                        <div>${field("version", "Version")}</div>
                        <div>${field("updated", "Last update", "YYYY-MM-DD")}</div>
                    </div>
                    <label>Description</label>
                    <textarea class="form-control" rows="3" data-edit="description">${esc(e.description ?? "")}</textarea>
                    ${field("note", "Note (warnings, alternatives)")}
                    ${field("tags", "Tags", "comma separated")}
                    <label class="shCheck shEssential"><input type="checkbox" data-edit="essential"${e.essential ? " checked" : ""}> <i class="fa fa-star shStar" aria-hidden="true"></i> Essential (recommended to every player)</label>
                    <label>Needs (scripts it requires)</label>
                    ${chips("needs", e)}
                    <label>Conflicts with (duplicate feature, same hotkeys...)</label>
                    ${chips("conflicts", e)}
                    ${field("conflictNote", "Conflict details", "e.g. both use Alt+O")}
                    <label>Replaced by</label>
                    <select class="form-control" data-edit="replacedBy">${option("", "—", e.replacedBy || "")}${d.scripts.filter((s) => s.id !== e.id).map((s) => option(s.id, `${s.name} (${s.author})`, e.replacedBy || "")).join("")}</select>
                </div>
                <div class="shActions">
                    <button class="btn btn-primary" data-act="edit-save">Save to draft</button>
                    <button class="btn btn-default" data-act="edit-cancel">Cancel</button>
                    ${e._new ? "" : `<button class="btn btn-danger" data-act="edit-delete">Remove from hub</button>`}
                </div>
            </div>`;
    }

    function chips(kind, e) {
        const ids = e[kind] || [];
        const others = data().scripts.filter((s) => s.id !== e.id && !ids.includes(s.id));
        return `<div class="shChips">${ids.map((id) => {
            const s = scriptById(id);
            return `<span class="shChip">${esc(s ? s.name : id)} <i class="fa fa-times clickAble" data-act="chip-del" data-kind="${kind}" data-id="${esc(id)}" aria-hidden="true"></i></span>`;
        }).join("")}<select class="form-control input-sm shChipAdd" data-chip="${kind}">${option("", "Add...", "")}${others.map((s) => option(s.id, `${s.name} (${s.author})`, "")).join("")}</select></div>`;
    }

    function renderRequestItem(it) {
        return `
            <div class="shRow">
                <div class="shRowHead">
                    <span class="shName">${esc(it.fields.name || it.title)}</span>
                    <span class="shMeta">#${it.number} by ${esc(it.user)}</span>
                </div>
                <div class="shDetail">
                    <p>${esc(it.fields.description || "")}</p>
                    ${it.fields.why ? `<p class="shMuted">Why: ${esc(it.fields.why)}</p>` : ""}
                    <p class="shMuted">${esc(it.fields.url || "")} · ${esc(it.fields.author || "")} · ${esc(it.fields.category || "")}</p>
                    ${it.dup ? `<p class="shWarn">Already in the hub: ${esc(it.dup.name)}</p>` : ""}
                    <div class="shActions">
                        <button class="btn btn-primary btn-sm" data-act="req-accept" data-n="${it.number}">Review &amp; add</button>
                        <a class="btn btn-default btn-sm" href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">Open issue</a>
                        <button class="btn btn-default btn-sm" data-act="req-reject" data-n="${it.number}">Close (not added)</button>
                    </div>
                </div>
            </div>`;
    }

    function renderCheckReport() {
        const r = S.checkReport;
        if (r.running) return `<div class="shAdminBox"><h4>Checking versions...</h4><p class="shMuted">${r.done} / ${r.total}</p></div>`;
        return `
            <div class="shAdminBox">
                <h4>Version check</h4>
                <p class="shMuted">${r.total} scripts checked: ${r.updated.length} updated, ${r.failed.length} unreachable.</p>
                ${r.updated.length ? `<ul class="shChanges">${r.updated.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : ""}
                ${r.failed.length ? `<p class="shWarn">Unreachable (check the link, maybe mark them Broken):</p><ul class="shChanges">${r.failed.map((f) => `<li><a class="clickAble" data-act="edit" data-id="${esc(f.id)}">${esc(f.name)}</a>: ${esc(f.error)}</li>`).join("")}</ul>` : ""}
                <div class="shActions"><button class="btn btn-default btn-sm" data-act="check-close">Hide</button></div>
            </div>`;
    }

    function parseIssueBody(body) {
        const out = {};
        const map = { type: "type", "script name": "name", "install or source link": "url", link: "url", author: "author", category: "category", "what does it do?": "description", "why is it useful?": "why" };
        const parts = String(body || "").split(/^###\s+/m).slice(1);
        for (const p of parts) {
            const nl = p.indexOf("\n");
            const label = p.slice(0, nl).trim().toLowerCase();
            let value = p.slice(nl + 1).trim();
            if (value === "_No response_") value = "";
            const key = map[label] || Object.entries(map).find(([k]) => label.startsWith(k))?.[1];
            if (key) out[key] = value;
        }
        return out;
    }

    async function loadRequests() {
        // the issue form only applies the label if it exists in the repository
        try {
            await api("GET", `/repos/${HUB_REPO}/labels/${REQUEST_LABEL}`);
        } catch {
            await api("POST", `/repos/${HUB_REPO}/labels`, { name: REQUEST_LABEL, color: "4497ea", description: "Script suggested from the AMQ Script Hub" });
        }
        const issues = await api("GET", `/repos/${HUB_REPO}/issues?state=open&labels=${REQUEST_LABEL}&per_page=50`);
        S.requests = issues.filter((i) => !i.pull_request).map((i) => {
            const fields = parseIssueBody(i.body);
            return { number: i.number, title: i.title, user: i.user?.login || "?", url: i.html_url, fields, dup: findDuplicate(fields.url, fields.name) };
        });
    }

    function newEntry(fields = {}) {
        const cat = data().categories.find((c) => c.name.toLowerCase() === String(fields.category || "").toLowerCase());
        const install = fields.url ? toInstall(fields.url) : "";
        const g = githubFile(install);
        return {
            _new: true, id: "", type: /style/i.test(fields.type || "") || /\.user\.(css|styl)$|userstyles\./i.test(install) ? "style" : "script",
            essential: false, name: fields.name || "", author: fields.author || "",
            repo: g ? g.repo : "", category: cat ? cat.id : data().categories[0].id, status: "active",
            version: "", updated: today(), description: fields.description || "", note: "", tags: "",
            replacedBy: "", needs: [], conflicts: [], conflictNote: "", install, source: g ? `https://github.com/${g.repo}/blob/${g.branch}/${g.path}` : "",
        };
    }
    function toInstall(url) {
        const g = githubFile(url);
        return g ? `https://github.com/${g.repo}/raw/${g.branch}/${g.path}` : url;
    }

    function saveEditor() {
        const e = S.editing;
        const d = ensureDraft().data;
        if (!e.name.trim()) throw new Error("A name is needed.");
        if (e.install && !safeUrl(e.install)) throw new Error("The install link must start with https://");
        const entry = {
            id: e.id || makeId(e),
            ...(e.type === "style" ? { type: "style" } : {}),
            ...(e.essential ? { essential: true } : {}),
            name: e.name.trim(),
            author: e.author.trim() || (e.repo ? e.repo.split("/")[0] : "Unknown"),
            repo: e.repo.trim() || null,
            category: e.category,
            status: e.status,
            version: e.version.trim() || null,
            updated: e.updated.trim() || null,
            description: e.description.trim(),
            ...(e.note.trim() ? { note: e.note.trim() } : {}),
            ...(e.replacedBy ? { replacedBy: e.replacedBy } : {}),
            ...(e.needs?.length ? { needs: [...e.needs] } : {}),
            ...(e.conflicts?.length ? { conflicts: [...e.conflicts] } : {}),
            ...(e.conflicts?.length && String(e.conflictNote || "").trim() ? { conflictNote: String(e.conflictNote).trim() } : {}),
            ...(String(e.tags).trim() ? { tags: String(e.tags).split(",").map((t) => t.trim()).filter(Boolean) } : {}),
            install: e.install.trim() || null,
            source: e.source.trim() || null,
        };
        const before = e._new ? null : d.scripts.find((s) => s.id === e.id);
        const added = before ? before.added : today();
        if (added) entry.added = added;
        // detection hints edited in scripts.json only: keep them
        if (before?.regName) entry.regName = before.regName;
        if (before?.noVersion) entry.noVersion = true;
        const i = d.scripts.findIndex((s) => s.id === entry.id);
        if (i >= 0 && !e._new) d.scripts[i] = entry;
        else {
            if (i >= 0) entry.id = `${entry.id}-${Date.now().toString(36)}`;
            d.scripts.push(entry);
        }
        if (entry.repo && !d.repos.some((r) => r.id === entry.repo)) {
            d.repos.push({ id: entry.repo, owner: entry.repo.split("/")[0], url: `https://github.com/${entry.repo}`, description: "", updated: entry.updated });
        }
        d.scripts.sort((a, b) => a.name.localeCompare(b.name));
        if (e._issue) S.draft.acceptedIssues.push(e._issue);
        if (e.id && e.id !== entry.id) S.draft.ops[`s:${e.id}`] = null;
        S.draft.ops[`s:${entry.id}`] = entry;
        if (entry.repo) { const r = d.repos.find((x) => x.id === entry.repo); S.draft.ops[`r:${r.id}`] = r; }
        saveDraft(`${e._new ? "Added" : "Edited"} ${entry.name}`);
        S.editing = null;
    }
    function makeId(e) {
        const owner = (e.repo || e.author || "script").split(/[/,&\s]/)[0];
        const file = (githubFile(e.install)?.path.split("/").pop() || e.name).replace(/\.user\.js$|\.js$/i, "");
        return `${owner}-${file}`.replace(/[^A-Za-z0-9._-]+/g, "-");
    }

    async function checkVersions() {
        const d = ensureDraft().data;
        const list = d.scripts.filter((s) => safeUrl(s.install) && (/\.user\.(js|css|styl)(\?|$)/i.test(s.install) || githubFile(s.install)));
        const rep = { running: true, total: list.length, done: 0, updated: [], failed: [] };
        S.checkReport = rep;
        render();
        let next = 0;
        const worker = async () => {
            while (next < list.length) {
                const s = list[next++];
                try {
                    const r = await gmRequest({ url: `${rawUrl(s.install)}?t=${Date.now()}` });
                    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
                    const h = parseHeader(r.text);
                    if (h && h.version && h.version !== s.version) {
                        const g = githubFile(s.install);
                        let date = today();
                        if (g) {
                            try {
                                const a = await gmRequest({ url: `https://github.com/${g.repo}/commits/${g.branch}/${g.path}.atom` });
                                const m = a.text.match(/<updated>([^<]+)<\/updated>/);
                                if (m) date = m[1].slice(0, 10);
                            } catch { /* keep today */ }
                        }
                        rep.updated.push(`${s.name}: ${s.version || "?"} → ${h.version}`);
                        s.version = h.version;
                        s.updated = date;
                        S.draft.ops[`s:${s.id}`] = s;
                    }
                } catch (err) {
                    rep.failed.push({ id: s.id, name: s.name, error: err.message });
                }
                rep.done++;
                if (rep.done % 10 === 0) render();
            }
        };
        await Promise.all(Array.from({ length: 6 }, worker));
        rep.running = false;
        if (rep.updated.length) saveDraft(`Version check: ${rep.updated.length} script(s) updated`);
        else saveDraft();
        render();
    }

    // Applies the draft's operations onto the latest catalog on GitHub, so changes made elsewhere
    // (another PC, a commit, a pull request) are kept. Drafts without operations replace the file.
    const CATALOG_ONLY = ["regName", "noVersion", "added"];
    function applyOps(remote, ops) {
        const out = JSON.parse(JSON.stringify(remote));
        for (const [key, value] of Object.entries(ops)) {
            const id = key.slice(2);
            const list = key[0] === "s" ? out.scripts : out.repos;
            const i = list.findIndex((x) => x.id === id);
            if (value === null) { if (i >= 0) list.splice(i, 1); }
            else if (i >= 0) {
                // fields the editor doesn't manage (detection hints, added date) come from the latest catalog
                const merged = { ...value };
                for (const k of CATALOG_ONLY) if (!(k in value) && list[i][k] !== undefined) merged[k] = list[i][k];
                list[i] = merged;
            } else list.push(value);
        }
        const ids = new Set(out.scripts.map((s) => s.id));
        out.scripts.forEach((s) => {
            if (s.replacedBy && !ids.has(s.replacedBy)) delete s.replacedBy;
            for (const k of ["needs", "conflicts"]) if (s[k]) { s[k] = s[k].filter((x) => ids.has(x)); if (!s[k].length) delete s[k]; }
        });
        out.scripts.sort((a, b) => a.name.localeCompare(b.name));
        return out;
    }

    async function publish() {
        const d = S.draft;
        let sha, remote = null;
        try {
            const file = await api("GET", `/repos/${HUB_REPO}/contents/${DATA_PATH}?ref=${HUB_BRANCH}&t=${Date.now()}`);
            sha = file.sha;
            const bin = atob(String(file.content || "").replace(/\s/g, ""));
            remote = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
        } catch { /* first publish, or unreadable: replace */ }
        const merged = remote && d.ops && Object.keys(d.ops).length ? applyOps(remote, d.ops) : d.data;
        merged.updated = today();
        const bytes = new TextEncoder().encode(JSON.stringify(merged, null, 2) + "\n");
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const summary = d.changes.length === 1 ? d.changes[0] : `${d.changes.length} changes`;
        await api("PUT", `/repos/${HUB_REPO}/contents/${DATA_PATH}`, {
            message: `Update catalog: ${summary}`.slice(0, 200),
            content: btoa(bin),
            branch: HUB_BRANCH,
            ...(sha ? { sha } : {}),
        });
        for (const n of d.acceptedIssues) {
            try {
                await api("POST", `/repos/${HUB_REPO}/issues/${n}/comments`, { body: "Added to the hub, thanks!" });
                await api("PATCH", `/repos/${HUB_REPO}/issues/${n}`, { state: "closed", state_reason: "completed" });
            } catch { /* issue may be gone */ }
        }
        S.data = merged;
        GM_setValue("hub-cache", { at: Date.now(), data: merged });
        S.draft = null;
        GM_setValue("hub-draft", null);
        S.requests = null;
        return summary;
    }

    // ---------- Events ----------
    async function onClick(ev) {
        const el = ev.target.closest("[data-act]");
        if (!el) return;
        const act = el.dataset.act;
        try {
            switch (act) {
                case "tab": S.tab = el.dataset.tab; adminMsg = ""; break;
                case "toggle": S.open.has(el.dataset.id) ? S.open.delete(el.dataset.id) : S.open.add(el.dataset.id); break;
                case "goto": {
                    const s = scriptById(el.dataset.id);
                    if (s) { Object.assign(S.filter, EMPTY_FILTER, { q: s.name }); S.open.add(s.id); S.tab = "scripts"; }
                    break;
                }
                case "tag": S.filter.q = el.dataset.tag; break;
                case "clear": Object.assign(S.filter, EMPTY_FILTER); break;
                case "legend": S.legend = !S.legend; break;
                case "reload": await loadData(true); break;
                case "repo-scripts": Object.assign(S.filter, EMPTY_FILTER, { repo: el.dataset.repo }); S.tab = "scripts"; break;
                case "mine": toggleMine(el.dataset.id); break;
                case "copy": GM_setClipboard(el.dataset.url, "text"); el.textContent = "Copied"; return;
                case "share": {
                    const s = scriptById(el.dataset.id);
                    if (s) { const msg = shareInChat(s); el.title = msg; el.innerHTML = `<i class="fa fa-check" aria-hidden="true"></i> ${esc(msg.startsWith("In") ? "Ready in chat" : "Copied")}`; }
                    return;
                }
                case "chip-del": {
                    const list = S.editing?.[el.dataset.kind];
                    if (list) S.editing[el.dataset.kind] = list.filter((x) => x !== el.dataset.id);
                    break;
                }
                case "toggle-admin":
                    S.admin = !S.admin;
                    GM_setValue("hub-admin", S.admin);
                    S.tab = S.admin ? "admin" : (S.tab === "admin" ? "scripts" : S.tab);
                    break;
                case "req-fill":
                    REQ.msg = "";
                    try { await fillFromUrl(REQ.url, REQ); } catch (e) { REQ.msg = e.message; }
                    break;
                case "req-send": sendRequest(); return;
                case "req-copy": GM_setClipboard(requestText(), "text"); REQ.msg = "Copied. Send it to the hub maintainer (Nemesise)."; break;
                case "token-save": {
                    const v = $id("shToken").value.trim();
                    if (v) { GM_setValue("hub-token", v); adminMsg = "Token saved."; }
                    break;
                }
                case "token-test": {
                    const repo = await api("GET", `/repos/${HUB_REPO}`);
                    adminMsg = repo.permissions?.push ? "Token OK: you can publish." : "This token cannot write to the hub repository.";
                    break;
                }
                case "add": ensureDraft(); S.editing = newEntry(); break;
                case "edit": {
                    ensureDraft();
                    const s = scriptById(el.dataset.id);
                    if (!s) break;
                    S.editing = { ...s, repo: s.repo || "", version: s.version || "", updated: s.updated || "", note: s.note || "", tags: (s.tags || []).join(", "), replacedBy: s.replacedBy || "", needs: [...(s.needs || [])], conflicts: [...(s.conflicts || [])], conflictNote: s.conflictNote || "", install: s.install || "", source: s.source || "" };
                    S.tab = "admin";
                    break;
                }
                case "edit-fill": {
                    const e = S.editing;
                    try {
                        await fillFromUrl(e.install, e);
                        e.install = toInstall(e.install);
                        const g = githubFile(e.install);
                        if (g) { e.repo = e.repo || g.repo; e.source = e.source || `https://github.com/${g.repo}/blob/${g.branch}/${g.path}`; }
                        if (e._new) e.id = "";
                        adminMsg = "";
                    } catch (err) { adminMsg = err.message; }
                    break;
                }
                case "edit-save": saveEditor(); adminMsg = "Saved to the draft. Publish when you are done."; break;
                case "edit-cancel": S.editing = null; break;
                case "edit-delete": {
                    const d = ensureDraft().data;
                    const e = S.editing;
                    d.scripts = d.scripts.filter((s) => s.id !== e.id);
                    S.draft.ops[`s:${e.id}`] = null;
                    d.scripts.forEach((s) => {
                        if (s.replacedBy === e.id) delete s.replacedBy;
                        if (s.needs) s.needs = s.needs.filter((x) => x !== e.id);
                        if (s.conflicts) s.conflicts = s.conflicts.filter((x) => x !== e.id);
                    });
                    saveDraft(`Removed ${e.name}`);
                    S.editing = null;
                    break;
                }
                case "check": await checkVersions(); return;
                case "check-close": S.checkReport = null; break;
                case "publish": {
                    el.disabled = true;
                    const summary = await publish();
                    adminMsg = `Published: ${summary}. Players get it within about an hour (GitHub cache + hub cache).`;
                    break;
                }
                case "discard": S.draft = null; GM_setValue("hub-draft", null); S.editing = null; adminMsg = "Draft discarded."; break;
                case "load-requests": await loadRequests(); break;
                case "req-accept": {
                    const it = S.requests.find((r) => r.number === +el.dataset.n);
                    ensureDraft();
                    S.editing = { ...newEntry(it.fields), _issue: it.number };
                    try { await fillFromUrl(S.editing.install, S.editing); } catch { /* keep the request's values */ }
                    if (it.fields.description) S.editing.description = it.fields.description;
                    break;
                }
                case "req-reject": {
                    const n = +el.dataset.n;
                    await api("PATCH", `/repos/${HUB_REPO}/issues/${n}`, { state: "closed", state_reason: "not_planned" });
                    S.requests = S.requests.filter((r) => r.number !== n);
                    break;
                }
                default: return;
            }
        } catch (err) {
            adminMsg = err.message;
            if (S.tab === "request") REQ.msg = err.message;
        }
        render();
    }

    let searchTimer = null;
    function onInput(ev) {
        const t = ev.target;
        if (t.dataset.f) {
            S.filter[t.dataset.f] = t.type === "checkbox" ? t.checked : t.value;
            if (t.dataset.f === "q") {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => {
                    const pos = t.selectionStart;
                    render();
                    const q = $id("shQ");
                    if (q) { q.focus(); q.setSelectionRange(pos, pos); }
                }, 150);
                return;
            }
            if (ev.type === "change") render();
        } else if (t.dataset.req) {
            REQ[t.dataset.req] = t.value;
        } else if (t.dataset.chip && S.editing && ev.type === "change" && t.value) {
            S.editing[t.dataset.chip] = [...(S.editing[t.dataset.chip] || []), t.value];
            render();
        } else if (t.dataset.edit && S.editing) {
            S.editing[t.dataset.edit] = t.type === "checkbox" ? t.checked : t.value;
        } else if (t.dataset.repo && t.classList.contains("shRepoDesc") && ev.type === "change") {
            const r = ensureDraft().data.repos.find((x) => x.id === t.dataset.repo);
            if (r && r.description !== t.value) { r.description = t.value; S.draft.ops[`r:${r.id}`] = r; saveDraft(`Edited ${r.id} description`); }
        }
    }

    // ---------- Style (AMQ native look, plays well with AMQ Styling) ----------
    function addStyle() {
        const css = document.createElement("style");
        css.id = "shStyle";
        css.textContent = `
            #shModal .modal-dialog { width: 900px; max-width: calc(100vw - 20px); position: relative; }
            #shModal .modal-dialog.shSized .modal-content { height: 100%; display: flex; flex-direction: column; }
            #shModal .modal-dialog.shSized .modal-body { flex: 1 1 auto; min-height: 0; max-height: none; }
            #shModal .modal-dialog.shSized .modal-header, #shModal .modal-dialog.shSized #shTabs { flex: 0 0 auto; }
            .shResize { position: absolute; z-index: 20; }
            .shResize-n, .shResize-s { left: 10px; right: 10px; height: 8px; cursor: ns-resize; }
            .shResize-e, .shResize-w { top: 10px; bottom: 10px; width: 8px; cursor: ew-resize; }
            .shResize-n { top: -4px; } .shResize-s { bottom: -4px; }
            .shResize-e { right: -4px; } .shResize-w { left: -4px; }
            .shResize-ne, .shResize-nw, .shResize-se, .shResize-sw { width: 14px; height: 14px; }
            .shResize-ne { top: -5px; right: -5px; cursor: nesw-resize; } .shResize-sw { bottom: -5px; left: -5px; cursor: nesw-resize; }
            .shResize-nw { top: -5px; left: -5px; cursor: nwse-resize; } .shResize-se { bottom: -5px; right: -5px; cursor: nwse-resize; }
            body.shResizing, body.shResizing * { user-select: none !important; }
            #shModal .modal-body { max-height: calc(100vh - 190px); overflow-y: auto; padding-bottom: 18px; }
            #shModal .tabContainer .tab.right { float: right; }
            #shModal a:not(.btn) { color: #4497ea; }
            #shModal .btn-default { background-color: rgba(255, 255, 255, 0.12); color: #d9d9d9; border-color: rgba(255, 255, 255, 0.25); }
            #shModal .btn-default:hover, #shModal .btn-default:focus { background-color: rgba(255, 255, 255, 0.22); color: #fff; }
            #shModal .btn[disabled] { opacity: 0.45; }
            #shModal .shList, #shModal .shDetail p, #shModal .shIntro, #shModal .shAdminBox { text-align: left; }
            #shModal .form-control { background-color: rgba(0, 0, 0, 0.25); color: #d9d9d9; border: 1px solid rgba(255, 255, 255, 0.2); }
            #shModal select.form-control option { background-color: #424242; color: #d9d9d9; }
            #shModal .form-control::placeholder { color: #9a9a9a; }
            .shFilters { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
            .shFilters .shSearch { grid-column: 1 / -1; }
            .shToolbar { display: flex; align-items: center; gap: 12px; margin: 8px 0; flex-wrap: wrap; }
            .shCheck { font-weight: normal; margin: 0; cursor: pointer; display: flex; align-items: center; gap: 5px; }
            .shCheck input { margin: 0; }
            .shCount { margin-left: auto; opacity: 0.7; }
            .shList { display: flex; flex-direction: column; gap: 4px; }
            .shRow { background-color: rgba(0, 0, 0, 0.2); border-left: 3px solid transparent; }
            .shRow.st-working { border-left-color: #5cb85c; }
            .shRow.st-active { border-left-color: #6f8fa8; }
            .shRow.st-outdated { border-left-color: #f0ad4e; }
            .shRow.st-deprecated { border-left-color: #888; }
            .shRow.st-broken { border-left-color: #d9534f; }
            .shRow.st-deprecated .shName, .shRow.st-broken .shName { opacity: 0.7; }
            .shRowHead { display: flex; align-items: center; gap: 8px; padding: 6px 10px; flex-wrap: wrap; }
            .shRowHead.clickAble:hover { background-color: rgba(255, 255, 255, 0.06); }
            .shCaret { width: 10px; opacity: 0.7; }
            .shName { font-weight: bold; font-size: 15px; }
            .shVer { opacity: 0.6; font-size: 12px; }
            .shMeta { margin-left: auto; opacity: 0.7; font-size: 12px; }
            .shBadge { font-size: 11px; padding: 1px 7px; border-radius: 3px; font-weight: bold; white-space: nowrap; }
            .shBadge.st-working { background-color: rgba(92, 184, 92, 0.25); color: #8fd48f; }
            .shBadge.st-active { background-color: rgba(111, 143, 168, 0.25); color: #b4c8d8; }
            .shBadge.st-outdated { background-color: rgba(240, 173, 78, 0.25); color: #f5c77e; }
            .shBadge.st-deprecated { background-color: rgba(136, 136, 136, 0.3); color: #c0c0c0; }
            .shBadge.st-broken { background-color: rgba(217, 83, 79, 0.3); color: #f08a87; }
            .shBadge.shInstalled { background-color: rgba(68, 151, 234, 0.25); color: #8cc0f5; }
            .shBadge.shUpdate { background-color: rgba(240, 173, 78, 0.3); color: #f5c27a; }
            .shDetail { padding: 2px 12px 10px 28px; }
            .shRepo .shDetail { padding-left: 12px; }
            .shDetail p { margin: 4px 0; }
            .shNote { opacity: 0.85; font-style: italic; }
            .shTags { display: flex; gap: 5px; flex-wrap: wrap; }
            .shTag { font-size: 11px; padding: 1px 7px; border: 1px solid rgba(255, 255, 255, 0.3); border-radius: 10px; }
            .shTag:hover { background-color: rgba(255, 255, 255, 0.1); }
            .shActions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; align-items: center; }
            .shMuted { opacity: 0.6; }
            .shEmpty { text-align: center; opacity: 0.7; padding: 20px; }
            .shCenter { text-align: center; }
            .shWarn { color: #f5c27a; margin: 8px 0; }
            .shIntro { opacity: 0.85; }
            .shStar { color: #f0c040; }
            .shNeeds { opacity: 0.9; }
            .shConflict { color: #f5c27a; }
            .shLegend { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px; background-color: rgba(0, 0, 0, 0.25); padding: 8px 12px; margin: 6px 0; text-align: left; }
            .shLegend h5 { margin: 2px 0 6px; font-weight: bold; opacity: 0.85; }
            .shLegRow { display: flex; align-items: baseline; gap: 8px; margin-bottom: 4px; font-size: 12px; }
            .shLegMark { flex: 0 0 130px; }
            @media (max-width: 760px) { .shLegend { grid-template-columns: 1fr; } }
            .shConflict.shBoth { color: #f08a87; }
            .shChips { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
            .shChip { background-color: rgba(255, 255, 255, 0.12); border: 1px solid rgba(255, 255, 255, 0.25); padding: 1px 8px; font-size: 12px; }
            .shChip i { margin-left: 4px; opacity: 0.7; }
            .shChip i:hover { opacity: 1; }
            .shChipAdd { width: auto; min-width: 180px; }
            .shBadge.shNew { background-color: rgba(64, 196, 180, 0.28); color: #86e3d6; }
            .shBadge.shStyle { background-color: rgba(171, 110, 230, 0.3); color: #d2aef5; }
            .shEssential { margin-top: 8px; }
            .shFoot { margin-top: 10px; opacity: 0.7; font-size: 12px; text-align: center; }
            .shForm { display: flex; flex-direction: column; gap: 3px; }
            .shForm label { margin: 6px 0 0; font-weight: bold; font-size: 12px; }
            .shInline { display: flex; gap: 6px; }
            .shInline .form-control { flex: 1; }
            .shGrid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
            .shGrid label { display: block; }
            .shAdminBox { background-color: rgba(0, 0, 0, 0.2); padding: 8px 12px 12px; margin-bottom: 8px; }
            .shAdminBox h4 { margin: 4px 0 8px; display: flex; align-items: center; gap: 8px; }
            .shChanges { margin: 4px 0; padding-left: 20px; font-size: 12px; }
            .shRepoDesc { margin-bottom: 4px; }
        `;
        document.head.appendChild(css);
    }

    // ---------- Start ----------
    const wait = setInterval(() => {
        const loading = document.getElementById("loadingScreen");
        if (loading && loading.classList.contains("hidden") && W.jQuery) {
            clearInterval(wait);
            setup();
            if (typeof W.AMQ_addScriptData === "function") {
                W.AMQ_addScriptData({
                    name: "AMQ Script Hub",
                    author: "Nemesise",
                    version: VERSION,
                    link: `https://github.com/${HUB_REPO}`,
                    description: "<p>Browse, filter and install AMQ userscripts. Open it from the gear menu: Script Hub.</p>",
                });
            }
        }
    }, 500);
})();
