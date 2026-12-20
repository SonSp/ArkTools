const state = {
  uid: "",
  serverReady: false,
  logSeq: { server: 0, client: 0 },
  logMode: "server",
  overview: null,
  manifest: new Map(), // itemId -> { id, name, count }
  charsCache: [],
  selectedCharId: null,
  skinGroupsLoaded: false,
  worldMode: "versions",
  worldFiltersLoaded: false,
  up6: [],
  up5: [],
  allOpsByRarity: { 6: [], 5: [] },
  setupPrompted: false,
};

const CURRENCY_FIELDS = [
  ["androidDiamond", "至纯源石"],
  ["diamondShard", "合成玉"],
  ["gold", "龙门币"],
  ["lggShard", "资质凭证 (绿票)"],
  ["hggShard", "高级凭证 (黄票)"],
  ["classicShard", "通用凭证 (中坚)"],
  ["4006", "采购凭证 (红票)"],
  ["REP_COIN", "情报凭证"],
  ["EPGS_COIN", "寻访参数模型"],
  ["gachaTicket", "寻访凭证 (单抽)"],
  ["tenGachaTicket", "十连寻访凭证"],
  ["classicGachaTicket", "中坚寻访凭证"],
  ["classicTenGachaTicket", "中坚十连凭证"],
  ["recruitLicense", "招聘许可"],
  ["instantFinishTicket", "加急许可"],
  ["ap", "当前理智"],
  ["level", "博士等级 (1-120)"],
];

const PROF_NAMES = {
  PIONEER: "先锋", WARRIOR: "近卫", TANK: "重装", SNIPER: "狙击",
  CASTER: "术师", MEDIC: "医疗", SUPPORT: "辅助", SPECIAL: "特种",
};

function toast(msg, isErr = false) {
  const host = document.getElementById("toast-host");
  const el = document.createElement("div");
  el.className = `rl-toast ${isErr ? "err" : ""}`;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `HTTP ${res.status}`);
  }
  return data;
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("zh-CN");
}

function updateClock() {
  document.getElementById("mission-clock").textContent = new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

/* Progressive 2-step or 3-step confirmation modal */
function askConfirm({ title, desc, steps = 1, highRisk = false }) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById("confirm-modal");
    const tagEl = document.getElementById("modal-tag");
    const stepEl = document.getElementById("modal-step-badge");
    const titleEl = document.getElementById("modal-title");
    const descEl = document.getElementById("modal-desc");
    const okBtn = document.getElementById("modal-ok");
    const cancelBtn = document.getElementById("modal-cancel");

    let curStep = 1;
    const renderModal = () => {
      tagEl.textContent = highRisk ? "HIGH RISK // 高危操作确认" : "CONFIRM // 操作二次确认";
      stepEl.textContent = `${curStep} / ${steps}`;
      titleEl.textContent = title;
      if (steps > 1 && curStep === 1) {
        descEl.textContent = `${desc}\n\n[安全提示] 执行前将自动刻录当前存档快照。`;
        okBtn.textContent = `继续 (${curStep}/${steps})`;
      } else if (steps > 1 && curStep < steps) {
        descEl.textContent = `高危操作二次核验：请再次确认「${title}」，此操作将批量修改账号数据。`;
        okBtn.textContent = `再次确认 (${curStep}/${steps})`;
      } else {
        descEl.textContent = steps > 1 ? `最终确认：立即执行「${title}」？` : `${desc}\n\n[安全提示] 执行前将自动刻录当前存档快照。`;
        okBtn.textContent = "确认执行";
      }
    };

    const cleanup = (res) => {
      backdrop.classList.add("hidden");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(res);
    };

    okBtn.onclick = () => {
      if (curStep < steps) {
        curStep += 1;
        renderModal();
      } else {
        cleanup(true);
      }
    };
    cancelBtn.onclick = () => cleanup(false);

    renderModal();
    backdrop.classList.remove("hidden");
  });
}

async function autoBackupBeforeGM(reason) {
  try {
    await api(`/api/system/auto_backup/${state.uid}`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  } catch (_) {}
}

function renderCurrencyInputs(st) {
  document.getElementById("currency-grid").innerHTML = CURRENCY_FIELDS.map(
    ([key, label]) => `<div class="cur-item">
      <label>${label}</label>
      <input type="number" data-cur="${key}" value="${st ? (st[key] ?? 0) : 0}" />
    </div>`
  ).join("");
}

async function refreshSystemStatus() {
  try {
    const s = await api("/api/system/status");
    if (s.needsSetup && !state.setupPrompted) {
      state.setupPrompted = true;
      await openSettingsModal(true);
    }
    const sel = document.getElementById("uid-select");
    const users = s.users && s.users.length ? s.users : (s.defaultUid ? [s.defaultUid] : []);
    const currentOpts = Array.from(sel.options).map((o) => o.value);
    const sameList = currentOpts.length === users.length && currentOpts.every((v, i) => v === users[i]);
    let uidChanged = false;
    if (users.length) {
      if (!sameList) {
        sel.innerHTML = users.map((u) => `<option value="${u}">${u}</option>`).join("");
      }
      const nextUid = users.includes(state.uid) ? state.uid : (users.includes(s.defaultUid) ? s.defaultUid : users[0]);
      sel.value = nextUid;
      uidChanged = state.uid !== nextUid;
      state.uid = nextUid;
    } else {
      if (currentOpts.length !== 1 || currentOpts[0] !== "") {
        sel.innerHTML = `<option value="">未发现存档</option>`;
      }
      state.uid = "";
    }

    const beacon = document.getElementById("server-beacon");
    const txt = document.getElementById("server-status-text");
    const sig = document.getElementById("crt-signal");
    const wasReady = state.serverReady;
    state.serverReady = !!s.serverReady;

    if (s.serverReady) {
      beacon.classList.add("online");
      txt.textContent = "ONLINE";
      sig.textContent = "● STREAMING :8443";
      if (!wasReady || uidChanged) await refreshOverview();
    } else {
      beacon.classList.remove("online");
      txt.textContent = s.serverRunning ? "BOOTING" : "OFFLINE";
      sig.textContent = s.serverRunning ? "◐ BOOTING" : "○ IDLE";
      document.getElementById("doc-badge").textContent = "等待连接";
    }
  } catch (e) {
    console.error(e);
  }
}

async function refreshLogs() {
  for (const src of ["server", "client"]) {
    try {
      const res = await api(`/api/system/logs?source=${src}&after=${state.logSeq[src]}`);
      if (res.lines && res.lines.length) {
        const pre = document.getElementById(`log-${src}`);
        if (state.logSeq[src] === 0) pre.textContent = "";
        pre.textContent += (pre.textContent ? "\n" : "") + res.lines.join("\n");
        pre.scrollTop = pre.scrollHeight;
        state.logSeq[src] = res.seq;
      }
    } catch (_) {}
  }
}

function setLogMode(mode) {
  state.logMode = mode;
  document.querySelectorAll(".crt-tab").forEach((b) => b.classList.toggle("active", b.dataset.logmode === mode));
  const body = document.getElementById("crt-body");
  const srv = document.getElementById("log-server");
  const cli = document.getElementById("log-client");
  body.classList.toggle("split-mode", mode === "split");
  srv.classList.toggle("hidden", mode === "client");
  cli.classList.toggle("hidden", mode === "server");
}

async function refreshOverview() {
  if (!state.serverReady || !state.uid) return;
  try {
    const ov = await api(`/api/gm/user/${state.uid}/overview`);
    state.overview = ov;
    const st = ov.status;
    const cnt = ov.counts;
    document.getElementById("doc-badge").textContent = `${st.nickName}#${st.nickNumber} · UID ${st.inGameUid} · LV.${st.level} · AP ${st.ap}/${st.maxAp}`;
    document.getElementById("kpi-diamond").textContent = fmtNum(st.androidDiamond);
    document.getElementById("kpi-shard").textContent = fmtNum(st.diamondShard);
    document.getElementById("kpi-gold").textContent = fmtNum(st.gold);
    document.getElementById("kpi-roster").textContent = `${cnt.chars} / ${cnt.skins}`;
    document.getElementById("kpi-certs").textContent = `${fmtNum(st.lggShard)} / ${fmtNum(st.hggShard)} / ${fmtNum(st["4006"])}`;
    document.getElementById("kpi-gacha").textContent = `${cnt.gachaTotal} / ${cnt.gachaSix}`;
    renderCurrencyInputs(st);
  } catch (e) {
    toast(e.message, true);
  }
}

window.quickInject = async function (values, label) {
  if (!(await askConfirm({ title: `快捷补给：${label}`, desc: `即将向账号 ${state.uid} 注入 ${label}。`, steps: 1 }))) return;
  try {
    await autoBackupBeforeGM(`快捷补给 ${label}`);
    await api(`/api/gm/user/${state.uid}/currencies`, { method: "POST", body: JSON.stringify({ mode: "add", values }) });
    toast(`已注入：${label}`);
    await refreshOverview();
  } catch (e) {
    toast(e.message, true);
  }
};

async function submitCurrencies(mode) {
  const inputs = document.querySelectorAll("[data-cur]");
  const values = {};
  inputs.forEach((inp) => {
    const k = inp.dataset.cur;
    const v = parseInt(inp.value, 10);
    if (!Number.isNaN(v)) {
      if (mode === "add") {
        const curVal = state.overview?.status?.[k] ?? 0;
        const diff = v - curVal;
        if (diff !== 0) values[k] = diff;
      } else {
        values[k] = v;
      }
    }
  });
  const ok = await askConfirm({
    title: mode === "set" ? "覆盖写入全量货币矩阵" : "增量发放货币与凭证",
    desc: `目标账号：${state.uid}\n修改字段数：${Object.keys(values).length}`,
    steps: mode === "set" ? 2 : 1,
    highRisk: mode === "set",
  });
  if (!ok) return;
  try {
    await autoBackupBeforeGM("货币矩阵修改");
    await api(`/api/gm/user/${state.uid}/currencies`, { method: "POST", body: JSON.stringify({ mode, values }) });
    toast(mode === "set" ? "货币矩阵已覆盖写入" : "货币矩阵已增量发放");
    await refreshOverview();
  } catch (e) {
    toast(e.message, true);
  }
}

function renderManifest() {
  const host = document.getElementById("manifest-list");
  if (!state.manifest.size) {
    host.innerHTML = `<div class="empty-note">从左侧点击「+ 清单」加入多项物资，可在清单内单独修改每项数量</div>`;
    return;
  }
  host.innerHTML = Array.from(state.manifest.values())
    .map(
      (m) => `<div class="manifest-row">
        <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${m.name}</b></div>
        <input class="manifest-qty" type="number" min="1" max="99999" value="${m.count}" onchange="updateManifestQty('${m.id}', this.value)" />
        <button class="rl-btn rl-btn-xs rl-btn-line" onclick="removeFromManifest('${m.id}')">删</button>
      </div>`
    )
    .join("");
}

window.updateManifestQty = function (id, val) {
  const item = state.manifest.get(id);
  if (!item) return;
  item.count = Math.max(1, parseInt(val, 10) || 1);
};

window.addToManifest = function (id, name) {
  const rowInp = document.getElementById(`qty-${id}`);
  const cnt = Math.max(1, parseInt(rowInp ? rowInp.value : document.getElementById("item-give-count").value, 10) || 1);
  const cur = state.manifest.get(id);
  state.manifest.set(id, { id, name, count: (cur ? cur.count : 0) + cnt });
  renderManifest();
};

window.removeFromManifest = function (id) {
  state.manifest.delete(id);
  renderManifest();
};

window.giveSingleItem = async function (id, name) {
  const rowInp = document.getElementById(`qty-${id}`);
  const cnt = Math.max(1, parseInt(rowInp ? rowInp.value : document.getElementById("item-give-count").value, 10) || 1);
  if (!(await askConfirm({ title: `直发物资：${name}`, desc: `向账号 ${state.uid} 发放 ${name} (${id}) × ${cnt}。`, steps: 1 }))) return;
  try {
    await autoBackupBeforeGM(`直发 ${id}×${cnt}`);
    await api(`/api/gm/user/${state.uid}/give_items`, { method: "POST", body: JSON.stringify({ items: [{ id, count: cnt }] }) });
    toast(`已直发 ${name} × ${cnt}`);
    await loadItems();
    await refreshOverview();
  } catch (e) {
    toast(e.message, true);
  }
};

async function loadItems() {
  if (!state.serverReady || !state.uid) return;
  const q = encodeURIComponent(document.getElementById("item-search").value);
  const cat = encodeURIComponent(document.getElementById("item-cat").value);
  const defQty = Math.max(1, parseInt(document.getElementById("item-give-count").value, 10) || 20);
  try {
    const data = await api(`/api/gm/catalog/items?uid=${state.uid}&q=${q}&category=${cat}`);
    document.getElementById("items-tbody").innerHTML = data.items
      .map(
        (it) => `<tr>
          <td><img class="item-icon" src="/api/assets/item/${encodeURIComponent(it.iconId)}" onerror="this.style.visibility='hidden'" /></td>
          <td><b>${it.name}</b></td>
          <td class="mono" style="color:var(--ink-dim)">${it.id}</td>
          <td class="mono">${fmtNum(it.owned)}</td>
          <td>
            <div style="display:flex;gap:4px;align-items:center">
              <input class="row-qty" id="qty-${it.id}" type="number" min="1" max="99999" value="${defQty}" />
              <button class="rl-btn rl-btn-xs rl-btn-line" onclick="addToManifest('${it.id}', '${it.name.replace(/'/g, "\\'")}')">+清单</button>
              <button class="rl-btn rl-btn-xs rl-btn-cobalt" onclick="giveSingleItem('${it.id}', '${it.name.replace(/'/g, "\\'")}')">直发</button>
            </div>
          </td>
        </tr>`
      )
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadInspector(charId) {
  const body = document.getElementById("inspector-body");
  if (!charId) {
    body.className = "inspector-empty";
    body.textContent = "在左侧点选任意干员卡片以查看立绘档案并调整练度。";
    return;
  }
  try {
    const det = await api(`/api/gm/user/${state.uid}/char/${charId}`);
    body.className = "";
    const stars = "★".repeat(det.rarity);
    if (!det.owned) {
      body.innerHTML = `
        <div class="insp-hero">
          <img class="insp-portrait" src="/api/assets/portrait/${det.charId}_1" onerror="this.style.visibility='hidden'" />
          <div>
            <div class="insp-title">${det.name} <span class="c-orange" style="font-size:13px">${stars}</span></div>
            <div class="insp-code">${det.charId} · 未持有</div>
          </div>
        </div>
        <div class="insp-actions">
          <button class="rl-btn rl-btn-cobalt rl-btn-block" onclick="giveChar('${det.charId}', '${det.name}', 'lv1')">发放 Lv.1 初始干员</button>
          <button class="rl-btn rl-btn-orange rl-btn-block" onclick="giveChar('${det.charId}', '${det.name}', 'e2_max')">直接发放精二满配</button>
        </div>`;
      return;
    }

    const phaseOpts = Array.from({ length: det.maxPhase + 1 }, (_, p) => `<option value="${p}" ${det.evolvePhase === p ? "selected" : ""}>精英 ${p}</option>`).join("");
    const potOpts = Array.from({ length: det.maxPotentialLevel + 1 }, (_, p) => `<option value="${p}" ${det.potentialRank === p ? "selected" : ""}>潜能 ${p + 1}</option>`).join("");
    const skillsHtml = det.skills
      .map(
        (sk) => `<div class="insp-subrow">
          <span>${sk.name}</span>
          <select data-sk-spec="${sk.skillId}">
            ${[0, 1, 2, 3].map((v) => `<option value="${v}" ${sk.specializeLevel === v ? "selected" : ""}>${v === 0 ? "未专精" : `专精 ${v}`}</option>`).join("")}
          </select>
        </div>`
      )
      .join("");
    const equipsHtml = det.equips
      .map(
        (eq) => `<div class="insp-subrow">
          <span>${eq.name}</span>
          <select data-eq-lv="${eq.id}">
            ${eq.isDefault ? "" : `<option value="0" ${eq.locked ? "selected" : ""}>未解锁</option>`}
            ${[1, 2, 3].map((v) => `<option value="${v}" ${!eq.locked && eq.level === v ? "selected" : ""}>Lv.${v}</option>`).join("")}
          </select>
        </div>`
      )
      .join("");

    body.innerHTML = `
      <div class="insp-hero">
        <img class="insp-portrait" src="/api/assets/portrait/${det.charId}" onerror="this.style.visibility='hidden'" />
        <div>
          <div class="insp-title">${det.name} <span class="c-orange" style="font-size:13px">${stars}</span></div>
          <div class="insp-code">${det.charId} · INST #${det.instId}</div>
        </div>
      </div>
      <div class="insp-edit-grid">
        <div class="insp-field"><label>精英阶段</label><select id="ed-phase">${phaseOpts}</select></div>
        <div class="insp-field"><label>等级 (Max ${det.maxLevelsByPhase[det.evolvePhase]})</label><input id="ed-level" type="number" min="1" max="90" value="${det.level}" /></div>
        <div class="insp-field"><label>潜能等级</label><select id="ed-pot">${potOpts}</select></div>
        <div class="insp-field"><label>主技能等级 (1-7)</label><input id="ed-msl" type="number" min="1" max="7" value="${det.mainSkillLvl}" /></div>
        <div class="insp-field"><label>信赖点数 (0-25570)</label><input id="ed-favor" type="number" min="0" max="25570" value="${det.favorPoint}" /></div>
      </div>
      ${det.skills.length ? `<div class="insp-sublist"><div class="m-lbl">技能专精</div>${skillsHtml}</div>` : ""}
      ${det.equips.length ? `<div class="insp-sublist"><div class="m-lbl">模组等级</div>${equipsHtml}</div>` : ""}
      <div class="insp-actions">
        <button class="rl-btn rl-btn-cobalt rl-btn-block" onclick="saveCharEdit('${det.charId}', '${det.name}')">保存精细练度修改</button>
        <div style="display:flex;gap:6px">
          <button class="rl-btn rl-btn-line" style="flex:1" onclick="giveChar('${det.charId}', '${det.name}', 'lv1')">+1 信物</button>
          <button class="rl-btn rl-btn-orange" style="flex:1" onclick="giveChar('${det.charId}', '${det.name}', 'e2_max')">一键满配</button>
        </div>
      </div>`;
  } catch (e) {
    toast(e.message, true);
  }
}

window.saveCharEdit = async function (charId, name) {
  if (!(await askConfirm({ title: `修改干员练度：${name}`, desc: `将保存 ${name} (${charId}) 的精英化、等级、潜能、专精与模组修改。`, steps: 1 }))) return;
  const skills = Array.from(document.querySelectorAll("[data-sk-spec]")).map((el) => ({
    skillId: el.dataset.skSpec,
    specializeLevel: parseInt(el.value, 10),
  }));
  const equip = {};
  document.querySelectorAll("[data-eq-lv]").forEach((el) => {
    equip[el.dataset.eqLv] = parseInt(el.value, 10);
  });
  const payload = {
    charId,
    evolvePhase: parseInt(document.getElementById("ed-phase").value, 10),
    level: parseInt(document.getElementById("ed-level").value, 10),
    potentialRank: parseInt(document.getElementById("ed-pot").value, 10),
    mainSkillLvl: parseInt(document.getElementById("ed-msl").value, 10),
    favorPoint: parseInt(document.getElementById("ed-favor").value, 10),
    skills,
    equip,
  };
  try {
    await autoBackupBeforeGM(`编辑干员 ${charId}`);
    await api(`/api/gm/user/${state.uid}/edit_char`, { method: "POST", body: JSON.stringify(payload) });
    toast(`已更新 ${name} 练度`);
    await loadChars();
    await loadInspector(charId);
  } catch (e) {
    toast(e.message, true);
  }
};

window.selectChar = function (charId) {
  state.selectedCharId = charId;
  document.querySelectorAll(".op-card").forEach((el) => el.classList.toggle("selected", el.dataset.cid === charId));
  loadInspector(charId);
};

async function loadChars() {
  if (!state.serverReady || !state.uid) return;
  const q = encodeURIComponent(document.getElementById("char-search").value);
  const rarity = document.getElementById("char-rarity").value;
  const prof = document.getElementById("char-prof").value;
  const unowned = document.getElementById("char-unowned").checked ? 1 : 0;
  try {
    const data = await api(`/api/gm/catalog/chars?uid=${state.uid}&q=${q}&rarity=${rarity}&profession=${prof}&unowned_only=${unowned}`);
    state.charsCache = data.chars;
    document.getElementById("char-grid").innerHTML = data.chars
      .slice(0, 240)
      .map((c) => {
        const stars = "★".repeat(c.rarity);
        const selCls = c.charId === state.selectedCharId ? "selected" : "";
        const ownCls = c.owned ? "owned" : "";
        const badge = c.owned ? `<span class="stamp owned">精${c.evolvePhase} LV.${c.level}</span>` : `<span class="stamp">UNOWNED</span>`;
        return `<div class="op-card ${ownCls} ${selCls}" data-cid="${c.charId}" onclick="selectChar('${c.charId}')">
          <img class="op-avatar" src="/api/assets/avatar/${c.charId}" loading="lazy" onerror="this.style.visibility='hidden'" />
          <div class="op-info">
            <div class="op-top">
              <span class="op-name">${c.name}</span>
              <span class="${c.rarity === 6 ? "c-orange" : "c-cobalt"}" style="font-size:10px">${stars}</span>
            </div>
            <div class="op-sub">${PROF_NAMES[c.profession] || c.profession}</div>
            ${badge}
          </div>
        </div>`;
      })
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

window.giveChar = async function (charId, name, mode) {
  const modeLabel = mode === "e2_max" ? "精二满配" : "Lv.1 / +1信物";
  if (!(await askConfirm({ title: `发放干员：${name}`, desc: `即将向账号 ${state.uid} 发放 ${name} (${modeLabel})。`, steps: 1 }))) return;
  try {
    await autoBackupBeforeGM(`发放干员 ${charId}`);
    await api(`/api/gm/user/${state.uid}/give_char`, { method: "POST", body: JSON.stringify({ charId, mode }) });
    toast(`已部署 ${name} (${modeLabel})`);
    await loadChars();
    await loadInspector(charId);
    await refreshOverview();
  } catch (e) {
    toast(e.message, true);
  }
};

async function loadSkins() {
  if (!state.serverReady || !state.uid) return;
  const q = encodeURIComponent(document.getElementById("skin-search").value);
  const ownedFilter = document.getElementById("skin-owned-filter").value;
  const rarity = document.getElementById("skin-rarity").value;
  const group = encodeURIComponent(document.getElementById("skin-group").value);
  try {
    const data = await api(`/api/gm/catalog/skins?uid=${state.uid}&q=${q}&owned_filter=${ownedFilter}&rarity=${rarity}&group=${group}`);
    if (!state.skinGroupsLoaded && data.groups) {
      const gSel = document.getElementById("skin-group");
      gSel.innerHTML = `<option value="">全品牌系列</option>` + data.groups.map((g) => `<option value="${g}">${g}</option>`).join("");
      state.skinGroupsLoaded = true;
    }
    document.getElementById("skins-grid").innerHTML = data.skins
      .slice(0, 240)
      .map(
        (s) => `<div class="skin-card ${s.owned ? "owned" : ""}">
          <img class="skin-thumb" src="/api/assets/portrait/${encodeURIComponent(s.skinId)}" loading="lazy" onerror="this.style.visibility='hidden'" />
          <div class="skin-body">
            <div>
              <div style="font-weight:800;font-size:13px">${s.skinName}</div>
              <div class="mono" style="font-size:10.5px;color:var(--cobalt);margin-top:2px">${s.charName} · ${"★".repeat(s.charRarity)}</div>
              <div style="font-size:10.5px;color:var(--ink-dim);margin-top:2px">${s.skinGroupName}</div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
              ${s.owned ? '<span class="stamp owned">已持有</span>' : '<span class="stamp">未持有</span>'}
              ${s.owned ? "" : `<button class="rl-btn rl-btn-xs rl-btn-cobalt" onclick="giveSkin('${s.skinId}', '${s.skinName.replace(/'/g, "\\'")}')">解锁</button>`}
            </div>
          </div>
        </div>`
      )
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

window.giveSkin = async function (skinId, skinName) {
  if (!(await askConfirm({ title: `解锁时装：${skinName}`, desc: `向账号 ${state.uid} 解锁时装「${skinName}」。`, steps: 1 }))) return;
  try {
    await autoBackupBeforeGM(`解锁时装 ${skinId}`);
    await api(`/api/gm/user/${state.uid}/give_skins`, { method: "POST", body: JSON.stringify({ skinIds: [skinId] }) });
    toast(`已解锁 ${skinName}`);
    await loadSkins();
    await refreshOverview();
  } catch (e) {
    toast(e.message, true);
  }
};

async function loadGachaHistory() {
  if (!state.serverReady || !state.uid) return;
  const pool = encodeURIComponent(document.getElementById("gh-pool").value);
  const rarity = encodeURIComponent(document.getElementById("gh-rarity").value);
  try {
    const data = await api(`/api/gm/user/${state.uid}/gacha_history?pool=${pool}&rarity=${rarity}&limit=500`);
    const s = data.summary;
    document.getElementById("gh-total").textContent = fmtNum(s.total);
    document.getElementById("gh-six").textContent = fmtNum(s.sixCount);
    document.getElementById("gh-rate").textContent = `${s.sixRate.toFixed(2)}%`;
    document.getElementById("gh-pity").textContent = s.currentPity;
    document.getElementById("gh-pity-txt").textContent = `${s.currentPity} / 50+`;
    document.getElementById("gh-pity-fill").style.width = `${Math.min(100, s.currentPity)}%`;

    const poolSel = document.getElementById("gh-pool");
    const curPool = poolSel.value;
    poolSel.innerHTML =
      `<option value="">全部卡池</option>` +
      s.pools.map((p) => `<option value="${p}">${s.poolMap?.[p] || p} (${p})</option>`).join("");
    poolSel.value = curPool;

    const rMap = { TIER_6: ["6★", "c-orange"], TIER_5: ["5★", "c-ochre"], TIER_4: ["4★", "c-cobalt"], TIER_3: ["3★", ""] };
    document.getElementById("gh-tbody").innerHTML = data.records
      .map((r) => {
        const dt = new Date(r.ts * 1000).toLocaleString("zh-CN", { hour12: false });
        const [stTxt, stCls] = rMap[r.rarity] || [r.rarity, ""];
        const newTag = r.isNew ? ` <span class="stamp" style="color:var(--orange);border-color:var(--orange)">NEW</span>` : "";
        return `<tr>
          <td class="mono" style="color:var(--ink-dim)">${dt}</td>
          <td><b>${r.poolName}</b> <span class="mono" style="font-size:10.5px;color:var(--ink-dim)">${r.poolId}</span></td>
          <td class="${stCls}" style="font-weight:800">${stTxt}</td>
          <td><b>${r.charName}</b>${newTag}</td>
        </tr>`;
      })
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadBackups() {
  if (!state.uid) {
    document.getElementById("bak-tbody").innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--ink-dim)">尚未检测到有效存档账号</td></tr>`;
    return;
  }
  try {
    const data = await api(`/api/system/backups/${state.uid}`);
    document.getElementById("bak-tbody").innerHTML = data.backups
      .map(
        (b) => `<tr>
          <td class="mono">${b.id}</td>
          <td class="mono" style="color:var(--ink-dim)">${b.createdAt}</td>
          <td>${b.note || "-"}</td>
          <td class="mono">${b.sizeKb} KB</td>
          <td><button class="rl-btn rl-btn-xs rl-btn-orange" onclick="restoreBackup('${b.id}')">还原</button></td>
        </tr>`
      )
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

window.restoreBackup = async function (backupId) {
  const ok = await askConfirm({
    title: `还原存档磁带 ${backupId}`,
    desc: `即将覆盖账号 ${state.uid} 的当前存档（需先停机，且还原前会自动再备份一次）。`,
    steps: 3,
    highRisk: true,
  });
  if (!ok) return;
  try {
    const res = await api(`/api/system/backups/${state.uid}/restore`, { method: "POST", body: JSON.stringify({ backupId }) });
    toast(res.message, !res.ok);
    await loadBackups();
  } catch (e) {
    toast(e.message, true);
  }
};

async function switchTab(tab) {
  document.querySelectorAll(".v-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".rl-view").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
  if (tab === "items") await loadItems();
  else if (tab === "chars") await loadChars();
  else if (tab === "skins") await loadSkins();
  else if (tab === "gacha") await loadGachaHistory();
  else if (tab === "world") await loadWorld();
  else if (tab === "backups") await loadBackups();
}

function bindEvents() {
  document.querySelectorAll(".v-tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
  document.querySelectorAll(".crt-tab").forEach((btn) => btn.addEventListener("click", () => setLogMode(btn.dataset.logmode)));

  const tabOrder = ["dashboard", "items", "chars", "skins", "gacha", "backups", "world"];
  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.key >= "1" && e.key <= "7") {
      e.preventDefault();
      switchTab(tabOrder[parseInt(e.key, 10) - 1]);
    }
  });

  document.getElementById("uid-select").addEventListener("change", async (e) => {
    state.uid = e.target.value;
    await refreshOverview();
  });

  document.getElementById("btn-oneclick-start").addEventListener("click", async () => {
    setLogMode("split");
    toast("正在一键启动：先拉起服务端...");
    if (!state.serverReady) {
      await api("/api/system/server/start", { method: "POST" });
    }
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const s = await api("/api/system/status");
      if (s.serverReady) {
        await refreshSystemStatus();
        const r = await api("/api/system/client/launch", { method: "POST" });
        toast(r.ok ? "服务端就绪，已启动 PC 客户端" : r.message, !r.ok);
        return;
      }
      await new Promise((res) => setTimeout(res, 500));
    }
    toast("等待服务端 :8443 超时，请查看服务端日志", true);
  });

  document.getElementById("btn-start-server").addEventListener("click", async () => {
    const r = await api("/api/system/server/start", { method: "POST" });
    toast(r.message);
  });
  document.getElementById("btn-stop-server").addEventListener("click", async () => {
    const r = await api("/api/system/server/stop", { method: "POST" });
    toast(r.message);
  });
  document.getElementById("btn-launch-client").addEventListener("click", async () => {
    const r = await api("/api/system/client/launch", { method: "POST" });
    toast(r.message, !r.ok);
  });
  document.getElementById("btn-refresh-overview").addEventListener("click", refreshOverview);
  document.getElementById("btn-clear-logs").addEventListener("click", () => {
    document.getElementById("log-server").textContent = "";
    document.getElementById("log-client").textContent = "";
  });

  document.getElementById("btn-cur-set").addEventListener("click", () => submitCurrencies("set"));
  document.getElementById("btn-cur-add").addEventListener("click", () => submitCurrencies("add"));

  document.getElementById("item-search").addEventListener("input", loadItems);
  document.getElementById("item-cat").addEventListener("change", loadItems);
  document.getElementById("btn-clear-manifest").addEventListener("click", () => {
    state.manifest.clear();
    renderManifest();
  });
  document.getElementById("btn-dispatch-manifest").addEventListener("click", async () => {
    if (!state.manifest.size) return toast("调拨清单为空", true);
    const items = Array.from(state.manifest.values()).map(({ id, count }) => ({ id, count }));
    if (!(await askConfirm({ title: `批发出库 ${items.length} 种物资`, desc: `即将向账号 ${state.uid} 发放清单内全部物资。`, steps: 1 }))) return;
    await autoBackupBeforeGM("批发出库物资清单");
    await api(`/api/gm/user/${state.uid}/give_items`, { method: "POST", body: JSON.stringify({ items }) });
    toast(`已批发出库 ${items.length} 种物资`);
    state.manifest.clear();
    renderManifest();
    await loadItems();
    await refreshOverview();
  });

  document.getElementById("char-search").addEventListener("input", loadChars);
  document.getElementById("char-rarity").addEventListener("change", loadChars);
  document.getElementById("char-prof").addEventListener("change", loadChars);
  document.getElementById("char-unowned").addEventListener("change", loadChars);

  document.getElementById("skin-search").addEventListener("input", loadSkins);
  document.getElementById("skin-owned-filter").addEventListener("change", loadSkins);
  document.getElementById("skin-rarity").addEventListener("change", loadSkins);
  document.getElementById("skin-group").addEventListener("change", loadSkins);
  document.getElementById("btn-unlock-all-skins").addEventListener("click", async () => {
    const ok = await askConfirm({
      title: "全量解锁全部非默认时装",
      desc: `此操作将为账号 ${state.uid} 解锁图鉴内所有非默认时装。`,
      steps: 3,
      highRisk: true,
    });
    if (!ok) return;
    await autoBackupBeforeGM("全量解锁时装");
    const res = await api(`/api/gm/user/${state.uid}/give_skins`, { method: "POST", body: JSON.stringify({ all: true }) });
    toast(`已解锁 ${res.unlocked} 套时装`);
    await loadSkins();
    await refreshOverview();
  });

  document.getElementById("gh-pool").addEventListener("change", loadGachaHistory);
  document.getElementById("gh-rarity").addEventListener("change", loadGachaHistory);
  document.getElementById("btn-refresh-gacha").addEventListener("click", loadGachaHistory);

  document.getElementById("btn-create-backup").addEventListener("click", async () => {
    if (!state.uid) return toast("尚未检测到有效存档账号", true);
    const note = document.getElementById("bak-note").value;
    const res = await api(`/api/system/backups/${state.uid}`, { method: "POST", body: JSON.stringify({ note }) });
    toast(res.ok ? `已刻录磁带 ${res.id}` : res.message, !res.ok);
    document.getElementById("bak-note").value = "";
    await loadBackups();
  });

  document.getElementById("btn-reset-faketime").addEventListener("click", () => applyFaketime(-1, "恢复现实时间"));
  document.getElementById("btn-world-mode-versions").addEventListener("click", () => setWorldMode("versions"));
  document.getElementById("btn-world-mode-pools").addEventListener("click", () => setWorldMode("pools"));
  document.getElementById("btn-world-mode-acts").addEventListener("click", () => setWorldMode("acts"));
  document.getElementById("ver-search").addEventListener("input", loadWorldVersions);
  document.getElementById("ver-year").addEventListener("change", loadWorldVersions);
  document.getElementById("pool-search").addEventListener("input", loadWorldPools);
  document.getElementById("pool-year").addEventListener("change", loadWorldPools);
  document.getElementById("pool-rtype").addEventListener("change", loadWorldPools);
  document.getElementById("act-search").addEventListener("input", loadWorldActs);
  document.getElementById("act-type").addEventListener("change", loadWorldActs);
  document.getElementById("up-6-search").addEventListener("input", () => renderUpPicker(6));
  document.getElementById("up-5-search").addEventListener("input", () => renderUpPicker(5));
  document.getElementById("btn-save-pool-up").addEventListener("click", savePoolUp);
  document.getElementById("btn-open-settings").addEventListener("click", () => openSettingsModal(false));
  document.getElementById("settings-cancel").addEventListener("click", () => document.getElementById("settings-modal").classList.add("hidden"));
  document.getElementById("settings-save").addEventListener("click", saveSettingsModal);
}

function _applyPathBadges(ps) {
  const bSrv = document.getElementById("badge-srv");
  const bCli = document.getElementById("badge-cli");
  const bAst = document.getElementById("badge-asset");
  if (ps.serverValid) { bSrv.textContent = "✓ 有效"; bSrv.className = "path-badge ok"; }
  else { bSrv.textContent = "✕ 未找到 pyproject.toml"; bSrv.className = "path-badge miss"; }
  if (ps.clientValid) { bCli.textContent = "✓ 有效"; bCli.className = "path-badge ok"; }
  else { bCli.textContent = "✕ 未找到启动脚本"; bCli.className = "path-badge miss"; }
  if (ps.assetValid) { bAst.textContent = "✓ 已挂载"; bAst.className = "path-badge ok"; }
  else { bAst.textContent = "可选 / 未挂载"; bAst.className = "path-badge"; }
}

async function openSettingsModal(isFirstRun = false) {
  try {
    const res = await api("/api/system/settings");
    const cfg = res.settings;
    document.getElementById("cfg-server-dir").value = cfg.server_dir || "";
    document.getElementById("cfg-client-dir").value = cfg.client_dir || "";
    document.getElementById("cfg-client-cmd").value = cfg.client_cmd || "main_attach_pc_py312.cmd";
    document.getElementById("cfg-server-port").value = cfg.server_port || 8443;
    document.getElementById("cfg-asset-dir").value = cfg.asset_dir || "";
    document.getElementById("cfg-default-account").value = cfg.default_account || "";
    document.getElementById("settings-status-tag").textContent = isFirstRun ? "FIRST RUN" : "SETTINGS";
    _applyPathBadges(res.pathStatus);
    document.getElementById("settings-modal").classList.remove("hidden");
  } catch (e) {
    toast(e.message, true);
  }
}

async function saveSettingsModal() {
  const payload = {
    server_dir: document.getElementById("cfg-server-dir").value.trim(),
    client_dir: document.getElementById("cfg-client-dir").value.trim(),
    client_cmd: document.getElementById("cfg-client-cmd").value.trim() || "main_attach_pc_py312.cmd",
    server_port: parseInt(document.getElementById("cfg-server-port").value, 10) || 8443,
    asset_dir: document.getElementById("cfg-asset-dir").value.trim(),
    default_account: document.getElementById("cfg-default-account").value.trim(),
  };
  try {
    const res = await api("/api/system/settings", { method: "POST", body: JSON.stringify(payload) });
    _applyPathBadges(res.pathStatus);
    toast(res.pathStatus.serverValid ? "配置已保存并立即生效" : "配置已保存（服务端目录仍需核对）", !res.pathStatus.serverValid);
    if (res.pathStatus.serverValid) {
      document.getElementById("settings-modal").classList.add("hidden");
    }
    await refreshSystemStatus();
    if (document.getElementById("tab-backups")?.classList.contains("active")) {
      await loadBackups();
    }
  } catch (e) {
    toast(e.message, true);
  }
}

/* ===== 07 WORLD: POOLS & ACTIVITIES ===== */
async function loadWorldStatus() {
  if (!state.serverReady) return;
  try {
    const ws = await api("/api/gm/world/status");
    const lbl = document.getElementById("world-time-label");
    if (ws.faketime > 0) {
      const dt = new Date(ws.effectiveTs * 1000).toLocaleString("zh-CN", { hour12: false });
      lbl.textContent = `时空跳转: ${dt}`;
      lbl.style.color = "var(--orange)";
    } else {
      lbl.textContent = "现实时间";
      lbl.style.color = "var(--cobalt)";
    }
    document.getElementById("world-active-pools").innerHTML = ws.activePools.length
      ? ws.activePools.map((p) => `<span class="stamp owned" style="margin-right:6px">${p.name} (${p.poolId})</span>`).join("")
      : "<span style='color:var(--ink-dim)'>无</span>";
    document.getElementById("world-active-acts").innerHTML = ws.activeActivities.length
      ? ws.activeActivities.map((a) => `<span class="stamp" style="margin-right:6px;border-color:var(--cobalt);color:var(--cobalt)">${a.name}</span>`).join("")
      : "<span style='color:var(--ink-dim)'>无</span>";
  } catch (e) {
    toast(e.message, true);
  }
}

window.applyFaketime = async function (ts, label) {
  if (!(await askConfirm({ title: `时空跳转：${label}`, desc: `将服务端时间切换至 ${label}，无需重启即可生效（重登或切界面即刷新卡池/活动）。`, steps: 1 }))) return;
  try {
    await api("/api/gm/world/faketime", { method: "POST", body: JSON.stringify({ faketime: ts }) });
    toast(`已切换：${label}`);
    await loadWorldStatus();
    if (state.worldMode === "versions") await loadWorldVersions();
    else if (state.worldMode === "pools") await loadWorldPools();
    else await loadWorldActs();
  } catch (e) {
    toast(e.message, true);
  }
};

function setWorldMode(mode) {
  state.worldMode = mode;
  document.getElementById("btn-world-mode-versions").className = `rl-btn ${mode === "versions" ? "rl-btn-cobalt" : "rl-btn-line"}`;
  document.getElementById("btn-world-mode-pools").className = `rl-btn ${mode === "pools" ? "rl-btn-cobalt" : "rl-btn-line"}`;
  document.getElementById("btn-world-mode-acts").className = `rl-btn ${mode === "acts" ? "rl-btn-cobalt" : "rl-btn-line"}`;
  document.getElementById("world-ver-filters").classList.toggle("hidden", mode !== "versions");
  document.getElementById("world-versions-list").classList.toggle("hidden", mode !== "versions");
  document.getElementById("world-pool-filters").classList.toggle("hidden", mode !== "pools");
  document.getElementById("world-pools-list").classList.toggle("hidden", mode !== "pools");
  document.getElementById("world-act-filters").classList.toggle("hidden", mode !== "acts");
  document.getElementById("world-acts-list").classList.toggle("hidden", mode !== "acts");
  if (mode === "versions") loadWorldVersions();
  else if (mode === "pools") loadWorldPools();
  else loadWorldActs();
}

async function loadWorldVersions() {
  if (!state.serverReady) return;
  const q = encodeURIComponent(document.getElementById("ver-search").value);
  const yr = encodeURIComponent(document.getElementById("ver-year").value);
  try {
    const data = await api(`/api/gm/catalog/versions?q=${q}&year=${yr}`);
    const yrSel = document.getElementById("ver-year");
    if (yrSel.options.length <= 1 && data.years) {
      yrSel.innerHTML = `<option value="">全部年份</option>` + data.years.map((y) => `<option value="${y}">${y}</option>`).join("");
    }
    document.getElementById("world-versions-list").innerHTML = data.versions
      .slice(0, 100)
      .map((v) => {
        const sDate = new Date(v.startTime * 1000).toLocaleDateString("zh-CN");
        const eDate = new Date(v.endTime * 1000).toLocaleDateString("zh-CN");
        const poolHtml = v.pools
          .map((p) => {
            const avs = p.up6.slice(0, 2).map((u) => `<img class="up-mini-av" src="/api/assets/avatar/${u.charId}" onerror="this.style.visibility='hidden'" />`).join("");
            return `<span class="stamp" style="display:inline-flex;align-items:center;gap:4px">${avs}${p.displayName}</span>`;
          })
          .join("");
        const actNames = v.activities.map((a) => a.name).join(" / ");
        return `<div class="world-row ${v.isOpenNow ? "open-now" : ""}">
          <div class="world-row-main">
            <div class="world-row-title">${v.name} <small class="mono" style="color:var(--ink-dim);font-weight:400">${sDate} ~ ${eDate}</small> ${v.isOpenNow ? '<span class="stamp owned">当前开放</span>' : ""}</div>
            <div class="world-row-ups">${poolHtml || "<span style='color:var(--ink-dim);font-size:11px'>无同期卡池</span>"}</div>
            <div class="world-row-sub">同期活动：${actNames || v.name}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;flex-shrink:0">
            <button class="rl-btn rl-btn-xs rl-btn-cobalt" onclick="applyFaketime(${v.cleanTs}, '${v.name.replace(/'/g, "\\'")} (开启)')">开启此版本</button>
            ${v.exTs ? `<button class="rl-btn rl-btn-xs rl-btn-line" onclick="applyFaketime(${v.exTs}, '${v.name.replace(/'/g, "\\'")} (EX全开)')">EX 全开阶段</button>` : ""}
          </div>
        </div>`;
      })
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

async function ensureUpOpCache() {
  if (state.allOpsByRarity[6].length || !state.uid) return;
  const [r6, r5] = await Promise.all([
    api(`/api/gm/catalog/chars?uid=${state.uid}&rarity=6`),
    api(`/api/gm/catalog/chars?uid=${state.uid}&rarity=5`),
  ]);
  state.allOpsByRarity[6] = r6.chars.map((c) => ({ charId: c.charId, name: c.name }));
  state.allOpsByRarity[5] = r5.chars.map((c) => ({ charId: c.charId, name: c.name }));
}

function renderUpChips(rarity) {
  const list = rarity === 6 ? state.up6 : state.up5;
  const host = document.getElementById(`up-${rarity}-chips`);
  host.innerHTML = list.length
    ? list.map((c) => `<span class="up-chip" onclick="removeUpChar(${rarity}, '${c.charId}')">${c.name} ×</span>`).join("")
    : `<span style="font-size:11px;color:var(--ink-dim)">未选</span>`;
}

function renderUpPicker(rarity) {
  const q = document.getElementById(`up-${rarity}-search`).value.trim().toLowerCase();
  const list = state.allOpsByRarity[rarity] || [];
  const filtered = q ? list.filter((c) => c.name.toLowerCase().includes(q) || c.charId.toLowerCase().includes(q)) : list;
  document.getElementById(`up-${rarity}-picker`).innerHTML = filtered
    .slice(0, 24)
    .map((c) => `<button class="up-pick-btn" onclick="addUpChar(${rarity}, '${c.charId}', '${c.name.replace(/'/g, "\\'")}')">+ ${c.name}</button>`)
    .join("");
}

window.addUpChar = function (rarity, charId, name) {
  const list = rarity === 6 ? state.up6 : state.up5;
  if (!list.some((x) => x.charId === charId)) list.push({ charId, name });
  renderUpChips(rarity);
};

window.removeUpChar = function (rarity, charId) {
  if (rarity === 6) state.up6 = state.up6.filter((x) => x.charId !== charId);
  else state.up5 = state.up5.filter((x) => x.charId !== charId);
  renderUpChips(rarity);
};

window.editPoolUp = function (poolId, up6Json, up5Json, pct) {
  document.getElementById("up-pool-id").value = poolId;
  state.up6 = JSON.parse(decodeURIComponent(up6Json));
  state.up5 = JSON.parse(decodeURIComponent(up5Json));
  const pctSel = document.getElementById("up-6-pct");
  pctSel.value = pct >= 0.9 ? "1.0" : pct >= 0.65 ? "0.7" : "0.5";
  renderUpChips(6);
  renderUpChips(5);
  toast(`已载入卡池 ${poolId} 至右侧 UP 编辑器`);
};

async function savePoolUp() {
  const poolId = document.getElementById("up-pool-id").value.trim();
  if (!poolId) return toast("请输入目标卡池 ID", true);
  if (!state.up6.length) return toast("请至少选择 1 名 6★ UP 干员", true);
  const up6Percent = parseFloat(document.getElementById("up-6-pct").value);
  const ok = await askConfirm({
    title: `热更新卡池 UP：${poolId}`,
    desc: `6★ UP (${Math.round(up6Percent * 100)}%): ${state.up6.map((x) => x.name).join("、")}\n5★ UP: ${state.up5.map((x) => x.name).join("、") || "无"}`,
    steps: 1,
  });
  if (!ok) return;
  try {
    await api("/api/gm/world/pool_up", {
      method: "POST",
      body: JSON.stringify({
        poolId,
        up6: state.up6.map((x) => x.charId),
        up6Percent,
        up5: state.up5.map((x) => x.charId),
        up5Percent: 0.5,
      }),
    });
    toast(`卡池 ${poolId} UP 配置已热更新`);
    await loadWorldPools();
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadWorldPools() {
  if (!state.serverReady) return;
  const q = encodeURIComponent(document.getElementById("pool-search").value);
  const yr = encodeURIComponent(document.getElementById("pool-year").value);
  const rt = encodeURIComponent(document.getElementById("pool-rtype").value);
  try {
    const data = await api(`/api/gm/catalog/pools?q=${q}&year=${yr}&rule_type=${rt}`);
    if (!state.worldFiltersLoaded) {
      document.getElementById("pool-year").innerHTML = `<option value="">全部年份</option>` + data.years.map((y) => `<option value="${y}">${y}</option>`).join("");
      document.getElementById("pool-rtype").innerHTML = `<option value="">全部类型</option>` + data.ruleTypes.map((r) => `<option value="${r}">${r}</option>`).join("");
    }
    document.getElementById("world-pools-list").innerHTML = data.pools
      .slice(0, 120)
      .map((p) => {
        const upHtml = p.up6.length
          ? p.up6.map((u) => `<img class="up-mini-av" src="/api/assets/avatar/${u.charId}" onerror="this.style.visibility='hidden'" /><span>${u.name}</span>`).join("")
          : p.up6NamesHint
          ? `<span style="color:var(--ink-dim);font-size:11.5px">UP: ${p.up6NamesHint}</span>`
          : `<span style="color:var(--ink-dim);font-size:11.5px">未配置 UP</span>`;
        const u6Enc = encodeURIComponent(JSON.stringify(p.up6));
        const u5Enc = encodeURIComponent(JSON.stringify(p.up5));
        return `<div class="world-row ${p.isOpenNow ? "open-now" : ""}">
          <div class="world-row-main">
            <div class="world-row-title">${p.displayName || p.name} ${p.enName ? `<small style="color:var(--ink-dim);font-weight:400">${p.enName}</small>` : ""}</div>
            <div class="world-row-sub">${p.poolId} · ${p.ruleType} · ${p.year || "-"} ${p.isOpenNow ? '<span class="stamp owned">当前开放</span>' : ""}</div>
            <div class="world-row-ups">${upHtml}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0">
            <button class="rl-btn rl-btn-xs rl-btn-line" onclick="editPoolUp('${p.poolId}', '${u6Enc}', '${u5Enc}', ${p.up6Percent})">编辑 UP</button>
            ${p.openTime > 0 ? `<button class="rl-btn rl-btn-xs rl-btn-cobalt" onclick="applyFaketime(${p.openTime + 60}, '${p.name.replace(/'/g, "\\'")}')">开启此池</button>` : ""}
          </div>
        </div>`;
      })
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadWorldActs() {
  if (!state.serverReady) return;
  const q = encodeURIComponent(document.getElementById("act-search").value);
  const at = encodeURIComponent(document.getElementById("act-type").value);
  try {
    const data = await api(`/api/gm/catalog/activities?q=${q}&act_type=${at}`);
    if (!state.worldFiltersLoaded) {
      document.getElementById("act-type").innerHTML = `<option value="">全部活动类型</option>` + data.types.map((t) => `<option value="${t}">${t}</option>`).join("");
      state.worldFiltersLoaded = true;
    }
    document.getElementById("world-acts-list").innerHTML = data.activities
      .slice(0, 150)
      .map(
        (a) => `<div class="world-row ${a.isOpenNow ? "open-now" : ""}">
          <div class="world-row-main">
            <div class="world-row-title">${a.name}</div>
            <div class="world-row-sub">${a.id} · ${a.type} · ${a.year} ${a.isOpenNow ? '<span class="stamp owned">当前开放</span>' : ""}</div>
          </div>
          <button class="rl-btn rl-btn-xs rl-btn-cobalt" onclick="applyFaketime(${a.startTime + 60}, '${a.name.replace(/'/g, "\\'")}')">开启此活动</button>
        </div>`
      )
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

async function loadWorld() {
  if (!state.serverReady) return;
  await ensureUpOpCache();
  renderUpChips(6);
  renderUpChips(5);
  renderUpPicker(6);
  renderUpPicker(5);
  await loadWorldStatus();
  if (state.worldMode === "versions") await loadWorldVersions();
  else if (state.worldMode === "pools") await loadWorldPools();
  else await loadWorldActs();
}

renderCurrencyInputs(null);
bindEvents();
updateClock();
refreshSystemStatus();
refreshLogs();
setInterval(updateClock, 1000);
setInterval(refreshSystemStatus, 2500);
setInterval(refreshLogs, 1200);
