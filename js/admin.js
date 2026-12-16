/* MGbarber - Panel barbero */
(function () {
  "use strict";

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      storageKey: "mgbarber-admin-auth",
      autoRefreshToken: true,
    },
  });

  let session = null;
  let profile = null;
  let chatClientId = null;
  let chatChannel = null;
  let unreadByClient = {}; // client_id -> count

  const $ = (id) => document.getElementById(id);
  const toast = (msg) => {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2800);
  };

  function formatMoney(n) {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
      maximumFractionDigits: 0,
    }).format(n || 0);
  }

  function statusLabel(s) {
    const map = {
      pendiente: "Pendiente",
      confirmado: "Confirmado",
      rechazado: "Rechazado",
      finalizado_pagado: "Pagado",
      no_se_presento: "No vino",
      no_pago: "No pagó",
      cancelado: "Cancelado",
    };
    return map[s] || s;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  async function isStaff() {
    if (!session) {
      const { data } = await client.auth.getSession();
      session = data.session;
    }
    if (!session?.user?.id) return false;

    const { data, error } = await client
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .maybeSingle();

    if (error) {
      console.error("profiles error:", error);
      throw new Error("Error al leer perfil: " + error.message);
    }

    profile = data;
    return !!(data && (data.role === "barber" || data.role === "admin"));
  }

  let apptsChannel = null;

  function playSoftBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.04;
      o.start();
      setTimeout(() => { o.stop(); ctx.close(); }, 160);
    } catch (_) {}
  }

  function subscribeAppointments() {
    if (apptsChannel) client.removeChannel(apptsChannel);
    apptsChannel = client
      .channel("admin-appointments")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "appointments" },
        (payload) => {
          loadAppointments();
          loadClients();
          const a = payload.new;
          if (a && a.status === "pendiente") {
            playSoftBeep();
            const name = a.client_nombre || "Cliente";
            const when = a.starts_at
              ? new Date(a.starts_at).toLocaleString("es-AR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
              : "";
            showBarberMsgToast("Nuevo turno: " + name + (when ? " · " + when : ""), a.client_id);
            toast("Nuevo turno pendiente");
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "appointments" },
        () => {
          loadAppointments();
          loadClients();
        }
      )
      .subscribe();
  }

  async function showApp() {
    $("loginScreen").classList.add("hidden");
    $("adminApp").classList.remove("hidden");
    const name = [profile?.nombre, profile?.apellido].filter(Boolean).join(" ") || profile?.nombre || profile?.email || "Barbero";
    // Nombre solo abajo a la izquierda (perfil). Arriba queda la marca MGbarber.
    if ($("sideProfileName")) $("sideProfileName").textContent = name;
    if ($("sideAvatar")) $("sideAvatar").textContent = (name.trim()[0] || "M").toUpperCase();
    await loadAppointments();
    await loadClients();
    await loadServices();
    await loadAdminGallery();
    await loadSiteSettings();
    subscribeAppointments();
  }

  function showLogin() {
    $("loginScreen").classList.remove("hidden");
    $("adminApp").classList.add("hidden");
  }

  $("loginBtn").addEventListener("click", async () => {
    const err = $("loginError");
    err.classList.remove("show");
    try {
      const email = $("loginEmail").value.trim().toLowerCase();
      const password = $("loginPassword").value.trim();
      if (!email || !password) throw new Error("Completá email y contraseña");
      const { data: authData, error } = await client.auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        const msg = (error.message || "").toLowerCase();
        if (msg.includes("invalid") || msg.includes("credentials")) {
          throw new Error("Email o contraseña incorrectos. En el celular revisá el autocompletado (espacios o mayúsculas).");
        }
        throw error;
      }

      // IMPORTANTE: guardar sesión antes de chequear el rol
      session = authData.session;
      if (!session) {
        const { data } = await client.auth.getSession();
        session = data.session;
      }

      const ok = await isStaff();
      if (!ok) {
        await client.auth.signOut();
        session = null;
        throw new Error(
          "Este usuario no es barbero/admin. Revisá que el perfil tenga role = barber y el mismo id que Auth."
        );
      }
      await showApp();
    } catch (e) {
      err.textContent = e.message;
      err.classList.add("show");
    }
  });

  $("btnProfile")?.addEventListener("click", () => {
    const name = [profile?.nombre, profile?.apellido].filter(Boolean).join(" ") || profile?.nombre || "Barbero";
    if ($("profName")) $("profName").textContent = name;
    if ($("profEmail")) $("profEmail").textContent = profile?.email || session?.user?.email || "—";
    if ($("profRole")) $("profRole").textContent = profile?.role || "—";
    if ($("sideProfileName")) $("sideProfileName").textContent = name;
    if ($("sideAvatar")) $("sideAvatar").textContent = (name.trim()[0] || "M").toUpperCase();
    $("profileSheet")?.classList.remove("hidden");
  });
  $("closeProfile")?.addEventListener("click", () => $("profileSheet")?.classList.add("hidden"));
  $("profileSheet")?.addEventListener("click", (e) => {
    if (e.target.id === "profileSheet") $("profileSheet").classList.add("hidden");
  });
  $("btnLogout").addEventListener("click", async () => {
    if (!confirm("¿Cerrar sesión del panel?")) return;
    await client.auth.signOut();
    $("profileSheet")?.classList.add("hidden");
    showLogin();
  });

  // Views (sidebar + bottom nav + more sheet)
  function showView(view) {
    const primary = ["turnos", "clientes", "cortes"];
    document.querySelectorAll(".nav-btn[data-view]").forEach((b) => {
      b.classList.toggle("on", b.dataset.view === view);
    });
    document.querySelectorAll(".bnav-btn[data-view]").forEach((b) => {
      if (b.dataset.view === "more") {
        b.classList.toggle("on", !primary.includes(view));
      } else {
        b.classList.toggle("on", b.dataset.view === view);
      }
    });
    ["turnos", "calendario", "cortes", "clientes", "servicios", "sitio", "stats"].forEach((v) => {
      const el = $("view-" + v);
      if (el) el.classList.toggle("hidden", v !== view);
    });
    if (view === "calendario") loadScheduleEditor();
    if (view === "cortes") loadAdminGallery();
    if (view === "clientes") loadClients();
    if (view === "sitio") loadSiteSettings();
    if (view === "stats") loadAppointments();
    $("moreSheet")?.classList.add("hidden");
  }

  document.querySelectorAll(".nav-btn[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.view));
  });
  document.querySelectorAll(".bnav-btn[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.view === "more") {
        $("moreSheet")?.classList.remove("hidden");
        return;
      }
      showView(btn.dataset.view);
    });
  });
  document.querySelectorAll(".more-item[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.view === "profile") {
        $("moreSheet")?.classList.add("hidden");
        $("profileSheet")?.classList.remove("hidden");
        return;
      }
      showView(btn.dataset.view);
    });
  });
  $("closeMore")?.addEventListener("click", () => $("moreSheet")?.classList.add("hidden"));
  $("moreSheet")?.addEventListener("click", (e) => {
    if (e.target.id === "moreSheet") $("moreSheet").classList.add("hidden");
  });

  
  let apptFilter = "pendiente";
  let allAppointments = [];

  $("btnRefresh").addEventListener("click", loadAppointments);

  document.getElementById("filterChips")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-filter]");
    if (!btn) return;
    apptFilter = btn.dataset.filter;
    document.querySelectorAll("#filterChips button").forEach((b) => b.classList.toggle("on", b === btn));
    renderAppointments();
  });

  async function loadAppointments() {
    const { data, error } = await client
      .from("appointments")
      .select("*")
      .order("starts_at", { ascending: false })
      .limit(150);
    if (error) {
      toast(error.message);
      return;
    }
    allAppointments = data || [];
    // auto: pendientes ya pasados se marcan visualmente como vencidos (no borra)
    renderAppointments();
  }

  function isToday(iso) {
    const d = new Date(iso);
    const n = new Date();
    return d.toDateString() === n.toDateString();
  }

  function isPast(iso) {
    return new Date(iso).getTime() < Date.now();
  }

  function renderAppointments() {
    const list = allAppointments;
    const pendientes = list.filter((a) => a.status === "pendiente").length;
    const hoy = list.filter((a) => isToday(a.starts_at) && ["pendiente", "confirmado"].includes(a.status)).length;
    const conf = list.filter((a) => a.status === "confirmado").length;
    const deuda = list.filter((a) => a.status === "no_pago").length;
    const pagados = list.filter((a) => a.status === "finalizado_pagado").length;

    const nPend = document.getElementById("nPend");
    const nHoy = document.getElementById("nHoy");
    const nConf = document.getElementById("nConf");
    const nDeuda = document.getElementById("nDeuda");
    if (nPend) nPend.textContent = pendientes;
    if (nHoy) nHoy.textContent = hoy;
    if (nConf) nConf.textContent = conf;
    if (nDeuda) nDeuda.textContent = deuda;

    const hechos = list.filter((a) => ["finalizado_pagado", "no_pago"].includes(a.status)).length;
    const recaudado = list
      .filter((a) => a.status === "finalizado_pagado")
      .reduce((s, a) => s + Number(a.service_price || 0), 0);
    $("stats").innerHTML = `
      <div class="stat"><span>Pendientes</span><strong>${pendientes}</strong></div>
      <div class="stat"><span>Hoy</span><strong>${hoy}</strong></div>
      <div class="stat"><span>Deudas</span><strong>${deuda}</strong></div>
      <div class="stat"><span>Pagados</span><strong>${pagados}</strong></div>
      <div class="stat"><span>Cortes hechos</span><strong>${hechos}</strong></div>
      <div class="stat"><span>Recaudado</span><strong>$${Math.round(recaudado).toLocaleString("es-AR")}</strong></div>`;
    renderStatsPage(list);

    let filtered = list;
    if (apptFilter === "pendiente") filtered = list.filter((a) => a.status === "pendiente");
    else if (apptFilter === "hoy") filtered = list.filter((a) => isToday(a.starts_at));
    else if (apptFilter === "confirmado") filtered = list.filter((a) => a.status === "confirmado");
    else if (apptFilter === "deuda") filtered = list.filter((a) => a.status === "no_pago");
    else if (apptFilter === "historial") filtered = list.filter((a) =>
      ["finalizado_pagado", "no_pago", "no_se_presento", "no_show", "rechazado", "cancelado"].includes(a.status)
    );
    // todos = all

    // pendientes primero si filtro todos
    if (apptFilter === "todos") {
      filtered = [...list].sort((a, b) => {
        const w = (s) => (s === "pendiente" ? 0 : s === "confirmado" ? 1 : 2);
        const dw = w(a.status) - w(b.status);
        if (dw !== 0) return dw;
        return new Date(a.starts_at) - new Date(b.starts_at);
      });
    } else if (apptFilter === "pendiente" || apptFilter === "confirmado" || apptFilter === "hoy") {
      filtered = [...filtered].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
    }

    const box = $("adminApptList");
    if (!filtered.length) {
      box.innerHTML = `<div class="empty">Nada en este filtro</div>`;
      return;
    }

    const statusLabel = {
      pendiente: "Pendiente",
      confirmado: "Confirmado",
      finalizado_pagado: "Pagado",
      no_pago: "No pagó",
      no_se_presento: "No vino",
      no_show: "No vino",
      rechazado: "Rechazado",
      cancelado: "Cancelado",
    };

    box.innerHTML = filtered
      .map((a) => {
        const start = new Date(a.starts_at);
        const tel = String(a.client_telefono || "").replace(/\D/g, "");
        let waNum = tel;
        if (waNum && !waNum.startsWith("54")) waNum = "54" + waNum.replace(/^0/, "");
        const wa = waNum ? `https://wa.me/${waNum}` : null;
        const when = start.toLocaleString("es-AR", {
          weekday: "short", day: "2-digit", month: "2-digit",
          hour: "2-digit", minute: "2-digit"
        });
        const past = isPast(a.starts_at);
        const expiredPend = a.status === "pendiente" && past;
        let actions = "";
        if (a.status === "pendiente") {
          actions = `
            <button type="button" class="btn btn-ok btn-sm" data-act="confirmado" data-id="${a.id}">Aceptar</button>
            <button type="button" class="btn btn-bad btn-sm" data-act="rechazado" data-id="${a.id}">Rechazar</button>`;
        } else if (a.status === "confirmado") {
          actions = `
            <button type="button" class="btn btn-ok btn-sm" data-act="finalizado_pagado" data-id="${a.id}">Pagado</button>
            <button type="button" class="btn btn-bad btn-sm" data-act="no_pago" data-id="${a.id}">No pagó</button>
            <button type="button" class="btn btn-ghost btn-sm" data-act="no_se_presento" data-id="${a.id}">No vino</button>`;
        } else if (a.status === "no_pago") {
          actions = `
            <button type="button" class="btn btn-ok btn-sm" data-act="finalizado_pagado" data-id="${a.id}">Ya pagó / Saldar</button>`;
        }
        actions += `
          <button type="button" class="btn btn-ghost btn-sm btn-chat" data-id="${a.id}" data-client="${a.client_id}">Chat</button>
          ${wa ? `<a class="btn btn-ghost btn-sm" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ""}`;

        return `
        <article class="admin-appt ${a.status === "pendiente" ? "is-pendiente" : ""} ${past && a.status !== "pendiente" && a.status !== "confirmado" ? "is-past" : ""}">
          <div class="admin-appt-head">
            <div>
              <h3>${escapeHtml(a.client_nombre || "Cliente")}</h3>
              <div class="when">${when}${expiredPend ? ' · <span class="badge-exp">Vencido</span>' : ""}</div>
              <div class="client-line">
                ${escapeHtml(a.service_name)} · ${formatMoney(a.service_price)}
                · ${wa ? `<a href="${wa}" target="_blank" rel="noopener">${escapeHtml(a.client_telefono)}</a>` : escapeHtml(a.client_telefono || "—")}
              </div>
            </div>
            <span class="badge st-${a.status}">${statusLabel[a.status] || a.status}</span>
          </div>
          <div class="actions">${actions}</div>
        </article>`;
      })
      .join("");

    box.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        const status = btn.dataset.act;
        const appt = (typeof allAppointments !== "undefined" ? allAppointments : []).find((a) => String(a.id) === String(id));
        const { error } = await client.from("appointments").update({ status }).eq("id", id);
        if (error) {
          toast(error.message);
          return;
        }
        if (status === "confirmado" && appt) {
          await sendConfirmChatMessage(appt);
        }
        if (status === "finalizado_pagado" && appt?.client_id) {
          await applyLoyaltyOnPaid(appt);
        }
        toast("Actualizado");
        loadAppointments();
        loadClients();
      });
    });
    box.querySelectorAll(".btn-chat").forEach((btn) => {
      btn.addEventListener("click", () => openAdminChat(btn.dataset.client));
    });
  }



  function isDomicilioService(name) {
    const n = String(name || "").toLowerCase();
    return n.includes("domicilio") || n.includes("emilia") || n.includes("nicol");
  }

  async function sendConfirmChatMessage(appt) {
    try {
      const uid = session?.user?.id;
      if (!uid || !appt?.client_id) return;
      const when = appt.starts_at
        ? new Date(appt.starts_at).toLocaleString("es-AR", {
            weekday: "long", day: "2-digit", month: "2-digit",
            hour: "2-digit", minute: "2-digit",
          })
        : "";
      const svc = appt.service_name || "Corte";
      const address =
        (typeof siteSettings !== "undefined" && siteSettings && siteSettings.barber_address) ||
        (typeof BARBER_ADDRESS !== "undefined" && BARBER_ADDRESS) ||
        "";
      const maps =
        (typeof siteSettings !== "undefined" && siteSettings && siteSettings.barber_maps_url) ||
        (typeof BARBER_MAPS_URL !== "undefined" && BARBER_MAPS_URL) ||
        "";
      let body;
      if (isDomicilioService(svc)) {
        body =
          "✅ Tu turno a domicilio quedó *confirmado*.\n" +
          "📅 " + when + "\n" +
          "✂️ " + svc + "\n\n" +
          "Pasame o confirmame la dirección por este chat si aún no lo hiciste.\n" +
          "Cualquier cambio avisame. — MGbarber";
      } else {
        body =
          "✅ Tu turno quedó *confirmado*.\n" +
          "📅 " + when + "\n" +
          "✂️ " + svc + "\n\n" +
          (address ? "📍 Te espero en:\n" + address + "\n" : "📍 Te espero en el local.\n") +
          (maps ? "\n🗺️ Cómo llegar:\n" + maps + "\n" : "") +
          "\nCualquier cosa escribime. — MGbarber";
      }
      const { error } = await client.from("messages").insert({
        client_id: appt.client_id,
        sender_id: uid,
        body,
        appointment_id: appt.id || null,
      });
      if (error) console.warn("confirm chat", error.message);
      else toast("Mensaje de confirmación enviado al chat");
    } catch (e) {
      console.warn(e);
    }
  }

  async function applyLoyaltyOnPaid(appt) {

    const clientId = appt.client_id;
    if (!clientId) return;
    const { data: prof, error } = await client
      .from("profiles")
      .select("loyalty_stamps, loyalty_free_available, loyalty_unseen, loyalty_lifetime")
      .eq("id", clientId)
      .maybeSingle();
    if (error) {
      toast("Sello: " + error.message);
      return;
    }
    if (appt.used_free_reward) {
      const { error: e2 } = await client
        .from("profiles")
        .update({
          loyalty_stamps: 0,
          loyalty_free_available: false,
          loyalty_unseen: 0,
        })
        .eq("id", clientId);
      if (e2) toast("Premio: " + e2.message);
      else toast("Corte gratis usado · tarjeta reiniciada");
      return;
    }
    let stamps = Number(prof?.loyalty_stamps) || 0;
    let free = !!prof?.loyalty_free_available;
    let unseen = Number(prof?.loyalty_unseen) || 0;
    let lifetime = Number(prof?.loyalty_lifetime) || 0;
    if (free) return;
    if (stamps < 6) {
      stamps += 1;
      unseen += 1;
      lifetime += 1;
    }
    if (stamps >= 6) {
      free = true;
      stamps = 6;
    }
    const { error: e3 } = await client
      .from("profiles")
      .update({
        loyalty_stamps: stamps,
        loyalty_free_available: free,
        loyalty_unseen: unseen,
        loyalty_lifetime: lifetime,
      })
      .eq("id", clientId);
    if (e3) toast("Sello: " + e3.message);
    else if (free) toast("¡Tarjeta completa! Premio disponible");
    else toast("Sello sumado · " + stamps + "/6");
  }

  async function adjustLoyalty(clientId, delta) {
    const { data: prof, error } = await client
      .from("profiles")
      .select("loyalty_stamps, loyalty_free_available, loyalty_unseen, loyalty_lifetime")
      .eq("id", clientId)
      .maybeSingle();
    if (error) return toast(error.message);
    let stamps = Number(prof?.loyalty_stamps) || 0;
    let free = !!prof?.loyalty_free_available;
    let unseen = Number(prof?.loyalty_unseen) || 0;
    let lifetime = Number(prof?.loyalty_lifetime) || 0;
    if (delta > 0) {
      if (free) return toast("Ya tiene premio disponible");
      if (stamps < 6) {
        stamps += 1;
        unseen += 1;
        lifetime += 1;
      }
      if (stamps >= 6) {
        free = true;
        stamps = 6;
      }
    } else {
      if (free) free = false;
      else if (stamps > 0) stamps -= 1;
      unseen = 0;
    }
    const { error: e2 } = await client
      .from("profiles")
      .update({
        loyalty_stamps: stamps,
        loyalty_free_available: free,
        loyalty_unseen: unseen,
        loyalty_lifetime: lifetime,
      })
      .eq("id", clientId);
    if (e2) toast(e2.message);
    else {
      toast(stamps + "/6" + (free ? " · GRATIS" : ""));
      loadClients();
    }
  }


  let siteSettings = {};
  const SITE_FIELDS = [
    "section_title",
    "section_subtitle",
    "step1_title",
    "step1_text",
    "step2_title",
    "step2_text",
    "step3_title",
    "step3_text",
    "hours_weekday_label",
    "hours_weekday_value",
    "hours_saturday_label",
    "hours_saturday_value",
    "whatsapp_label",
    "whatsapp_number",
    "whatsapp_display",
    "brand_subtitle",
    "barber_address",
    "barber_maps_url",
  ];

  async function loadSiteSettings() {
    const { data, error } = await client.from("site_settings").select("*").eq("id", 1).maybeSingle();
    if (error) {
      toast(error.message + " · ¿Corriste sql/site-settings.sql?");
      return;
    }
    const row = data || {};
    siteSettings = row;
    SITE_FIELDS.forEach((k) => {
      const el = $("site_" + k);
      if (el) el.value = row[k] != null ? row[k] : "";
    });
  }

  async function saveSiteSettings() {
    const payload = { id: 1, updated_at: new Date().toISOString() };
    SITE_FIELDS.forEach((k) => {
      const el = $("site_" + k);
      payload[k] = el ? el.value.trim() : "";
    });
    if (payload.whatsapp_number) {
      payload.whatsapp_number = payload.whatsapp_number.replace(/\D/g, "");
    }
    const { error } = await client.from("site_settings").upsert(payload, { onConflict: "id" });
    if (error) {
      alert("No se pudo guardar: " + error.message);
      return;
    }
    siteSettings = { ...siteSettings, ...payload };
    toast("Sitio actualizado");
  }

  $("siteSave")?.addEventListener("click", saveSiteSettings);
  $("siteSaveBottom")?.addEventListener("click", saveSiteSettings);

  function renderStatsPage(list) {
    const box = $("statsGrid");
    if (!box) return;
    const hechos = list.filter((a) => ["finalizado_pagado", "no_pago"].includes(a.status)).length;
    const pagados = list.filter((a) => a.status === "finalizado_pagado").length;
    const noPago = list.filter((a) => a.status === "no_pago").length;
    const noShow = list.filter((a) => a.status === "no_se_presento" || a.status === "no_show").length;
    const cancel = list.filter((a) => a.status === "cancelado" || a.status === "rechazado").length;
    const pend = list.filter((a) => a.status === "pendiente").length;
    const conf = list.filter((a) => a.status === "confirmado").length;
    const recaudado = list
      .filter((a) => a.status === "finalizado_pagado")
      .reduce((s, a) => s + Number(a.service_price || 0), 0);
    const deuda = list
      .filter((a) => a.status === "no_pago")
      .reduce((s, a) => s + Number(a.service_price || 0), 0);
    const clients = new Set(list.map((a) => a.client_id).filter(Boolean)).size;
    box.innerHTML = `
      <div class="stat-card big"><span>Recaudado total</span><strong>$${Math.round(recaudado).toLocaleString("es-AR")}</strong><small>Solo turnos marcados como pagados</small></div>
      <div class="stat-card"><span>Cortes realizados</span><strong>${hechos}</strong><small>Pagados + no pagó</small></div>
      <div class="stat-card"><span>Clientes con turnos</span><strong>${clients}</strong></div>
      <div class="stat-card"><span>Pagados</span><strong>${pagados}</strong></div>
      <div class="stat-card"><span>No pagó</span><strong>${noPago}</strong><small>Deuda ~ $${Math.round(deuda).toLocaleString("es-AR")}</small></div>
      <div class="stat-card"><span>No se presentó</span><strong>${noShow}</strong></div>
      <div class="stat-card"><span>Pendientes</span><strong>${pend}</strong></div>
      <div class="stat-card"><span>Confirmados</span><strong>${conf}</strong></div>
      <div class="stat-card"><span>Cancelados / rechazados</span><strong>${cancel}</strong></div>
    `;
  }

  async function loadClients() {
    const body = $("clientsBody");
    const { data: profiles, error } = await client
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      toast(error.message);
      body.innerHTML = `<div class="clients-empty">${escapeHtml(error.message)}</div>`;
      return;
    }
    const { data: appts } = await client
      .from("appointments")
      .select("client_id, service_price, status");
    const debtMap = {};
    const countMap = {};
    const doneMap = {};
    (appts || []).forEach((d) => {
      if (!d.client_id) return;
      countMap[d.client_id] = (countMap[d.client_id] || 0) + 1;
      if (d.status === "no_pago") {
        debtMap[d.client_id] = (debtMap[d.client_id] || 0) + Number(d.service_price || 0);
      }
      if (["finalizado_pagado", "no_pago"].includes(d.status)) {
        doneMap[d.client_id] = (doneMap[d.client_id] || 0) + 1;
      }
    });
    // Clientes + staff que pidió turno (prueba). Staff sin turnos no se lista.
    const list = (profiles || []).filter((p) => {
      const isStaff = p.role === "barber" || p.role === "admin";
      if (!isStaff) return true;
      return (countMap[p.id] || 0) > 0;
    });
    if (!list.length) {
      body.innerHTML = `<div class="clients-empty">Todavía no hay clientes. Cuando alguien cree cuenta o pida turno, aparece acá.<br><small style="opacity:.7">Si probás con la cuenta del barbero, tiene que haber al menos 1 turno pedido (no borrado).</small></div>`;
      return;
    }
    body.innerHTML = list
      .map((p) => {
        const tel = String(p.telefono || "").replace(/\D/g, "");
        let waNum = tel;
        if (waNum && !waNum.startsWith("54")) waNum = "54" + waNum.replace(/^0/, "");
        const wa = waNum ? `https://wa.me/${waNum}` : null;
        const isStaff = p.role === "barber" || p.role === "admin";
        const nombre = [p.nombre, p.apellido].filter(Boolean).join(" ") || p.nombre || "—";
        const stamps = Math.min(6, Number(p.loyalty_stamps) || 0);
        const free = !!p.loyalty_free_available;
        const dots = Array.from({ length: 6 }, (_, i) => `<span class="dot ${i < stamps ? "on" : ""}"></span>`).join("");
        const debt = debtMap[p.id] ? formatMoney(debtMap[p.id]) : null;
        return `
      <article class="client-card" data-client-id="${p.id}">
        <div class="client-card-top">
          <h3>${escapeHtml(nombre)}${isStaff ? ' <span class="badge-client muted-badge">staff</span>' : ""}</h3>
          <div class="client-card-top-right">
            ${debt ? `<span class="debt">${debt}</span>` : ""}
            <button type="button" class="btn btn-ghost btn-sm btn-chat-client" data-chat-client="${p.id}">💬 Chat</button>
          </div>
        </div>
        ${debt ? `<button type="button" class="btn btn-ok btn-sm btn-settle" data-settle="${p.id}" style="width:100%;margin:0.35rem 0 0.15rem">Saldar toda la deuda (${debt})</button>` : ""}
        <div class="client-meta">
          ${wa ? `<a href="${wa}" target="_blank" rel="noopener">📞 ${escapeHtml(p.telefono || "")}</a>` : `<span>${escapeHtml(p.telefono || "Sin teléfono")}</span>`}
          <span>${escapeHtml(p.email || "")}</span>
          <span class="badge-client">${countMap[p.id] || 0} turnos</span>
          <span class="badge-client muted-badge">${doneMap[p.id] || 0} hechos</span>
        </div>
        <div class="client-loyalty">
          <span class="dots">${dots}</span>
          <span>${free ? '<span class="free-tag">GRATIS</span>' : stamps + "/6"}</span>
          <div class="client-actions">
            <button type="button" class="btn btn-ghost btn-stamp" data-loy="${p.id}" data-d="-1" title="Restar sello">−</button>
            <button type="button" class="btn btn-ghost btn-stamp" data-loy="${p.id}" data-d="1" title="Sumar sello">+</button>
            <button type="button" class="btn btn-ghost btn-stamp" data-loy-reset="${p.id}" title="Resetear tarjeta a 0">↺</button>
          </div>
        </div>
      </article>`;
      })
      .join("");

    body.querySelectorAll("[data-chat-client]").forEach((btn) => {
      btn.addEventListener("click", () => openAdminChat(btn.dataset.chatClient));
    });
    body.querySelectorAll("[data-settle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cid = btn.dataset.settle;
        if (!confirm("¿Marcar como pagados todos los turnos en deuda de este cliente?")) return;
        const { error } = await client
          .from("appointments")
          .update({ status: "finalizado_pagado" })
          .eq("client_id", cid)
          .eq("status", "no_pago");
        if (error) toast(error.message);
        else {
          toast("Deuda saldada");
          loadAppointments();
          loadClients();
          if (typeof loadStats === "function") loadStats();
        }
      });
    });
    body.querySelectorAll("[data-loy]").forEach((btn) => {
      btn.addEventListener("click", () => {
        adjustLoyalty(btn.dataset.loy, Number(btn.dataset.d));
      });
    });
    loadUnreadBadges();
    body.querySelectorAll("[data-loy-reset]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("¿Resetear esta tarjeta a 0 sellos?")) return;
        const id = btn.dataset.loyReset;
        const { error } = await client.from("profiles").update({
          loyalty_stamps: 0,
          loyalty_free_available: false,
          loyalty_unseen: 0,
        }).eq("id", id);
        if (error) toast(error.message);
        else {
          toast("Tarjeta en 0");
          loadClients();
        }
      });
    });
  }

  async function loadServices() {
    const { data, error } = await client.from("services").select("*").order("sort_order");
    if (error) {
      toast(error.message);
      return;
    }
    const box = $("adminServices");
    const rows = data || [];
    if (!rows.length) {
      box.innerHTML = `<div class="empty">No hay servicios</div>`;
      return;
    }
    box.innerHTML = rows
      .map((s) => `
      <article class="svc-row" data-id="${s.id}">
        <div class="svc-row-main">
          <input class="svc-name" type="text" data-f="name" value="${escapeHtml(s.name)}" placeholder="Nombre"/>
          <div class="svc-price-wrap">
            <span>$</span>
            <input class="svc-price" type="number" data-f="price" value="${Number(s.price) || 0}" min="0" step="100"/>
          </div>
        </div>
        <div class="svc-row-sub">
          <label class="svc-mini">Duración
            <input type="number" data-f="duration_min" value="${Number(s.duration_min) || 60}" min="15" step="15"/>
            <span>min</span>
          </label>
          <label class="svc-mini">Orden
            <input type="number" data-f="sort_order" value="${Number(s.sort_order) || 0}"/>
          </label>
          <label class="svc-check">
            <input type="checkbox" data-f="active" ${s.active ? "checked" : ""}/>
            En web
          </label>
        </div>
        <textarea class="svc-desc" data-f="description" rows="2" placeholder="Descripción (opcional)">${escapeHtml(s.description || "")}</textarea>
        <button type="button" class="btn btn-primary btn-sm btn-save-svc" data-id="${s.id}">Guardar</button>
      </article>`)
      .join("");

    box.querySelectorAll(".btn-save-svc").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const card = btn.closest(".svc-row");
        const id = btn.dataset.id;
        const payload = {
          name: card.querySelector('[data-f="name"]').value.trim(),
          price: Number(card.querySelector('[data-f="price"]').value) || 0,
          duration_min: Number(card.querySelector('[data-f="duration_min"]').value) || 60,
          sort_order: Number(card.querySelector('[data-f="sort_order"]').value) || 0,
          description: card.querySelector('[data-f="description"]').value.trim(),
          active: card.querySelector('[data-f="active"]').checked,
        };
        if (!payload.name) return toast("Nombre obligatorio");
        btn.disabled = true;
        const prev = btn.textContent;
        btn.textContent = "…";
        const { data: updated, error: err } = await client.from("services").update(payload).eq("id", id).select();
        btn.disabled = false;
        btn.textContent = prev;
        if (err) {
          toast(err.message);
          return;
        }
        if (!updated || !updated.length) {
          toast("Sin permiso para guardar");
          return;
        }
        toast("Guardado");
        loadServices();
      });
    });
  }


  // ===== Schedule editor =====
  let schOffset = 0;
  let schDays = null;
  let schWeekStart = null;

  function schMonday(offset) {
    const now = new Date();
    const x = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = x.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    x.setDate(x.getDate() + diff + offset * 7);
    return x;
  }
  function schKey(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function schDefaultDays() {
    const days = {};
    for (let dow = 0; dow <= 6; dow++) {
      const ranges = (WEEKLY_HOURS && WEEKLY_HOURS[dow]) || [];
      days[String(dow)] = { enabled: ranges.length > 0, hours: ranges.map((r) => [...r]) };
    }
    return days;
  }
  const SCH_LABELS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const SCH_HOUR_OPTIONS = [10,11,12,13,14,15,16,17,18,19,20,21,22];

  async function loadScheduleEditor() {
    schWeekStart = schMonday(schOffset);
    const key = schKey(schWeekStart);
    const { data } = await client.from("schedule_weeks").select("*").eq("week_start", key).maybeSingle();
    schDays = data?.days ? JSON.parse(JSON.stringify(data.days)) : schDefaultDays();
    for (let d = 0; d <= 6; d++) {
      if (!schDays[String(d)]) schDays[String(d)] = { enabled: false, hours: [] };
    }
    renderScheduleEditor();
  }

  function hoursToSlots(hours) {
    // hours is array of [start,end) ranges -> set of starting hours
    const set = new Set();
    (hours || []).forEach((pair) => {
      for (let h = pair[0]; h < pair[1]; h++) set.add(h);
    });
    return set;
  }
  function slotsToHours(set) {
    const arr = [...set].sort((a, b) => a - b);
    if (!arr.length) return [];
    const ranges = [];
    let start = arr[0];
    let prev = arr[0];
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] === prev + 1) {
        prev = arr[i];
      } else {
        ranges.push([start, prev + 1]);
        start = arr[i];
        prev = arr[i];
      }
    }
    ranges.push([start, prev + 1]);
    return ranges;
  }

  function renderScheduleEditor() {
    const box = $("schEditor");
    if (!box || !schDays) return;
    const end = new Date(schWeekStart);
    end.setDate(end.getDate() + 6);
    const title = `${schWeekStart.toLocaleDateString("es-AR")} – ${end.toLocaleDateString("es-AR")}`;
    const order = [1, 2, 3, 4, 5, 6, 0];
    box.innerHTML = `<div class="sch-week"><h3>${title}</h3>` +
      order
        .map((dow) => {
          const cfg = schDays[String(dow)] || { enabled: false, hours: [] };
          const slots = hoursToSlots(cfg.hours);
          const dayDate = new Date(schWeekStart);
          dayDate.setDate(schWeekStart.getDate() + (dow === 0 ? 6 : dow - 1));
          return `<div class="sch-day" data-dow="${dow}">
            <div class="sch-day-head">
              <div class="sch-day-title">
                <strong>${SCH_LABELS[dow]}</strong>
                <span class="sch-date">${dayDate.getDate()}/${dayDate.getMonth() + 1}</span>
              </div>
              <button type="button" class="day-toggle ${cfg.enabled ? "on" : ""}" data-en="1">${cfg.enabled ? "Abierto" : "Cerrado"}</button>
            </div>
            <div class="sch-hours ${cfg.enabled ? "" : "hidden"}">
              ${SCH_HOUR_OPTIONS.map(
                (h) =>
                  `<button type="button" class="hour-chip ${slots.has(h) ? "on" : ""}" data-h="${h}">${String(h).padStart(2, "0")}:00</button>`
              ).join("")}
            </div>
          </div>`;
        })
        .join("") +
      `</div>`;

    box.querySelectorAll(".sch-day").forEach((row) => {
      const dow = row.dataset.dow;
      const hoursBox = row.querySelector(".sch-hours");
      const toggle = row.querySelector(".day-toggle");
      toggle?.addEventListener("click", () => {
        const next = !schDays[dow].enabled;
        schDays[dow].enabled = next;
        if (!next) schDays[dow].hours = [];
        else if (!schDays[dow].hours?.length) {
          const def = (WEEKLY_HOURS && WEEKLY_HOURS[Number(dow)]) || [];
          // Domingo u otros sin default: proponer franja usable
          schDays[dow].hours = (def.length ? def : [[15, 21]]).map((r) => [...r]);
        }
        renderScheduleEditor();
      });
      row.querySelectorAll(".hour-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          if (!schDays[dow].enabled) {
            schDays[dow].enabled = true;
          }
          const set = hoursToSlots(schDays[dow].hours || []);
          const h = Number(chip.dataset.h);
          if (set.has(h)) set.delete(h); else set.add(h);
          schDays[dow].hours = slotsToHours(set);
          if (!set.size) schDays[dow].enabled = false;
          renderScheduleEditor();
        });
      });
      if (hoursBox) hoursBox.classList.toggle("hidden", !schDays[dow].enabled);
    });
  }

  async function saveSchedule() {
    if (!schWeekStart || !schDays) return;
    const key = schKey(schWeekStart);
    const { error } = await client.from("schedule_weeks").upsert({
      week_start: key,
      days: schDays,
      updated_at: new Date().toISOString(),
    });
    if (error) return toast(error.message);
    toast("Calendario guardado");
  }

  if ($("schWeek0"))
    $("schWeek0").addEventListener("click", () => {
      schOffset = 0;
      loadScheduleEditor();
    });
  if ($("schWeek1"))
    $("schWeek1").addEventListener("click", () => {
      schOffset = 1;
      loadScheduleEditor();
    });
  if ($("schSave")) $("schSave").addEventListener("click", saveSchedule);


  async function loadAdminGallery() {
    const box = $("adminGallery");
    if (!box) return;
    const { data, error } = await client.from("gallery").select("*").order("created_at", { ascending: false });
    if (error) {
      box.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
      return;
    }
    if (!data?.length) {
      box.innerHTML = `<div class="empty">Todavía no hay cortes subidos</div>`;
      return;
    }
    box.innerHTML = data.map((g) => `
      <div class="gal-tile">
        <img src="${escapeHtml(g.image_url)}" alt="" loading="lazy" />
        <button type="button" class="btn btn-bad btn-sm gal-del" data-id="${g.id}" data-url="${escapeHtml(g.image_url)}">Borrar</button>
        ${g.title ? `<div class="gal-cap">${escapeHtml(g.title)}</div>` : ""}
      </div>`).join("");
    box.querySelectorAll(".gal-del").forEach((b) => {
      b.addEventListener("click", () => deleteCut(b.dataset.id, b.dataset.url));
    });
  }

  
  async function uploadCut() {
    const fileInput = $("cutFile");
    const file = fileInput?.files?.[0];
    const status = $("cutStatus");
    if (!file) { toast("Elegí una foto"); alert("Elegí una foto"); return; }
    if (file.size > 5 * 1024 * 1024) return toast("Máximo 5 MB");
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/jpg"];
    if (file.type && !allowed.includes(file.type)) return toast("Solo JPG, PNG o WebP");
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace("jpeg", "jpg");
    const path = `cut-${Date.now()}.${ext}`;
    const btn = $("cutUpload");
    btn.disabled = true;
    if (status) status.textContent = "Subiendo…";
    try {
      const { data: upData, error: upErr } = await client.storage.from("cuts").upload(path, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type || "image/jpeg",
      });
      if (upErr) {
        console.error(upErr);
        throw new Error("Storage: " + (upErr.message || JSON.stringify(upErr)) + " — ¿corriste sql/gallery-storage.sql?");
      }
      const { data: pub } = client.storage.from("cuts").getPublicUrl(path);
      if (!pub?.publicUrl) throw new Error("No se obtuvo URL pública");
      const title = ($("cutTitle")?.value || "").trim();
      const { error: insErr } = await client.from("gallery").insert({
        title,
        image_url: pub.publicUrl,
        active: true,
      });
      if (insErr) {
        console.error(insErr);
        throw new Error("Base: " + insErr.message + " — ¿existe la tabla gallery?");
      }
      toast("Corte publicado");
      if (status) status.textContent = "Listo";
      fileInput.value = "";
      if ($("cutTitle")) $("cutTitle").value = "";
      const prev = $("cutPreview");
      if (prev) { prev.src = ""; prev.classList.remove("show"); }
      await loadAdminGallery();
    } catch (e) {
      console.error(e);
      const msg = e.message || "Error al subir";
      toast(msg);
      if (status) status.textContent = msg;
      alert(msg);
    } finally {
      btn.disabled = false;
    }
  }

  async function deleteCut(id, url) {
    if (!confirm("¿Borrar este corte?")) return;
    const { error } = await client.from("gallery").delete().eq("id", id);
    if (error) return toast(error.message);
    // best-effort storage delete
    try {
      if (url && url.includes("/cuts/")) {
        const path = url.split("/cuts/")[1].split("?")[0];
        if (path) await client.storage.from("cuts").remove([path]);
      }
    } catch (_) {}
    toast("Borrado");
    loadAdminGallery();
  }

  // Cortes UI
  $("cutPick")?.addEventListener("click", () => $("cutFile")?.click());
  $("cutFile")?.addEventListener("change", () => {
    const f = $("cutFile")?.files?.[0];
    $("cutFileName").textContent = f ? f.name : "Ningún archivo";
    const prev = $("cutPreview");
    if (prev && f) {
      prev.src = URL.createObjectURL(f);
      prev.classList.add("show");
    }
  });
  $("cutUpload")?.addEventListener("click", uploadCut);


  // ===== Chat barbero ↔ cliente =====
  async function openAdminChat(clientId) {
    if (!clientId) {
      toast("Este turno no tiene cliente vinculado");
      return;
    }
    chatClientId = clientId;
    const { data: p } = await client
      .from("profiles")
      .select("nombre, apellido, telefono")
      .eq("id", clientId)
      .maybeSingle();
    const name = [p?.nombre, p?.apellido].filter(Boolean).join(" ") || "Cliente";
    const meta = $("adminChatMeta");
    if (meta) meta.textContent = name + (p?.telefono ? " · " + p.telefono : "");
    const modal = $("adminChatModal");
    if (modal) {
      modal.classList.add("open");
      modal.classList.remove("hidden");
    }
    try {
      await markMessagesReadAsBarber(clientId);
    } catch (e) {
      console.warn(e);
    }
    await refreshAdminChat();
    if (chatChannel) {
      try { client.removeChannel(chatChannel); } catch (_) {}
    }
    chatChannel = client
      .channel("admin-chat-" + clientId)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: "client_id=eq." + clientId },
        () => {
          refreshAdminChat();
          loadUnreadBadges();
        }
      )
      .subscribe();
  }

  async function markMessagesReadAsBarber(clientId) {
    await client
      .from("messages")
      .update({ read_by_barber: true })
      .eq("client_id", clientId)
      .eq("sender_role", "client");
    unreadByClient[clientId] = 0;
    updateClientBadgesInDom();
  }

  async function refreshAdminChat() {
    if (!chatClientId) return;
    const box = $("adminChatMessages");
    if (!box) return;
    const { data, error } = await client
      .from("messages")
      .select("*")
      .eq("client_id", chatClientId)
      .order("created_at", { ascending: true });
    if (error) {
      box.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
      return;
    }
    const uid = session?.user?.id;
    box.innerHTML = (data || [])
      .map((m) => {
        const mine = m.sender_id === uid || m.sender_role === "barber" || m.sender_role === "admin";
        const t = new Date(m.created_at).toLocaleString("es-AR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
        return `<div class="bubble ${mine ? "me" : "them"}">${escapeHtml(m.body)}<time>${t}</time></div>`;
      })
      .join("") || `<div class="empty">Sin mensajes todavía. Escribile al cliente.</div>`;
    box.scrollTop = box.scrollHeight;
  }

  async function sendAdminChat() {
    const input = $("adminChatInput");
    const body = (input?.value || "").trim();
    if (!body || !chatClientId || !session) return;
    const { error } = await client.from("messages").insert({
      client_id: chatClientId,
      appointment_id: null,
      sender_id: session.user.id,
      sender_role: "barber",
      body,
      read_by_barber: true,
      read_by_client: false,
    });
    if (error) {
      toast(error.message);
      return;
    }
    if (input) input.value = "";
    await refreshAdminChat();
  }

  function closeAdminChat() {
    $("adminChatModal")?.classList.remove("open");
    if (chatChannel) {
      client.removeChannel(chatChannel);
      chatChannel = null;
    }
    chatClientId = null;
  }

  $("adminChatSend")?.addEventListener("click", sendAdminChat);
  $("adminChatInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendAdminChat();
  });
  $("adminChatClose")?.addEventListener("click", closeAdminChat);
  $("adminChatModal")?.addEventListener("click", (e) => {
    if (e.target.id === "adminChatModal") closeAdminChat();
  });

  async function loadUnreadBadges() {
    if (!session) return;
    const { data } = await client
      .from("messages")
      .select("client_id")
      .eq("sender_role", "client")
      .eq("read_by_barber", false);
    unreadByClient = {};
    (data || []).forEach((m) => {
      if (!m.client_id) return;
      unreadByClient[m.client_id] = (unreadByClient[m.client_id] || 0) + 1;
    });
    updateClientBadgesInDom();
    const total = Object.values(unreadByClient).reduce((a, b) => a + b, 0);
    const bnav = document.querySelector('.bnav-btn[data-view="clientes"]');
    if (bnav) {
      let badge = bnav.querySelector(".bnav-badge");
      if (total > 0) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "bnav-badge";
          bnav.appendChild(badge);
        }
        badge.textContent = total > 9 ? "9+" : String(total);
      } else if (badge) {
        badge.remove();
      }
    }
  }

  function updateClientBadgesInDom() {
    document.querySelectorAll("[data-client-id]").forEach((card) => {
      const id = card.dataset.clientId;
      const n = unreadByClient[id] || 0;
      let b = card.querySelector(".msg-badge-card");
      if (n > 0) {
        if (!b) {
          b = document.createElement("span");
          b.className = "msg-badge msg-badge-card";
          card.style.position = "relative";
          card.appendChild(b);
        }
        b.textContent = n > 9 ? "9+" : String(n);
      } else if (b) b.remove();
    });
    document.querySelectorAll("[data-chat-client]").forEach((el) => {
      const id = el.dataset.chatClient;
      const n = unreadByClient[id] || 0;
      let b = el.querySelector(".msg-badge");
      if (n > 0) {
        if (!b) {
          b = document.createElement("span");
          b.className = "msg-badge";
          el.style.position = "relative";
          el.appendChild(b);
        }
        b.textContent = n > 9 ? "9+" : String(n);
      } else if (b) b.remove();
    });
  }

  function showBarberMsgToast(text, clientId) {
    let el = $("msgAlert");
    if (!el) {
      el = document.createElement("div");
      el.id = "msgAlert";
      el.className = "msg-alert";
      document.body.appendChild(el);
    }
    el.innerHTML = `
      <strong>💬 Nuevo mensaje de un cliente</strong>
      <span>${escapeHtml(text)}</span>
      <button type="button" class="btn btn-primary btn-sm" id="msgAlertOpen">Abrir chat</button>`;
    el.classList.add("show");
    el.querySelector("#msgAlertOpen")?.addEventListener("click", () => {
      el.classList.remove("show");
      if (clientId) {
        showView("clientes");
        openAdminChat(clientId);
      }
    });
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 8000);
  }

  function subscribeBarberInbox() {
    try {
      client.removeChannel(client.channel("barber-inbox"));
    } catch (_) {}
    client
      .channel("barber-inbox")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
        const m = payload.new;
        if (!m) return;
        // Solo mensajes del cliente (no los del barbero)
        if (m.sender_id && session?.user?.id && m.sender_id === session.user.id) return;
        if (chatClientId && m.client_id === chatClientId) {
          refreshAdminChat();
          markMessagesReadAsBarber(chatClientId);
          return;
        }
        unreadByClient[m.client_id] = (unreadByClient[m.client_id] || 0) + 1;
        updateClientBadgesInDom();
        loadUnreadBadges();
        playSoftBeep();
        showBarberMsgToast(m.body || "Te escribieron", m.client_id);
      })
      .subscribe();
  }


    // Boot
  client.auth.getSession().then(async ({ data }) => {
    session = data.session;
    if (session) {
      try {
        const ok = await isStaff();
        if (ok) { await showApp(); loadUnreadBadges(); subscribeBarberInbox(); }
        else showLogin();
      } catch (e) {
        console.error(e);
        showLogin();
      }
    } else {
      showLogin();
    }
  });
})();
