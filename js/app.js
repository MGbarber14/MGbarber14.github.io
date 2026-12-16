/* MGbarber — cliente */
(function () {
  "use strict";

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, storageKey: "mgbarber-client-auth", autoRefreshToken: true },
  });

  let session = null;
  let profile = null;
  let services = [];
  let selectedService = null;
  let selectedDay = null; // Date
  let selectedSlot = null;
  let weekOffset = 0; // 0 current, 1 next
  let scheduleCache = {}; // weekStartStr -> days config
  let busyStarts = new Set();
  let authMode = "login";
  let chatApptId = null;
  let chatChannel = null;
  let carIndex = 0;
  let carTimer = null;
  let gallery = [];

  const $ = (id) => document.getElementById(id);

  function capitalizeWord(s) {
    const t = String(s || "").trim().replace(/\s+/g, " ");
    if (!t) return "";
    return t.split(" ").map((w) => {
      if (!w) return "";
      return w.charAt(0).toLocaleUpperCase("es-AR") + w.slice(1).toLocaleLowerCase("es-AR");
    }).join(" ");
  }

  const toast = (msg) => {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2800);
  };
  const pad = (n) => String(n).padStart(2, "0");
  const formatMoney = (n) =>
    new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n || 0);
  const escapeHtml = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function statusLabel(s) {
    return (
      {
        pendiente: "Pendiente",
        confirmado: "Confirmado",
        rechazado: "Rechazado",
        finalizado_pagado: "Pagado",
        no_se_presento: "No vino",
        no_pago: "No pagó",
        cancelado: "Cancelado",
      }[s] || s
    );
  }

  /** Monday 00:00 local of the week containing d */
  function mondayOf(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = x.getDay(); // 0 Sun
    const diff = day === 0 ? -6 : 1 - day;
    x.setDate(x.getDate() + diff);
    return x;
  }
  function weekStartKey(d) {
    const m = mondayOf(d);
    return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
  }
  function defaultDayConfig(dow) {
    // dow: 0 Sun .. 6 Sat from Date.getDay()
    const ranges = (WEEKLY_HOURS && WEEKLY_HOURS[dow]) || [];
    return { enabled: ranges.length > 0, hours: ranges };
  }
  function defaultWeekDays() {
    const days = {};
    for (let dow = 0; dow <= 6; dow++) days[String(dow)] = defaultDayConfig(dow);
    return days;
  }

  function clearScheduleCache() {
    scheduleCache = {};
  }

  async function loadWeekSchedule(weekStartDate, force) {
    const key = weekStartKey(weekStartDate);
    if (!force && scheduleCache[key]) return scheduleCache[key];
    const { data } = await client.from("schedule_weeks").select("*").eq("week_start", key).maybeSingle();
    const days = data?.days && typeof data.days === "object" ? { ...data.days } : defaultWeekDays();
    for (let dow = 0; dow <= 6; dow++) {
      const k = String(dow);
      if (!days[k]) days[k] = defaultDayConfig(dow);
      // Día abierto sin horas → no se puede elegir (evita domingo "fantasma")
      if (days[k].enabled && (!days[k].hours || !days[k].hours.length)) {
        days[k].enabled = false;
      }
    }
    scheduleCache[key] = days;
    return days;
  }


  // --- Gallery + services home ---
  async function loadGallery() {
    try {
      const { data } = await client
        .from("gallery")
        .select("*")
        .eq("active", true)
        .order("sort_order")
        .order("created_at", { ascending: false })
        .limit(12);
      gallery = data || [];
    } catch {
      gallery = [];
    }
    renderGallery();
  }

  
  
  let marqueeRaf = null;
  let marqueeX = 0;
  let marqueePaused = false;
  let marqueeDragging = false;
  let marqueeSpeed = 0.85; // ~50px/s — fluido

  function stopMarquee() {
    if (marqueeRaf) {
      cancelAnimationFrame(marqueeRaf);
      marqueeRaf = null;
    }
  }

  function startMarquee(track) {
    stopMarquee();
    if (marqueeX === 0) track.style.transform = "translate3d(0,0,0)";

    const tick = () => {
      if (!track.isConnected) {
        stopMarquee();
        return;
      }
      if (!marqueePaused && !marqueeDragging) {
        marqueeX -= marqueeSpeed;
        const half = track.scrollWidth / 2;
        if (half > 0 && Math.abs(marqueeX) >= half) {
          marqueeX += half;
        }
        track.style.transform = `translate3d(${marqueeX}px,0,0)`;
      }
      marqueeRaf = requestAnimationFrame(tick);
    };
    marqueeRaf = requestAnimationFrame(tick);
  }

  function bindMarqueeDrag(wrap, track) {
    if (!wrap || !track || wrap.dataset.dragBound === "1") return;
    wrap.dataset.dragBound = "1";
    let startX = 0;
    let origin = 0;
    let moved = 0;
    let pointerId = null;

    const onDown = (e) => {
      if (e.button != null && e.button !== 0) return;
      marqueeDragging = true;
      marqueePaused = true;
      startX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
      origin = marqueeX;
      moved = 0;
      pointerId = e.pointerId;
      try { wrap.setPointerCapture(pointerId); } catch (_) {}
    };
    const onMove = (e) => {
      if (!marqueeDragging) return;
      const x = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
      const dx = x - startX;
      moved = Math.abs(dx);
      marqueeX = origin + dx;
      const half = track.scrollWidth / 2;
      if (half > 0) {
        while (marqueeX > 0) marqueeX -= half;
        while (Math.abs(marqueeX) >= half) marqueeX += half;
      }
      track.style.transform = `translate3d(${marqueeX}px,0,0)`;
    };
    const onUp = () => {
      if (!marqueeDragging) return;
      marqueeDragging = false;
      setTimeout(() => { marqueePaused = false; }, 80);
      pointerId = null;
    };
    wrap.addEventListener("pointerdown", onDown, { passive: true });
    wrap.addEventListener("pointermove", onMove, { passive: true });
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onUp);
    // Evitar que un drag se interprete como click en la foto
    wrap.addEventListener("click", (e) => {
      if (moved > 10) {
        e.preventDefault();
        e.stopPropagation();
        moved = 0;
      }
    }, true);
  }

  function renderGallery() {
    const track = $("carouselTrack");
    const empty = $("galEmpty");
    const wrap = $("carousel");
    stopMarquee();
    if (carTimer) {
      clearInterval(carTimer);
      carTimer = null;
    }
    if (!gallery.length) {
      if (track) track.innerHTML = "";
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;
    if (!track) return;

    // Duplicar set completo para loop infinito suave
    const items = [...gallery, ...gallery];
    if (gallery.length < 4) {
      items.push(...gallery, ...gallery);
    }

    track.innerHTML = items
      .map(
        (g) => `
      <button type="button" class="marquee-item" data-url="${escapeHtml(g.image_url)}">
        <img src="${escapeHtml(g.image_url)}" alt="${escapeHtml(g.title || "Corte")}" draggable="false" />
      </button>`
      )
      .join("");

    track.querySelectorAll(".marquee-item").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (marqueeDragging) return;
        $("lbImg").src = el.dataset.url;
        $("lightbox").classList.add("open");
      });
    });

    if (wrap) {
      wrap.onmouseenter = () => { if (!marqueeDragging) marqueePaused = true; };
      wrap.onmouseleave = () => { if (!marqueeDragging) marqueePaused = false; };
      bindMarqueeDrag(wrap, track);
    }

    requestAnimationFrame(() => startMarquee(track));
  }


  function updateCarousel() {}
  function goCarousel() {}
  function startCarousel() {}


  function renderHomeServices() {
    const box = $("homeServices");
    if (!box) return;
    if (!services.length) {
      box.innerHTML = `<div class="empty">Sin servicios</div>`;
      return;
    }
    box.innerHTML = services
      .map(
        (s) => `
      <article class="svc-card" data-id="${s.id}" role="button" tabindex="0">
        <h3>${escapeHtml(s.name)}</h3>
        <div class="price">${profile?.loyalty_free_available && isRewardService(s) ? '<span style="color:#86efac">Gratis</span>' : formatMoney(s.price)}</div>
        <p class="desc">${escapeHtml(s.description || s.price_note || "")}</p>
        <span class="svc-cta">Sacar turno →</span>
      </article>`
      )
      .join("");
    box.querySelectorAll(".svc-card").forEach((el) => {
      const pick = () => {
        selectedService = services.find((x) => String(x.id) === el.dataset.id) || services[0];
        openBook();
      };
      el.addEventListener("click", pick);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter") pick(); });
    });
  }

  // --- Auth ---
  function openAuth(mode) {
    authMode = mode || "login";
    $("authTitle").textContent = authMode === "login" ? "Ingresar" : "Crear cuenta";
    $("authLoginFields").classList.toggle("hidden", authMode !== "login");
    $("authRegisterFields").classList.toggle("hidden", authMode === "login");
    $("authSubmit").textContent = authMode === "login" ? "Ingresar" : "Crear cuenta";
    $("authToggle").textContent = authMode === "login" ? "Crear cuenta" : "Ya tengo cuenta";
    $("authError").classList.remove("show");
    $("authModal").classList.add("open");
  }
  function closeAuth() {
    $("authModal").classList.remove("open");
  }
  function updateAuthButton() {
    const btn = $("btnAuth");
    if (session && profile?.nombre) btn.textContent = profile.nombre.split(" ")[0];
    else if (session) btn.textContent = "Mi cuenta";
    else btn.textContent = "Ingresar";
  }
  async function loadProfile() {
    if (!session) {
      profile = null;
      renderLoyaltyCard();
      return;
    }
    const { data } = await client.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
    profile = data;
    renderLoyaltyCard();
  }

  function isRewardService(s) {
    if (!s) return false;
    if (s.is_loyalty_reward) return true;
    const n = (s.name || "").toLowerCase();
    return n.includes("local") || (n.includes("corte") && !n.includes("domicilio") && !n.includes("emilia") && !n.includes("nicol"));
  }

  function effectivePrice(s) {
    if (!s) return 0;
    if (profile?.loyalty_free_available && isRewardService(s)) return 0;
    return Number(s.price) || 0;
  }

  function renderLoyaltyCard() {
    const section = $("tarjeta");
    const card = $("loyaltyCard");
    if (!section || !card) return;
    if (!session || !profile) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    const stamps = Math.min(6, Math.max(0, Number(profile.loyalty_stamps) || 0));
    const free = !!profile.loyalty_free_available;
    const unseen = Math.max(0, Number(profile.loyalty_unseen) || 0);
    const nombre = [profile.nombre, profile.apellido].filter(Boolean).join(" ") || profile.nombre || "Cliente";

    if ($("loyaltyName")) $("loyaltyName").textContent = nombre;
    if ($("loyaltyBadge")) $("loyaltyBadge").textContent = free ? "★ GRATIS" : stamps + " / 6";
    card.classList.toggle("is-reward", free);

    const prog = $("loyaltyProgress");
    if (prog) {
      const pct = free ? 100 : Math.round((stamps / 6) * 100);
      prog.style.width = pct + "%";
    }

    const box = $("loyaltyStamps");
    if (box) {
      const startFilled = Math.max(0, stamps - unseen);
      box.innerHTML = Array.from({ length: 6 }, (_, i) => {
        const filled = i < stamps;
        const shouldPop = filled && i >= startFilled;
        return `<div class="loyalty-stamp ${filled ? "filled" : ""} ${shouldPop ? "pop" : ""}" data-i="${i}"><span>${filled ? "✓" : i + 1}</span></div>`;
      }).join("");
    }

    const chip = $("loyaltyChip");
    if (chip) {
      chip.textContent = free ? "Premio listo" : stamps + " de 6 sellos";
      chip.classList.toggle("is-reward", free);
    }

    if ($("loyaltyMsg")) {
      if (free) {
        $("loyaltyMsg").textContent = "¡Tenés un corte en local gratis! Elegilo al sacar turno.";
      } else if (stamps === 0) {
        $("loyaltyMsg").textContent = "Cada corte pagado suma un sello. Al llegar a 6, el siguiente corte en local es gratis.";
      } else {
        $("loyaltyMsg").textContent =
          "Te faltan " + (6 - stamps) + " sello" + (6 - stamps === 1 ? "" : "s") + " para un corte en local gratis.";
      }
    }

    if (unseen > 0 || (free && Number(profile.loyalty_unseen) > 0)) {
      setTimeout(() => clearUnseenStamps(), 1100);
    }
  }


  function applySiteSettings(row) {
    if (!row) return;
    const set = (id, val) => {
      const el = $(id);
      if (el && val != null && val !== "") el.textContent = val;
    };
    set("infoTitle", row.section_title);
    set("infoSubtitle", row.section_subtitle);
    set("step1Title", row.step1_title);
    set("step1Text", row.step1_text);
    set("step2Title", row.step2_title);
    set("step2Text", row.step2_text);
    set("step3Title", row.step3_title);
    set("step3Text", row.step3_text);
    set("hoursWeekdayLabel", row.hours_weekday_label);
    set("hoursWeekdayValue", row.hours_weekday_value);
    set("hoursSaturdayLabel", row.hours_saturday_label);
    set("hoursSaturdayValue", row.hours_saturday_value);
    set("whatsappLabel", row.whatsapp_label);
    set("brandSubtitle", row.brand_subtitle);

    const num = String(row.whatsapp_number || "").replace(/\D/g, "") || (typeof WHATSAPP_NUMBER !== "undefined" ? WHATSAPP_NUMBER : "5493364540945");
    const display = row.whatsapp_display || num;
    const waHref = "https://wa.me/" + num;
    ["whatsappLink", "footerWa"].forEach((id) => {
      const a = $(id);
      if (!a) return;
      a.href = waHref;
      a.textContent = display;
    });
  }

  async function loadSiteSettings() {
    try {
      const { data } = await client.from("site_settings").select("*").eq("id", 1).maybeSingle();
      if (data) applySiteSettings(data);
    } catch (_) {}
  }

  async function loadPublicStats() {
    try {
      const [{ count: cuts }, { count: clients }] = await Promise.all([
        client
          .from("appointments")
          .select("id", { count: "exact", head: true })
          .in("status", ["finalizado_pagado", "no_pago"]),
        client.from("profiles").select("id", { count: "exact", head: true }).eq("role", "client"),
      ]);
      const cutsN = cuts || 0;
      const clientsN = clients || 0;
      if ($("psCuts")) $("psCuts").textContent = cutsN >= 10 ? "+" + cutsN : String(cutsN);
      if ($("psClients")) $("psClients").textContent = String(clientsN);
    } catch (_) {
      if ($("psCuts")) $("psCuts").textContent = "—";
      if ($("psClients")) $("psClients").textContent = "—";
    }
  }

  async function clearUnseenStamps() {
    if (!session || !profile) return;
    if (!profile.loyalty_unseen) return;
    const { error } = await client
      .from("profiles")
      .update({ loyalty_unseen: 0 })
      .eq("id", session.user.id);
    if (!error) {
      profile.loyalty_unseen = 0;
    }
  }

  async function handleAuthSubmit() {
    const err = $("authError");
    err.classList.remove("show");
    try {
      if (authMode === "login") {
        const email = $("authEmail").value.trim().toLowerCase();
        const password = $("authPassword").value; // no trim interno; sí bordes
        const pass = password.trim();
        if (!email || !pass) throw new Error("Completá email y contraseña");
        const { error } = await client.auth.signInWithPassword({ email, password: pass });
        if (error) {
          const msg = (error.message || "").toLowerCase();
          if (msg.includes("invalid") || msg.includes("credentials")) {
            throw new Error("Email o contraseña incorrectos. Revisá mayúsculas, espacios y que sea la misma cuenta con la que te registraste.");
          }
          throw error;
        }
        toast("Sesión iniciada");
      } else {
        const nombre = capitalizeWord($("authNombre").value);
        const apellido = capitalizeWord($("authApellido")?.value || "");
        const telefono = $("authTelefono").value.trim();
        const email = $("authEmailReg").value.trim().toLowerCase();
        const pass = $("authPasswordReg").value.trim();
        if (!nombre || !apellido || !telefono || !email || pass.length < 6) throw new Error("Completá nombre, apellido, teléfono, email y contraseña (mín. 6 caracteres)");
        const { data, error } = await client.auth.signUp({
          email,
          password: pass,
          options: { data: { nombre, apellido, telefono } },
        });
        if (error) throw error;
        if (data?.user?.id) {
          await client.from("profiles").upsert({
            id: data.user.id,
            email,
            nombre,
            apellido,
            telefono,
            role: "client",
          }, { onConflict: "id" });
        }
        if (data.user && !data.session) toast("Revisá el email o desactivá confirmación en Supabase");
        else toast("Cuenta creada");
      }
      closeAuth();
    } catch (e) {
      err.textContent = e.message || "Error";
      err.classList.add("show");
    }
  }


  function updateBookProgress() {
    const bars = $("bookProgress")?.querySelectorAll("span");
    if (!bars) return;
    const step = selectedService ? (selectedDay ? (selectedSlot ? 4 : 3) : 2) : 1;
    bars.forEach((b, i) => b.classList.toggle("on", i < step));
  }

  // --- Services ---
  async function loadServices() {
    const { data } = await client.from("services").select("*").eq("active", true).order("sort_order");
    services = data || [];
    renderSvcPick();
    renderHomeServices();
  }
  function renderSvcPick() {
    const box = $("svcPick");
    if (!services.length) {
      box.innerHTML = `<div class="empty">Sin servicios</div>`;
      return;
    }
    if (!selectedService) selectedService = services[0];
    box.innerHTML = services
      .map(
        (s) => `
      <button type="button" class="svc-opt ${selectedService?.id === s.id ? "on" : ""}" data-id="${s.id}">
        <div><div class="n">${escapeHtml(s.name)}</div><div class="d">${escapeHtml(s.description || s.price_note || "")}</div></div>
        <div class="p">${formatMoney(s.price)}</div>
      </button>`
      )
      .join("");
    box.querySelectorAll(".svc-opt").forEach((el) => {
      el.addEventListener("click", () => {
        selectedService = services.find((x) => String(x.id) === el.dataset.id);
        renderSvcPick();
        updateBookProgress();
      });
    });
  }

  // --- Week / day / slots ---
  async function renderDayGrid() {
    const base = new Date();
    const monday = mondayOf(base);
    monday.setDate(monday.getDate() + weekOffset * 7);
    const daysCfg = await loadWeekSchedule(monday);
    const weekEnd = new Date(monday); weekEnd.setDate(monday.getDate() + 7);
    const { data: weekBusy } = await client
      .from("appointments")
      .select("starts_at, status")
      .gte("starts_at", monday.toISOString())
      .lt("starts_at", weekEnd.toISOString())
      .in("status", ["pendiente", "confirmado"]);
    const busyByDay = {};
    (weekBusy || []).forEach((r) => {
      const d = new Date(r.starts_at);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      busyByDay[key] = (busyByDay[key] || 0) + 1;
    });
    const grid = $("dayGrid");
    const now = new Date();
    const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const labels = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
    // render Mon..Sun order
    const order = [1, 2, 3, 4, 5, 6, 0];
    grid.innerHTML = order
      .map((dow) => {
        const d = new Date(monday);
        const add = dow === 0 ? 6 : dow - 1;
        d.setDate(monday.getDate() + add);
        const cfg = daysCfg[String(dow)] || defaultDayConfig(dow);
        const past = d < today0;
        const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        const ranges = cfg.hours || [];
        let slotCount = 0;
        ranges.forEach((pair) => { for (let h = pair[0]; h < pair[1]; h++) slotCount++; });
        const taken = busyByDay[dayKey] || 0;
        const full = cfg.enabled && slotCount > 0 && taken >= slotCount;
        const disabled = past || !cfg.enabled || full;
        const isSel =
          selectedDay &&
          selectedDay.getFullYear() === d.getFullYear() &&
          selectedDay.getMonth() === d.getMonth() &&
          selectedDay.getDate() === d.getDate();
        const hint = full ? "Lleno" : (!cfg.enabled ? "" : "");
        return `<button type="button" class="day-cell ${isSel ? "on" : ""} ${disabled ? "disabled" : ""} ${full ? "full" : ""}" title="${full ? "Sin horarios libres" : (!cfg.enabled ? "Cerrado" : "")}" data-y="${d.getFullYear()}" data-m="${d.getMonth()}" data-d="${d.getDate()}" data-dow="${dow}" ${disabled ? "disabled" : ""}>
          <span class="wd">${labels[dow]}</span>
          <strong>${d.getDate()}</strong>
          ${hint ? `<span class="day-hint">${hint}</span>` : ""}
        </button>`;
      })
      .join("");
    grid.querySelectorAll(".day-cell:not(:disabled)").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedDay = new Date(Number(btn.dataset.y), Number(btn.dataset.m), Number(btn.dataset.d));
        selectedSlot = null;
        renderDayGrid();
        loadBusyAndRenderSlots();
        updateBookProgress();
      });
    });
  }

  function slotsForSelectedDay(daysCfg) {
    if (!selectedDay) return [];
    const dow = selectedDay.getDay();
    const cfg = daysCfg[String(dow)] || defaultDayConfig(dow);
    if (!cfg.enabled) return [];
    const ranges = cfg.hours || [];
    const list = [];
    ranges.forEach((pair) => {
      const startH = pair[0];
      const endH = pair[1];
      for (let h = startH; h < endH; h++) {
        const start = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate(), h, 0, 0, 0);
        const end = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate(), h + 1, 0, 0, 0);
        list.push({ start, end });
      }
    });
    return list;
  }

  async function loadBusyAndRenderSlots() {
    const grid = $("slotGrid");
    if (!selectedDay) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">Elegí un día</div>`;
      return;
    }
    const monday = mondayOf(selectedDay);
    const daysCfg = await loadWeekSchedule(monday);
    const dayStart = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate());
    const dayEnd = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate() + 1);
    const { data } = await client
      .from("appointments")
      .select("starts_at, status")
      .gte("starts_at", dayStart.toISOString())
      .lt("starts_at", dayEnd.toISOString())
      .in("status", ["pendiente", "confirmado"]);
    busyStarts = new Set((data || []).map((r) => new Date(r.starts_at).getTime()));
    const slots = slotsForSelectedDay(daysCfg);
    const now = Date.now();
    if (!slots.length) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">Sin horarios este día</div>`;
      return;
    }
    grid.innerHTML = slots
      .map((slot) => {
        const t = slot.start.getTime();
        const busy = busyStarts.has(t);
        const past = t <= now;
        const on = selectedSlot && selectedSlot.start.getTime() === t;
        return `<button type="button" class="slot ${on ? "on" : ""}" data-ts="${t}" ${busy || past ? "disabled" : ""}>${pad(slot.start.getHours())}:00</button>`;
      })
      .join("");
    grid.querySelectorAll(".slot:not(:disabled)").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ts = Number(btn.dataset.ts);
        selectedSlot = slots.find((s) => s.start.getTime() === ts) || null;
        loadBusyAndRenderSlots();
        updateBookProgress();
        updateBookProgress();
      });
    });
  }

  async function openBook() {
    clearScheduleCache();
    weekOffset = 0;
    selectedDay = null;
    selectedSlot = null;
    $("week0").classList.add("on");
    $("week1").classList.remove("on");
    await loadServices();
    await renderDayGrid();
    $("slotGrid").innerHTML = `<div class="empty" style="grid-column:1/-1">Elegí un día</div>`;
    $("bookError").classList.remove("show");
    $("bookModal").classList.add("open");
  }

  $("btnOpenBook")?.addEventListener("click", openBook);
  $("btnOpenBookSticky")?.addEventListener("click", openBook);
  $("lbClose")?.addEventListener("click", () => $("lightbox").classList.remove("open"));
  $("lightbox")?.addEventListener("click", (e) => {
    if (e.target.id === "lightbox") $("lightbox").classList.remove("open");
  });
  $("bookClose")?.addEventListener("click", () => $("bookModal").classList.remove("open"));
  $("week0")?.addEventListener("click", async () => {
    weekOffset = 0;
    $("week0").classList.add("on");
    $("week1").classList.remove("on");
    selectedDay = null;
    selectedSlot = null;
    await renderDayGrid();
    $("slotGrid").innerHTML = `<div class="empty" style="grid-column:1/-1">Elegí un día</div>`;
  });
  $("week1")?.addEventListener("click", async () => {
    weekOffset = 1;
    $("week1").classList.add("on");
    $("week0").classList.remove("on");
    selectedDay = null;
    selectedSlot = null;
    await renderDayGrid();
    $("slotGrid").innerHTML = `<div class="empty" style="grid-column:1/-1">Elegí un día</div>`;
  });

  async function requestAppointment() {
    const err = $("bookError");
    err.classList.remove("show");
    try {
      if (!session) {
        openAuth("login");
        throw new Error("Ingresá o creá una cuenta para pedir el turno");
      }
      if (!selectedService) throw new Error("Elegí un servicio");
      if (!selectedSlot) throw new Error("Elegí un horario libre");
      await loadProfile();
      const nombre = profile?.nombre || session.user.user_metadata?.nombre || "";
      const telefono = profile?.telefono || session.user.user_metadata?.telefono || "";
      if (!nombre || !telefono) throw new Error("Falta nombre o teléfono en tu cuenta");
      const useFree = !!(profile?.loyalty_free_available && isRewardService(selectedService));
      const payload = {
        client_id: session.user.id,
        service_id: selectedService.id,
        service_name: selectedService.name,
        service_price: useFree ? 0 : Number(selectedService.price) || 0,
        used_free_reward: useFree,
        starts_at: selectedSlot.start.toISOString(),
        ends_at: selectedSlot.end.toISOString(),
        status: "pendiente",
        client_nombre: nombre,
        client_telefono: telefono,
        notas: "",
      };
      const { error } = await client.from("appointments").insert(payload);
      if (error) throw error;
      toast("Turno pedido · pendiente de confirmación");
            selectedSlot = null;
      $("bookModal").classList.remove("open");
      $("mis-turnos").classList.remove("hidden");
      await loadMyAppointments();
      $("mis-turnos").scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      err.textContent = e.message || "No se pudo pedir el turno";
      err.classList.add("show");
    }
  }

  async function loadMyAppointments() {
    const list = $("myApptList");
    if (!session) {
      list.innerHTML = `<div class="empty">Ingresá para ver tus turnos</div>`;
      return;
    }
    const { data, error } = await client
      .from("appointments")
      .select("*")
      .eq("client_id", session.user.id)
      .order("starts_at", { ascending: false })
      .limit(5);
    if (error) {
      list.innerHTML = `<div class="empty">Error al cargar</div>`;
      return;
    }
    if (!data?.length) {
      list.innerHTML = `<div class="empty">Todavía no pediste turnos</div>`;
      return;
    }
    list.innerHTML = data
      .map((a) => {
        const start = new Date(a.starts_at);
        const when = start.toLocaleString("es-AR", {
          weekday: "short",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
        return `<article class="card">
          <div class="card-top">
            <div><h3>${escapeHtml(a.service_name)}</h3><div class="meta">${when} · ${formatMoney(a.service_price)}</div></div>
            <span class="badge badge-${a.status}">${statusLabel(a.status)}</span>
          </div>
          <div class="card-actions">
            ${
              a.status === "pendiente" || a.status === "confirmado"
                ? `<button type="button" class="btn btn-bad btn-sm btn-cancel" data-id="${a.id}">Cancelar</button>`
                : ""
            }
          </div>
        </article>`;
      })
      .join("");
    const hasActive = (data || []).some((a) => a.status === "pendiente" || a.status === "confirmado");
    if (hasActive) {
      const chatBar = document.createElement("div");
      chatBar.className = "chat-bar-top";
      chatBar.innerHTML = `<button type="button" class="btn btn-primary btn-block" id="btnOpenClientChat">Chat con el barbero</button>`;
      list.prepend(chatBar);
      $("btnOpenClientChat")?.addEventListener("click", () => openChat());
    }
    list.querySelectorAll(".btn-cancel").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!confirm("¿Cancelar este turno?")) return;
        const { error: e } = await client
          .from("appointments")
          .update({ status: "cancelado" })
          .eq("id", b.dataset.id)
          .eq("client_id", session.user.id);
        if (e) return toast(e.message);
        toast("Cancelado");
        loadMyAppointments();
      })
    );
  }

  async function openChat() {
    if (!session) return openAuth("login");
    $("chatMeta").textContent = "Chat con el barbero";
    $("chatModal").classList.add("open");
    await markMessagesReadAsClient();
    await refreshChat();
    if (chatChannel) client.removeChannel(chatChannel);
    const uid = session.user.id;
    chatChannel = client
      .channel("chat-client-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `client_id=eq.${uid}` }, async (payload) => {
        await refreshChat();
        if (payload.new && payload.new.sender_role === "barber") {
          if ($("chatModal")?.classList.contains("open")) await markMessagesReadAsClient();
          else showClientMsgAlert(payload.new.body || "Nuevo mensaje del barbero");
        }
      })
      .subscribe();
  }

  async function markMessagesReadAsClient() {
    if (!session) return;
    await client
      .from("messages")
      .update({ read_by_client: true })
      .eq("client_id", session.user.id)
      .eq("sender_role", "barber");
    hideClientMsgAlert();
  }

  function showClientMsgAlert(text) {
    let el = $("clientMsgAlert");
    if (!el) {
      el = document.createElement("div");
      el.id = "clientMsgAlert";
      el.className = "msg-alert client-msg-alert";
      el.innerHTML = `
        <strong>💬 Mensaje del barbero</strong>
        <span></span>
        <button type="button" class="btn btn-primary btn-block" id="clientMsgAlertBtn">Abrir chat</button>`;
      document.body.appendChild(el);
      el.querySelector("#clientMsgAlertBtn")?.addEventListener("click", () => {
        hideClientMsgAlert();
        openChat();
        $("mis-turnos")?.classList.remove("hidden");
      });
    }
    const span = el.querySelector("span");
    if (span) span.textContent = text;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 12000);
  }

  function hideClientMsgAlert() {
    $("clientMsgAlert")?.classList.remove("show");
  }

  function subscribeClientInbox() {
    if (!session) return;
    const uid = session.user.id;
    client
      .channel("client-inbox-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `client_id=eq.${uid}` }, (payload) => {
        const m = payload.new;
        if (!m || m.sender_role !== "barber") return;
        if ($("chatModal")?.classList.contains("open")) {
          refreshChat();
          markMessagesReadAsClient();
        } else {
          showClientMsgAlert(m.body || "Te escribió el barbero");
        }
      })
      .subscribe();
  }
  async function refreshChat() {
    if (!session) return;
    const uid = session.user.id;
    const { data } = await client.from("messages").select("*").eq("client_id", uid).order("created_at");
    const box = $("chatMessages");
    box.innerHTML = (data || [])
      .map((m) => {
        const mine = m.sender_id === uid;
        const t = new Date(m.created_at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        return `<div class="bubble ${mine ? "me" : "them"}">${escapeHtml(m.body)}<time>${t}</time></div>`;
      })
      .join("");
    box.scrollTop = box.scrollHeight;
  }
  async function sendChat() {
    const body = $("chatInput").value.trim();
    if (!body || !session) return;
    const { error } = await client.from("messages").insert({
      client_id: session.user.id,
      appointment_id: null,
      sender_id: session.user.id,
      sender_role: "client",
      body,
      read_by_client: true,
      read_by_barber: false,
    });
    if (error) return toast(error.message);
    $("chatInput").value = "";
    refreshChat();
  }

  // listeners
  $("btnAuth")?.addEventListener("click", () => {
    if (session) {
      $("mis-turnos").classList.remove("hidden");
      $("mis-turnos").scrollIntoView({ behavior: "smooth" });
      loadMyAppointments();
      return;
    }
    openAuth("login");
  });
  $("authClose")?.addEventListener("click", closeAuth);
  $("authToggle")?.addEventListener("click", () => openAuth(authMode === "login" ? "register" : "login"));
  $("authSubmit")?.addEventListener("click", handleAuthSubmit);
  $("btnRequestAppt")?.addEventListener("click", requestAppointment);
  $("btnMyAppts")?.addEventListener("click", () => {
    $("mis-turnos").classList.remove("hidden");
    $("mis-turnos").scrollIntoView({ behavior: "smooth" });
    loadMyAppointments();
  });
  $("chatClose")?.addEventListener("click", () => {
    $("chatModal").classList.remove("open");
    if (chatChannel) client.removeChannel(chatChannel);
  });
  $("chatSend")?.addEventListener("click", sendChat);
  $("chatInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendChat();
  });

  client.auth.onAuthStateChange(async (_e, s) => {
    session = s;
    await loadProfile();
    updateAuthButton();
    if (session) loadMyAppointments();
  });

  loadGallery();
  loadPublicStats();
  loadSiteSettings();

  // Tiempo real: servicios, galería, perfil, sitio y contadores
  client
    .channel("public-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "services" }, () => {
      loadServices();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "gallery" }, () => {
      loadGallery();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "schedule_weeks" }, () => {
      clearScheduleCache();
      if ($("bookModal")?.classList.contains("open")) {
        if (typeof renderDayGrid === "function") renderDayGrid();
        if (typeof loadBusyAndRenderSlots === "function") loadBusyAndRenderSlots();
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "site_settings" }, (payload) => {
      if (payload.new) applySiteSettings(payload.new);
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, (payload) => {
      if (session && payload.new && payload.new.id === session.user.id) {
        profile = { ...profile, ...payload.new };
        renderLoyaltyCard();
        renderHomeServices();
      }
      loadPublicStats();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "appointments" }, () => {
      loadPublicStats();
    })
    .subscribe();

  loadServices();
  client.auth.getSession().then(async ({ data }) => {
    session = data.session;
    await loadProfile();
    updateAuthButton();
    if (session) loadMyAppointments();
  });
})();
