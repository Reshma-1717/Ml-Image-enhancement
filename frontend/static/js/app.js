/* ==========================================================
   app.js — Batch, History, Profile, Admin & App Bootstrap
   ========================================================== */
(function () {
  "use strict";

  const Lumina = window.Lumina;
  const {
    $, qsa, state, store, saveStore, addLog, toast, setLoading,
    formatBytes, escapeHtml, uid, defaultParams,
    loadImageEl, renderCanvasPipeline, renderAppChrome, switchView,
  } = Lumina;

  // ---------- Batch Processing ----------
  function loadBatches() {
    $("batch-list").innerHTML = store.batches.length
      ? store.batches.map((b) => `
        <div class="batch-item">
          <div><strong>${escapeHtml(b.name)}</strong><small>${b.completed_count}/${b.total_count} done · ${b.total_ms} ms · ${new Date(b.created_at).toLocaleString()}</small></div>
          <span class="status-pill status-ok">done</span>
        </div>`).join("")
      : `<div class="empty-state">No batch jobs yet.</div>`;
  }

  function initBatch() {
    $("batch-denoise").addEventListener("input", (e) => { $("val-batch-denoise").textContent = e.target.value; });
    $("batch-sharpen").addEventListener("input", (e) => { $("val-batch-sharpen").textContent = e.target.value; });
    $("batch-files-input").addEventListener("change", (e) => {
      const c = e.target.files.length;
      $("batch-files-summary").textContent = c ? `${c} image(s) selected` : "No files selected yet";
    });
    $("refresh-batches-btn").addEventListener("click", loadBatches);

    $("batch-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const files = Array.from($("batch-files-input").files || []);
      if (!files.length) return toast("Select at least one image.", "error");
      if (files.length > store.settings.max_batch_size) return toast(`Max batch size is ${store.settings.max_batch_size}.`, "error");
      const fmt = $("batch-format").value;
      const quality = Number($("batch-quality").value) / 100;
      const mime = fmt === "jpg" || fmt === "jpeg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png";
      const recipe = {
        ...defaultParams(),
        ai_enhance: $("batch-ai").checked, remove_bg: $("batch-bg").checked,
        upscale_factor: Number($("batch-upscale").value), filter_name: $("batch-filter").value,
        denoise: Number($("batch-denoise").value), sharpen: Number($("batch-sharpen").value),
      };

      setLoading(true, `Processing ${files.length} image(s)...`);
      const t0 = performance.now();
      let done = 0;
      for (const file of files) {
        try {
          const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
          const el = await loadImageEl(url);
          const sc = document.createElement("canvas");
          sc.width = el.naturalWidth; sc.height = el.naturalHeight;
          sc.getContext("2d").drawImage(el, 0, 0);
          const { canvas } = renderCanvasPipeline(sc, recipe);
          await new Promise((res) => canvas.toBlob((blob) => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `${file.name.replace(/\.[^.]+$/, "")}_enhanced.${fmt}`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1500);
            res();
          }, mime, quality));
          done++;
        } catch {}
      }
      const totalMs = Math.round(performance.now() - t0);
      setLoading(false);
      const batch = {
        id: uid("bat"), name: $("batch-name").value || "Batch Enhancement",
        completed_count: done, total_count: files.length, total_ms: totalMs,
        created_at: new Date().toISOString(),
      };
      store.batches.unshift(batch);
      addLog("batch_process", "success", totalMs, { completed: done, total: files.length });
      $("batch-latest-result").classList.remove("hidden");
      $("batch-latest-result").innerHTML = `<strong>${escapeHtml(batch.name)}</strong> — ${done}/${files.length} downloaded in ${totalMs} ms`;
      $("batch-files-input").value = "";
      $("batch-files-summary").textContent = "No files selected yet";
      toast(`Batch finished: ${done} image(s) enhanced & downloaded!`, "success");
      loadBatches();
    });
  }

  // ---------- Image History ----------
  function loadHistory() {
    const q = $("history-search").value.trim().toLowerCase();
    const src = $("history-filter").value;
    const items = store.history.filter((i) => i.user_id === state.user.id && (!q || i.original_filename.toLowerCase().includes(q)) && (!src || i.source_type === src));
    const grid = $("history-grid");
    if (!items.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No photos in history yet. Edit a photo to save it automatically.</div>`;
      return;
    }
    grid.innerHTML = items.map((img) => `
      <article class="history-card">
        <div class="history-thumb checkerboard"><img src="${img.thumb_url}" alt="${escapeHtml(img.original_filename)}" /></div>
        <div class="history-body">
          <div class="history-title">${escapeHtml(img.original_filename)}</div>
          <div class="history-meta">${img.enhanced_width}×${img.enhanced_height} · ${formatBytes(img.enhanced_size)} · ${img.source_type}</div>
          <div class="history-meta">Edited ${img.enhanced_count}× · ${new Date(img.updated_at).toLocaleString()}</div>
          <div class="history-actions">
            <button type="button" class="btn btn-primary btn-sm btn-pill" data-open-id="${img.id}">Open</button>
            <a class="btn btn-secondary btn-sm btn-pill" href="${img.enhanced_url}" download="${escapeHtml(img.original_filename)}">Download</a>
            <button type="button" class="btn btn-danger btn-sm btn-pill" data-del-id="${img.id}">Delete</button>
          </div>
        </div>
      </article>`).join("");
    grid.querySelectorAll("[data-open-id]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const item = items.find((i) => i.id === btn.dataset.openId);
        if (!item) return;
        await Lumina.openImageFromDataUrl(item.original_filename, item.original_url, item.source_type);
        state.params = { ...defaultParams(), ...(item.operations || {}) };
        switchView("editor");
      })
    );
    grid.querySelectorAll("[data-del-id]").forEach((btn) =>
      btn.addEventListener("click", () => {
        store.history = store.history.filter((i) => i.id !== btn.dataset.delId);
        saveStore();
        toast("Deleted from history.", "info");
        loadHistory();
      })
    );
  }

  function initHistory() {
    $("history-refresh-btn").addEventListener("click", loadHistory);
    $("history-filter").addEventListener("change", loadHistory);
    $("history-search").addEventListener("input", loadHistory);
  }

  // ---------- Profile Management ----------
  function loadProfile() {
    $("prof-name").value = state.user.full_name;
    $("prof-email").value = state.user.email;
    $("prof-bio").value = state.user.bio || "";
    $("prof-format").value = state.user.default_format || "png";
    $("prof-quality").value = state.user.default_quality || 92;
    const myImgs = store.history.filter((h) => h.user_id === state.user.id);
    const edits = myImgs.reduce((a, b) => a + (b.enhanced_count || 0), 0);
    $("profile-stats").innerHTML = `
      <div class="kpi-mini"><strong>${myImgs.length}</strong><span>Images</span></div>
      <div class="kpi-mini"><strong>${edits}</strong><span>Edits</span></div>
      <div class="kpi-mini"><strong>${store.batches.length}</strong><span>Batches</span></div>`;
  }

  function initProfile() {
    $("profile-form").addEventListener("submit", (e) => {
      e.preventDefault();
      state.user.full_name = $("prof-name").value.trim();
      state.user.bio = $("prof-bio").value.trim();
      state.user.default_format = $("prof-format").value;
      state.user.default_quality = Number($("prof-quality").value);
      const u = store.users.find((x) => x.id === state.user.id);
      if (u) Object.assign(u, state.user);
      saveStore();
      renderAppChrome();
      toast("Profile updated!", "success");
    });
    $("password-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (state.user.password !== btoa($("pw-current").value)) return toast("Current password is incorrect.", "error");
      state.user.password = btoa($("pw-new").value);
      const u = store.users.find((x) => x.id === state.user.id);
      if (u) u.password = state.user.password;
      saveStore();
      $("pw-current").value = "";
      $("pw-new").value = "";
      toast("Password updated!", "success");
    });
  }

  // ---------- Admin Dashboard ----------
  function loadAdminDashboard() {
    if (!state.user || state.user.role !== "admin") return;
    const totalEdits = store.history.reduce((a, b) => a + (b.enhanced_count || 0), 0);
    const avgMs = totalEdits ? Math.round(store.history.reduce((a, b) => a + (b.last_processing_ms || 0), 0) / Math.max(1, store.history.length)) : 0;
    $("admin-kpi-grid").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Total Users</div><div class="kpi-value">${store.users.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Active Users</div><div class="kpi-value">${store.users.filter((u) => u.is_active).length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Stored Images</div><div class="kpi-value">${store.history.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Edits</div><div class="kpi-value">${totalEdits}</div></div>
      <div class="kpi-card"><div class="kpi-label">Avg Render</div><div class="kpi-value">${avgMs} ms</div></div>
      <div class="kpi-card"><div class="kpi-label">Storage Mode</div><div class="kpi-value" style="font-size:1.05rem;">Browser Local</div></div>`;
    $("admin-users-tbody").innerHTML = store.users.map((u) => `
      <tr>
        <td><strong>${escapeHtml(u.full_name)}</strong><br/><small style="color:var(--text-muted)">${escapeHtml(u.email)}</small></td>
        <td><span class="status-pill status-role">${u.role}</span></td>
        <td>${store.history.filter((h) => h.user_id === u.id).length}</td>
        <td><span class="status-pill ${u.is_active ? "status-ok" : "status-bad"}">${u.is_active ? "active" : "suspended"}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-ghost btn-sm btn-pill" data-toggle-role="${u.id}">${u.role === "admin" ? "Set User" : "Set Admin"}</button>
          ${u.id !== state.user.id ? `<button type="button" class="btn btn-danger btn-sm btn-pill" data-toggle-active="${u.id}">${u.is_active ? "Suspend" : "Activate"}</button>` : ""}
        </td>
      </tr>`).join("");
    qsa("[data-toggle-role]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const u = store.users.find((x) => x.id === Number(btn.dataset.toggleRole));
        if (u) { u.role = u.role === "admin" ? "user" : "admin"; saveStore(); loadAdminDashboard(); }
      })
    );
    qsa("[data-toggle-active]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const u = store.users.find((x) => x.id === Number(btn.dataset.toggleActive));
        if (u) { u.is_active = !u.is_active; saveStore(); loadAdminDashboard(); }
      })
    );
    const s = store.settings;
    $("set-max-mb").value = s.max_upload_size_mb;
    $("set-max-batch").value = s.max_batch_size;
    $("set-max-upscale").value = String(s.max_upscale_factor);
    $("set-retention").value = s.history_retention_days;
    $("set-ai-enabled").checked = s.ai_enhance_enabled;
    $("set-upscale-enabled").checked = s.upscaling_enabled;
    $("set-bg-enabled").checked = s.bg_removal_enabled;
    qsa("input[name='set-fmt']").forEach((cb) => { cb.checked = s.allowed_formats.includes(cb.value); });
    $("admin-logs-tbody").innerHTML = store.logs.slice(0, 30).map((l) => `
      <tr>
        <td>${new Date(l.created_at).toLocaleTimeString()}</td>
        <td>${escapeHtml(l.user_email)}</td>
        <td><code>${escapeHtml(l.action)}</code></td>
        <td><span class="status-pill ${l.status === "failed" ? "status-bad" : "status-ok"}">${escapeHtml(l.status)}</span></td>
        <td>${l.duration_ms ? `${l.duration_ms} ms` : "—"}</td>
        <td>${escapeHtml(JSON.stringify(l.details))}</td>
      </tr>`).join("");
  }

  function initAdmin() {
    $("admin-refresh-btn").addEventListener("click", loadAdminDashboard);
    $("admin-settings-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const fmts = qsa("input[name='set-fmt']:checked").map((i) => i.value);
      if (!fmts.length) return toast("Keep at least one image format enabled.", "error");
      store.settings = {
        max_upload_size_mb: Number($("set-max-mb").value),
        max_batch_size: Number($("set-max-batch").value),
        max_upscale_factor: Number($("set-max-upscale").value),
        history_retention_days: Number($("set-retention").value),
        allowed_formats: fmts,
        ai_enhance_enabled: $("set-ai-enabled").checked,
        upscaling_enabled: $("set-upscale-enabled").checked,
        bg_removal_enabled: $("set-bg-enabled").checked,
      };
      saveStore();
      toast("Settings saved!", "success");
    });
  }

  // Expose loaders for switchView()
  Object.assign(Lumina, { loadBatches, loadHistory, loadProfile, loadAdminDashboard });

  // ---------- Bootstrap ----------
  function bootstrap() {
    qsa(".nav-link").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
    $("mobile-menu-btn").addEventListener("click", () => $("main-nav").classList.toggle("open"));

    Lumina.initAuthUI();
    Lumina.initLogin();
    Lumina.initRegister();
    Lumina.initGoogleAuth();
    Lumina.initForgotPassword();
    Lumina.initEditor();
    initBatch();
    initHistory();
    initProfile();
    initAdmin();

    if (state.user) renderAppChrome();
  }

  bootstrap();
})();
